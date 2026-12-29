#!/usr/bin/env node
/**
 * Harnais de test de charge — Qiadati / Portail des Chefs SHM.
 *
 * Scénario réaliste, sessions authentifiées :
 *   1. connexion (POST /api/auth/login) → JWT, une fois par utilisateur ;
 *   2. boucle : tableau de bord → liste des rapports → détail d'un rapport →
 *      documents → vérification d'accès terrain, avec des pauses de lecture ;
 *   3. montée progressive (ramp-up), durée configurable, arrêt propre.
 *
 * Mesures : latence par endpoint (p50/p95/p99/moyenne/max), RPS global,
 * codes HTTP, taux d'erreur, nombre de 5xx, erreurs réseau.
 *
 * Aucune dépendance : fetch natif de Node 20+.
 *
 * Exemple :
 *   node scripts/loadtest/loadtest.mjs --label after --users 200 --duration 180
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { performance } from "node:perf_hooks";
import path from "node:path";

function parseArgs(argv) {
  const args = {
    base: "http://127.0.0.1:3100",
    users: 200,
    duration: 180,
    ramp: 30,
    label: "run",
    out: "loadtest-results",
    cin: process.env.LOADTEST_CIN || "TEST0001",
    password: process.env.LOADTEST_PASSWORD,
    "field-key": process.env.FIELD_ACCESS_KEY || "LoadTestFieldKey-2026",
    timeout: 30000,
    "shared-ip": false,
  };
  for (let index = 2; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key.startsWith("--")) continue;
    const name = key.slice(2);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) {
      args[name] = true;
      continue;
    }
    args[name] = /^\d+$/.test(value) ? Number(value) : value;
    index += 1;
  }
  return args;
}

const args = parseArgs(process.argv);
const BASE = String(args.base).replace(/\/$/, "");
const USERS = Number(args.users);
const DURATION_MS = Number(args.duration) * 1000;
const RAMP_MS = Number(args.ramp) * 1000;
const TIMEOUT_MS = Number(args.timeout);

const endpoints = new Map();
const statusCounts = new Map();
const networkErrors = [];
const failures = [];
let totalRequests = 0;
let total5xx = 0;
let startedAt = 0;
// Identifiant unique par exécution : les limiteurs par appareil ne sont pas
// pollués par une exécution précédente (STATE en mémoire du serveur).
const runId = Math.random().toString(36).slice(2, 8);

function record(name, durationMs, status, ok) {
  let entry = endpoints.get(name);
  if (!entry) {
    entry = { name, samples: [], statuses: new Map(), errors: 0, count: 0 };
    endpoints.set(name, entry);
  }
  entry.count += 1;
  entry.samples.push(durationMs);
  entry.statuses.set(status, (entry.statuses.get(status) ?? 0) + 1);
  if (!ok) entry.errors += 1;
  statusCounts.set(status, (statusCounts.get(status) ?? 0) + 1);
  totalRequests += 1;
  if (status >= 500) total5xx += 1;
}

/** Chaque utilisateur virtuel a sa propre IP, comme sur Internet réel. */
function ipHeader(index) {
  if (args["shared-ip"]) return {};
  return { "X-Forwarded-For": `10.${Math.floor(index / 250)}.${index % 250}.10` };
}

