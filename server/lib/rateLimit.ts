/**
 * Limiteur de débit.
 *
 * Deux implémentations derrière la même interface :
 *  - `memory` (défaut) : compteur en mémoire du processus, aucune dépendance.
 *    Limite connue : sur Netlify Functions ou derrière plusieurs instances,
 *    chaque processus a son propre compteur.
 *  - `upstash` : activée par `RATE_LIMIT_STORE=upstash` +
 *    `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`. Compteur partagé
 *    entre instances, sans ajouter de dépendance npm (API REST Redis).
 *
 * Si le magasin partagé tombe en panne à l'exécution, on journalise une fois
 * et on retombe sur le compteur mémoire : la disponibilité du service prime,
 * la protection reste locale au lieu de disparaître complètement.
 */
import { ConfigurationError } from "./env";

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

export interface CounterStore {
  readonly kind: "memory" | "upstash";
  incr(key: string, windowMs: number): Promise<{ count: number; resetAt: number }>;
  setIfAbsent(key: string, value: string, ttlMs: number): Promise<boolean>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlMs: number): Promise<void>;
  del(key: string): Promise<void>;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const MAX_BUCKETS = 20_000;

class MemoryCounterStore implements CounterStore {
  readonly kind = "memory" as const;
  private buckets = new Map<string, Bucket>();
  private values = new Map<string, { value: string; expiresAt: number }>();
  private lastSweep = 0;

  private sweep(now: number) {
    if (now - this.lastSweep < 30_000 && this.buckets.size < MAX_BUCKETS) return;
    this.lastSweep = now;
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
    for (const [key, entry] of this.values) {
      if (entry.expiresAt <= now) this.values.delete(key);
    }
    // Garde-fou mémoire : si un attaquant varie les clés, on repart de zéro.
    if (this.buckets.size >= MAX_BUCKETS) this.buckets.clear();
  }

  async incr(key: string, windowMs: number) {
    const now = Date.now();
    this.sweep(now);
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, bucket);
    }
    bucket.count += 1;
    return { count: bucket.count, resetAt: bucket.resetAt };
  }

  async setIfAbsent(key: string, value: string, ttlMs: number) {
    const now = Date.now();
    const existing = this.values.get(key);
    if (existing && existing.expiresAt > now) return false;
    this.values.set(key, { value, expiresAt: now + ttlMs });
    return true;
  }

  async get(key: string) {
    const entry = this.values.get(key);
    if (!entry || entry.expiresAt <= Date.now()) return null;
    return entry.value;
  }

  async set(key: string, value: string, ttlMs: number) {
    this.values.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  async del(key: string) {
    this.values.delete(key);
    this.buckets.delete(key);
  }
}

class UpstashCounterStore implements CounterStore {
  readonly kind = "upstash" as const;

  constructor(
    private url: string,
    private token: string,
  ) {}

