/**
 * Requêtes réseau robustes pour les connexions instables.
 *
 * - délai d'expiration explicite (un fetch sans timeout peut rester suspendu
 *   indéfiniment sur un réseau qui ne répond plus) ;
 * - réessais avec backoff exponentiel + jitter, uniquement pour les erreurs
 *   réseau/5xx, jamais pour un 4xx (une requête invalide le restera) ;
 * - nombre de tentatives borné : pas de boucle infinie ;
 * - AbortController respecté (navigation, démontage, requête obsolète).
 */

export type NetworkErrorKind = "timeout" | "offline" | "network";

export class NetworkError extends Error {
  constructor(
    public readonly kind: NetworkErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "NetworkError";
  }
}

export const DEFAULT_TIMEOUT_MS = 20_000;

export function isOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  if (!isOnline()) {
    throw new NetworkError("offline", "لا يوجد اتصال بالإنترنت");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const external = init.signal;
  const onExternalAbort = () => controller.abort();
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (external?.aborted) throw error;
    if (controller.signal.aborted) {
      throw new NetworkError("timeout", "انتهت مهلة الاتصال بالخادم");
    }
    throw new NetworkError("network", "تعذّر الاتصال بالخادم");
  } finally {
    clearTimeout(timer);
    external?.removeEventListener("abort", onExternalAbort);
  }
}

export function backoffDelay(attempt: number, baseMs = 400, maxMs = 8_000): number {
  const exponential = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
  // Jitter : évite que 200 appareils retentent exactement en même temps.
  return Math.round(exponential * (0.5 + Math.random() * 0.5));
}

export interface RetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Ne réessayer que sur erreur réseau / 5xx (défaut). */
  retryOnServerError?: boolean;
}

export async function fetchWithRetry(
  input: RequestInfo | URL,
  init: RequestInit = {},
  options: RetryOptions = {},
): Promise<Response> {
  const attempts = Math.max(1, options.attempts ?? 3);
  let lastError: unknown;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    try {
      const response = await fetchWithTimeout(input, init, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      if (response.status >= 500 && attempt < attempts - 1 && options.retryOnServerError !== false) {
        await sleep(backoffDelay(attempt, options.baseDelayMs, options.maxDelayMs));
        continue;
      }
      return response;
    } catch (error) {
      lastError = error;
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      // 4xx : inutile de réessayer, la requête ne deviendra pas valide.
      if (error instanceof NetworkError && error.kind !== "offline" && attempt < attempts - 1) {
        await sleep(backoffDelay(attempt, options.baseDelayMs, options.maxDelayMs));
        continue;
      }
      if (error instanceof NetworkError && error.kind === "offline") throw error;
      if (attempt >= attempts - 1) throw error;
    }
  }

  throw lastError instanceof Error ? lastError : new NetworkError("network", "تعذّر الاتصال بالخادم");
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