async function timed(name, url, init, token, clientIndex = 0) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const start = performance.now();
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        ...ipHeader(clientIndex),
        ...(init?.headers || {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    // Consommation complète du corps : c'est ce que fait un navigateur, et
    // cela mesure aussi la sérialisation/compression côté serveur.
    const bodyText = await response.text();
    const elapsed = performance.now() - start;
    record(name, elapsed, response.status, response.ok);
    if (!response.ok && failures.length < 20) {
      failures.push(`${name} ${response.status}: ${bodyText.slice(0, 120)}`);
    }
    return response;
  } catch (error) {
    const elapsed = performance.now() - start;
    const status = error?.name === "AbortError" ? "timeout" : "network";
    record(name, elapsed, status, false);
    if (networkErrors.length < 50) networkErrors.push(`${name}: ${error?.name || error}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

function round(value) {
  return Math.round(value * 100) / 100;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const think = (min, max) => sleep(min + Math.random() * (max - min));

async function login(index) {
  const start = performance.now();
  try {
    const response = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...ipHeader(index) },
      body: JSON.stringify({
        cin: args.cin,
        password: args.password,
        firstName: "Test",
        lastName: "Charge",
        device_id: `loadtest-${runId}-${index}`,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await response.json().catch(() => null);
    const elapsed = performance.now() - start;
    record("login", elapsed, response.status, response.ok);
    if (!response.ok || !body?.token) {
      if (failures.length < 20) failures.push(`login ${response.status}: ${body?.error ?? "no token"}`);
      return null;
    }
    return body.token;
  } catch (error) {
    record("login", performance.now() - start, "network", false);
    if (failures.length < 20) failures.push(`login network: ${error?.name}`);
    return null;
  }
}

async function userLoop(index, token, deadline) {
  let cycle = 0;
  while (Date.now() < deadline) {
    cycle += 1;

    await timed("dashboard", `${BASE}/api/data/dashboard`, { method: "GET" }, token, index);
    await think(700, 1800);

    if (Date.now() >= deadline) break;
    await timed("reports", `${BASE}/api/data/reports`, { method: "GET" }, token, index);
    await think(900, 2200);

    const reportId = `report-${String(1 + Math.floor(Math.random() * 250)).padStart(4, "0")}`;
    if (Date.now() >= deadline) break;
    await timed("report-detail", `${BASE}/api/data/reports/${reportId}`, { method: "GET" }, token, index);
    await think(600, 1500);

    if (Date.now() >= deadline) break;
    await timed("documents", `${BASE}/api/documents`, { method: "GET" }, token, index);
    await think(800, 2000);

    // L'accès terrain est déverrouillé une fois par appareil en usage réel,
    // pas à chaque cycle : on rejoue une seule fois par session.
    if (cycle === 1 && Date.now() < deadline) {
      await timed(
        "offline-verify",
        `${BASE}/api/offline/verify-field-key`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", ...ipHeader(index) },
          body: JSON.stringify({ key: args["field-key"], device_id: `loadtest-${runId}-${index}` }),
        },
        token,
        index,
      );
      await think(300, 700);
    }
  }
}

function summarize() {
  const elapsedSeconds = (Date.now() - startedAt) / 1000;
  const perEndpoint = {};
  const allSamples = [];
  let errors = 0;

  for (const entry of [...endpoints.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    const sorted = [...entry.samples].sort((a, b) => a - b);
    allSamples.push(...entry.samples);
    errors += entry.errors;
    perEndpoint[entry.name] = {
      count: entry.count,
      errors: entry.errors,
      statuses: Object.fromEntries([...entry.statuses.entries()].sort()),
      p50: round(percentile(sorted, 50)),
      p95: round(percentile(sorted, 95)),
      p99: round(percentile(sorted, 99)),
      mean: round(sorted.reduce((sum, value) => sum + value, 0) / (sorted.length || 1)),
      max: round(sorted[sorted.length - 1] ?? 0),
    };
  }

  const sortedAll = allSamples.sort((a, b) => a - b);
  return {
    label: args.label,
    base: BASE,
    scenario: {
      users: USERS,
      sharedIp: Boolean(args["shared-ip"]),
      runId,
      rampSeconds: RAMP_MS / 1000,
      targetDurationSeconds: DURATION_MS / 1000,
      actualDurationSeconds: round(elapsedSeconds),
    },
    totals: {
      requests: totalRequests,
      rps: round(totalRequests / elapsedSeconds),
      errors,
      errorRatePercent: round((errors / (totalRequests || 1)) * 100),
      http5xx: total5xx,
      networkErrors: networkErrors.length,
    },
    latency: {
      p50: round(percentile(sortedAll, 50)),
      p95: round(percentile(sortedAll, 95)),
      p99: round(percentile(sortedAll, 99)),
      mean: round(sortedAll.reduce((sum, value) => sum + value, 0) / (sortedAll.length || 1)),
      max: round(sortedAll[sortedAll.length - 1] ?? 0),
    },
    statusCounts: Object.fromEntries([...statusCounts.entries()].sort()),
    endpoints: perEndpoint,
    sampleFailures: failures,
    sampleNetworkErrors: networkErrors,
    generatedAt: new Date().toISOString(),
  };
}

function writeResults(summary) {
  const outDir = path.resolve(args.out);
  mkdirSync(outDir, { recursive: true });
  const stamp = String(args.label).replace(/[^a-z0-9_-]/gi, "-");
  const jsonPath = path.join(outDir, `loadtest-${stamp}.json`);
  writeFileSync(jsonPath, JSON.stringify(summary, null, 2));

  const rows = [
    "endpoint,count,errors,p50_ms,p95_ms,p99_ms,mean_ms,max_ms,statuses",
    ...Object.entries(summary.endpoints).map(([name, data]) =>
      [
        name,
        data.count,
        data.errors,
        data.p50,
        data.p95,
        data.p99,
        data.mean,
        data.max,
        Object.entries(data.statuses).map(([status, count]) => `${status}:${count}`).join("|"),
      ].join(","),
    ),
  ];
  const csvPath = path.join(outDir, `loadtest-${stamp}.csv`);
  writeFileSync(csvPath, rows.join("\n"));
  return { jsonPath, csvPath };
}

async function main() {
  console.log(`[loadtest] ${BASE} — ${USERS} utilisateurs, montée ${RAMP_MS / 1000}s, durée ${DURATION_MS / 1000}s`);
  const ping = await fetch(`${BASE}/api/ping`).catch(() => null);
  if (!ping || !ping.ok) {
    console.error(`[loadtest] serveur injoignable sur ${BASE}/api/ping`);
    process.exit(2);
  }

  startedAt = Date.now();
  const deadline = startedAt + DURATION_MS;
  let loggedIn = 0;

  const progress = setInterval(() => {
    const seconds = Math.round((Date.now() - startedAt) / 1000);
    console.log(`[loadtest] t+${seconds}s — ${totalRequests} requêtes, ${(totalRequests / Math.max(1, seconds)).toFixed(1)} req/s, 5xx=${total5xx}, sessions=${loggedIn}`);
  }, 15000);

  const workers = Array.from({ length: USERS }, async (_, index) => {
    const delay = (index / Math.max(1, USERS)) * RAMP_MS;
    await sleep(delay);
    if (Date.now() >= deadline) return;
    const token = await login(index);
    if (!token) return;
    loggedIn += 1;
    await userLoop(index, token, deadline);
  });

  await Promise.all(workers);
  clearInterval(progress);

  const summary = summarize();
  const { jsonPath, csvPath } = writeResults(summary);

  console.log("\n===== RÉSULTAT =====");
  console.log(`Requêtes        : ${summary.totals.requests} (${summary.totals.rps} req/s)`);
  console.log(`Latence globale : p50 ${summary.latency.p50} ms | p95 ${summary.latency.p95} ms | p99 ${summary.latency.p99} ms`);
  console.log(`Erreurs         : ${summary.totals.errors} (${summary.totals.errorRatePercent}%) | 5xx: ${summary.totals.http5xx} | réseau: ${summary.totals.networkErrors}`);
  for (const [name, data] of Object.entries(summary.endpoints)) {
    console.log(`  ${name.padEnd(16)} n=${String(data.count).padEnd(6)} p50=${String(data.p50).padStart(6)} p95=${String(data.p95).padStart(7)} p99=${String(data.p99).padStart(7)} err=${data.errors}`);
  }
  console.log(`JSON : ${jsonPath}`);
  console.log(`CSV  : ${csvPath}`);

  // Code de sortie non nul si le test n'est pas exploitable.
  if (total5xx > 0 || summary.totals.networkErrors > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("[loadtest] fatal:", error);
  process.exit(1);
});