  private async pipeline(commands: unknown[][]): Promise<Array<{ result?: unknown; error?: string }>> {
    const response = await fetch(`${this.url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) throw new Error(`Upstash HTTP ${response.status}`);
    const body = (await response.json()) as Array<{ result?: unknown; error?: string }>;
    if (!Array.isArray(body)) throw new Error("Upstash: réponse inattendue");
    return body;
  }

  async incr(key: string, windowMs: number) {
    const now = Date.now();
    const [incr] = await this.pipeline([
      ["INCR", key],
      ["PEXPIRE", key, windowMs, "NX"],
    ]);
    if (incr?.error) throw new Error(incr.error);
    return { count: Number(incr?.result ?? 0), resetAt: now + windowMs };
  }

  async setIfAbsent(key: string, value: string, ttlMs: number) {
    const [set] = await this.pipeline([["SET", key, value, "PX", ttlMs, "NX"]]);
    if (set?.error) throw new Error(set.error);
    return set?.result === "OK";
  }

  async get(key: string) {
    const [get] = await this.pipeline([["GET", key]]);
    if (get?.error) throw new Error(get.error);
    return get?.result == null ? null : String(get.result);
  }

  async set(key: string, value: string, ttlMs: number) {
    const [set] = await this.pipeline([["SET", key, value, "PX", ttlMs]]);
    if (set?.error) throw new Error(set.error);
  }

  async del(key: string) {
    await this.pipeline([["DEL", key]]);
  }
}

const memoryStore = new MemoryCounterStore();
let configuredStore: CounterStore | null = null;
let storeWarningLogged = false;

export function getCounterStore(env: NodeJS.ProcessEnv = process.env): CounterStore {
  if (configuredStore) return configuredStore;

  const kind = (env.RATE_LIMIT_STORE ?? "memory").trim().toLowerCase();
  if (kind === "memory" || kind === "") {
    configuredStore = memoryStore;
    return configuredStore;
  }

  if (kind !== "upstash") {
    throw new ConfigurationError(`RATE_LIMIT_STORE inconnu : "${kind}" (attendu : memory | upstash).`);
  }

  const url = env.UPSTASH_REDIS_REST_URL?.trim();
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) {
    throw new ConfigurationError(
      "RATE_LIMIT_STORE=upstash exige UPSTASH_REDIS_REST_URL et UPSTASH_REDIS_REST_TOKEN.",
    );
  }

  configuredStore = new UpstashCounterStore(url, token);
  return configuredStore;
}

async function withStore<T>(operation: (store: CounterStore) => Promise<T>, fallback: () => Promise<T>): Promise<T> {
  const store = getCounterStore();
  if (store.kind === "memory") return operation(store);
  try {
    return await operation(store);
  } catch (error) {
    if (!storeWarningLogged) {
      storeWarningLogged = true;
      console.error("[rate-limit] magasin partagé indisponible, repli sur le compteur mémoire :", error);
    }
    return fallback();
  }
}

/** Compte une tentative et indique si elle est autorisée. */
export async function consumeRateLimit(key: string, windowMs: number, max: number): Promise<RateLimitResult> {
  const { count, resetAt } = await withStore(
    (store) => store.incr(key, windowMs),
    () => memoryStore.incr(key, windowMs),
  );
  return {
    allowed: count <= max,
    retryAfterSeconds: Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)),
    remaining: Math.max(0, max - count),
  };
}

/** Réserve une action unique dans une fenêtre (délai minimum entre deux envois). */
export async function consumeOnce(key: string, windowMs: number): Promise<boolean> {
  return withStore(
    (store) => store.setIfAbsent(key, "1", windowMs),
    () => memoryStore.setIfAbsent(key, "1", windowMs),
  );
}

export const counterStore = {
  get: (key: string) => withStore((store) => store.get(key), () => memoryStore.get(key)),
  set: (key: string, value: string, ttlMs: number) =>
    withStore((store) => store.set(key, value, ttlMs), () => memoryStore.set(key, value, ttlMs)),
  del: (key: string) => withStore((store) => store.del(key), () => memoryStore.del(key)),
};

/**
 * Adresse IP du client.
 *
 * L'en-tête `x-nf-client-connection-ip` est posé par Netlify lui-même et ne
 * peut pas être forgé par le navigateur ; `req.ip` est calculé par Express en
 * tenant compte de `trust proxy` (un seul niveau). On ne lit plus
 * `x-forwarded-for` brut : un client direct pouvait y mettre une IP différente
 * à chaque requête et contourner tous les limiteurs.
 */
export function getClientIp(req: {
  ip?: string | null;
  headers: Record<string, unknown> | { get(name: string): string | null | undefined };
}): string {
  const headers = req.headers as Record<string, unknown>;
  const read = (name: string): string => {
    const getter = (headers as { get?: unknown }).get;
    if (typeof getter === "function") {
      return String((headers as { get(name: string): string | null | undefined }).get(name) ?? "");
    }
    const value = headers[name];
    return Array.isArray(value) ? String(value[0] ?? "") : String(value ?? "");
  };

  const netlify = read("x-nf-client-connection-ip").trim();
  if (netlify) return netlify;

  return (req.ip || "unknown").replace(/^::ffff:/, "");
}
