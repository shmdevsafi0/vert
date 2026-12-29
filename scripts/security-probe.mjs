#!/usr/bin/env node
/**
 * Sondes de sécurité — vérifie les défenses réellement déployées, sur un
 * serveur en cours d'exécution (base simulée ou vraie).
 *
 * Usage : node scripts/security-probe.mjs [--base http://127.0.0.1:3100]
 * Sortie : tableau lisible + JSON sur stdout ; code 1 si une sonde échoue.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const baseIndex = args.indexOf("--base");
const BASE = (baseIndex >= 0 ? args[baseIndex + 1] : "http://127.0.0.1:3100").replace(/\/$/, "");
const outIndex = args.indexOf("--out");
const OUT = outIndex >= 0 ? args[outIndex + 1] : "loadtest-results";

const results = [];

function add(name, expected, actual, detail, ok) {
  results.push({ name, expected, actual, detail, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name.padEnd(52)} attendu=${expected} obtenu=${actual}${detail ? ` — ${detail}` : ""}`);
}

async function request(pathname, options = {}) {
  try {
    const response = await fetch(`${BASE}${pathname}`, {
      ...options,
      signal: AbortSignal.timeout(15000),
    });
    const text = await response.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = text.slice(0, 120);
    }
    return { status: response.status, headers: response.headers, body };
  } catch (error) {
    return { status: 0, headers: new Headers(), body: String(error) };
  }
}

async function main() {
  // 1. Ping public
  let res = await request("/api/ping");
  add("GET /api/ping (public)", 200, res.status, JSON.stringify(res.body).slice(0, 60), res.status === 200);

  // 2. Route privée sans jeton
  res = await request("/api/data/dashboard");
  add("GET /api/data/dashboard sans JWT", 401, res.status, "", res.status === 401);

  // 3. Route API inconnue → JSON 404, pas la SPA
  res = await request("/api/inconnue");
  add("GET /api/inconnue", 404, res.status, typeof res.body === "object" ? "JSON" : String(res.body).slice(0, 40), res.status === 404);

  // 4. Coquille SPA
  res = await request("/dashboard");
  add("GET /dashboard (SPA)", 200, res.status, res.headers.get("content-type") ?? "", res.status === 200);

  // 5. En-têtes de sécurité
  res = await request("/api/ping");
  const hsts = res.headers.get("strict-transport-security");
  const csp = res.headers.get("content-security-policy");
  const nosniff = res.headers.get("x-content-type-options");
  add("En-têtes HSTS + CSP + nosniff", "présents", `${hsts ? "HSTS" : "-"}/${csp ? "CSP" : "-"}/${nosniff ?? "-"}`, "", Boolean(hsts && csp && nosniff));

  // 6. Origine étrangère refusée
  res = await request("/api/ping", { headers: { Origin: "https://evil.example" } });
  add("CORS origine étrangère", 403, res.status, "", res.status === 403);

  // 7. Injection SQL dans un identifiant de rapport
  res = await request("/api/data/reports/1%27%20OR%20%271%27%3D%271", {
    headers: { Authorization: "Bearer invalid" },
  });
  add("ID de rapport avec injection SQL", 401, res.status, "refusé avant la base", res.status === 401);

  // 8. Injection SQL via un jeton valide mais identifiant malformé
  const login = await request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cin: "TEST0001", password: "LoadTest!2026", firstName: "Test", lastName: "Charge" }),
  });
  const token = login.body?.token;
  add("POST /api/auth/login (compte de test)", 200, login.status, token ? "JWT émis" : JSON.stringify(login.body), login.status === 200 && Boolean(token));

  if (token) {
    res = await request("/api/data/reports/1%27%20OR%201%3D1--", { headers: { Authorization: `Bearer ${token}` } });
    add("Injection SQL dans /reports/:id (JWT valide)", 400, res.status, "motif d'identifiant rejeté", res.status === 400);

    res = await request("/api/data/reports?limit=1%3Bdrop%20table%20reports", { headers: { Authorization: `Bearer ${token}` } });
    add("Injection SQL dans ?limit=", 400, res.status, "pagination zod", res.status === 400);

    res = await request("/api/data/reports?limit=99999", { headers: { Authorization: `Bearer ${token}` } });
    add("Pagination hors plafond", 400, res.status, "", res.status === 400);

    res = await request("/api/data/reports?limit=5", { headers: { Authorization: `Bearer ${token}` } });
    add("GET /api/data/reports?limit=5", 200, res.status, `n=${Array.isArray(res.body?.data) ? res.body.data.length : "?"}`, res.status === 200 && res.body?.data?.length === 5);

    // Jeton avec audience étrangère (portail membres) → refusé.
    const foreign = jwtLike({ user_id: "00000000-0000-4000-8000-000000000001", aud: "members", jti: "x", exp: 9999999999 });
    res = await request("/api/data/dashboard", { headers: { Authorization: `Bearer ${foreign}` } });
    add("JWT audience étrangère", 401, res.status, "", res.status === 401);

    // Algorithme none
    const noneToken = `${Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url")}.${Buffer.from(
      JSON.stringify({ user_id: "x", aud: "shm-chefs", jti: "y", exp: 9999999999 }),
    ).toString("base64url")}.`;
    res = await request("/api/data/dashboard", { headers: { Authorization: `Bearer ${noneToken}` } });
    add("JWT alg=none", 401, res.status, "", res.status === 401);

    // Déconnexion : le jeton est révoqué côté serveur.
    res = await request("/api/auth/logout", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    add("POST /api/auth/logout", 204, res.status, "", res.status === 204);
    res = await request("/api/data/dashboard", { headers: { Authorization: `Bearer ${token}` } });
    add("Jeton révoqué après logout", 401, res.status, "", res.status === 401);
  }

  // 9. Injection d'en-tête SMTP (CRLF) → 400, jamais 500 ni envoi
  res = await request("/api/auth/send-verification-pin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "unverified@loadtest.local\r\nBcc: victime@example.ma" }),
  });
  add("Email avec CRLF (injection d'en-tête)", 400, res.status, "", res.status === 400);

  // 10. Adresse inexistante : réponse identique, aucun envoi
  res = await request("/api/auth/send-verification-pin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: `inconnu-${Date.now()}@example.ma`, firstName: "X" }),
  });
  add("Email inconnu (anti-énumération)", 202, res.status, JSON.stringify(res.body), res.status === 202);

  // 11. Compte réel non vérifié : premier envoi accepté
  const inbox = process.env.PROBE_INBOX_EMAIL || "unverified@loadtest.local";
  res = await request("/api/auth/send-verification-pin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: inbox, firstName: "Chef" }),
  });
  add("1er envoi PIN vers compte non vérifié", 202, res.status, JSON.stringify(res.body), res.status === 202);

  // 12. Deuxième envoi immédiat : plafond (délai minimum) → 429
  res = await request("/api/auth/send-verification-pin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: inbox, firstName: "Chef" }),
  });
  add("2e envoi immédiat (plafond SMTP)", 429, res.status, res.headers.get("retry-after") ?? "", res.status === 429);

  // 13. Mauvais PIN : message unique, pas d'énumération
  res = await request("/api/auth/verify-email-pin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: inbox, pin: "000000" }),
  });
  const sameMessage = res.body?.error === "الرمز غير صحيح أو منتهي الصلاحية";
  add("PIN invalide (message uniforme)", 400, res.status, sameMessage ? "message uniforme" : String(res.body?.error), res.status === 400 && sameMessage);

  // 14. Corps trop volumineux sur une route d'authentification (limite 64 ko)
  res = await request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cin: "x".repeat(200_000), password: "y", firstName: "a", lastName: "b" }),
  });
  add("Corps > 64 ko sur /api/auth/login", 413, res.status, "", res.status === 413);

  // 15. Type inattendu rejeté par zod (clé inconnue)
  const typeProbe = await request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cin: "TEST0001", password: "LoadTest!2026", firstName: "Test", lastName: "Charge", is_admin: true }),
  });
  add("Champ inconnu (is_admin) rejeté", 400, typeProbe.status, "", typeProbe.status === 400);

  const failed = results.filter((result) => !result.ok);
  const summary = {
    base: BASE,
    generatedAt: new Date().toISOString(),
    passed: results.length - failed.length,
    failed: failed.length,
    results,
  };

  mkdirSync(path.resolve(OUT), { recursive: true });
  writeFileSync(path.join(path.resolve(OUT), "security-probe.json"), JSON.stringify(summary, null, 2));
  console.log(`\n${summary.passed}/${results.length} sondes réussies.`);
  process.exit(failed.length === 0 ? 0 : 1);
}

/** JWT non signé, uniquement pour tester le rejet (alg HS256 imposé). */
function jwtLike(payload) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = Buffer.from("signature-invalide").toString("base64url");
  return `${header}.${body}.${signature}`;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
