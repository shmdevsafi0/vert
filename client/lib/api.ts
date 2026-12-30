import { getFieldAccessToken, getStoredChefToken, isJwtStillValid } from './sessionStore';
import { API_BASE_URL } from './apiConfig';
import { fetchWithRetry, fetchWithTimeout } from './network';

export async function getAuthHeaders(): Promise<HeadersInit> {
  const chefToken = await getStoredChefToken();
  if (chefToken && isJwtStillValid(chefToken)) return { Authorization: `Bearer ${chefToken}` };

  const fieldToken = await getFieldAccessToken();
  return fieldToken && isJwtStillValid(fieldToken) ? { Authorization: `Bearer ${fieldToken}` } : {};
}

export async function apiRequest<T>(input: RequestInfo | URL, init: RequestInit = {}): Promise<T> {
  const response = await fetchWithTimeout(input, {
    ...init,
    headers: {
      ...(await getAuthHeaders()),
      ...init.headers,
    },
  });

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(body?.error || 'حدث خطأ ما');
  }

  return body as T;
}

/**
 * Lecture de données via le serveur (le navigateur n'accède plus directement
 * à la base). Les lectures sont sûres à réessayer : backoff + jitter sur
 * erreur réseau ou 5xx, jamais sur 4xx.
 */
export async function fetchData<T>(path: string, options: { signal?: AbortSignal } = {}): Promise<T> {
  const response = await fetchWithRetry(
    `${API_BASE_URL}/api/data${path}`,
    { headers: await getAuthHeaders(), signal: options.signal },
    { attempts: 3, timeoutMs: 20_000, signal: options.signal },
  );

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(body?.error || 'حدث خطأ ما');
  }
  return body?.data as T;
}

/**
 * Modification/suppression via le serveur (requireAuth + noStore côté
 * /api/data). Aucun réessai automatique : une mutation rejouée sans clé
 * d'idempotence pourrait s'appliquer deux fois.
 */
export async function mutateData<T>(
  path: string,
  method: 'PATCH' | 'DELETE',
  body?: unknown,
): Promise<T> {
  const result = await apiRequest<{ data: T }>(`${API_BASE_URL}/api/data${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return result.data;
}
