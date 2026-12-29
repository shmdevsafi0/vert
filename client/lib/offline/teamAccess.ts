import {
  clearFieldAccessToken,
  getFieldAccessToken,
  setFieldAccessToken,
  isJwtStillValid,
} from "../sessionStore";
import { API_BASE_URL } from "../apiConfig";
import { getAuthHeaders } from "../api";
import { getOrCreateDeviceId } from "./deviceTrust";

interface FieldAccessResponse {
  ok: boolean;
  token?: string;
}

/**
 * Redeems the shared field key once, online, for a 30-day local token.
 * After this the app can show the cached reports list with no network
 * at all (see pages/OfflineAccess.tsx and RequireAuth's
 * allowOfflineAccess). The token is never accepted by /api/data —
 * it only unlocks local reads.
 */
export type FieldAccessResult = "success" | "invalid" | "not-configured" | "unavailable";

export async function unlockFieldAccess(enteredKey: string): Promise<FieldAccessResult> {
  try {
    const deviceId = await getOrCreateDeviceId();
    const headers = await getAuthHeaders() as Record<string, string>;
    headers["Content-Type"] = "application/json";
    const res = await fetch(`${API_BASE_URL}/api/offline/verify-field-key`, {
      method: "POST",
      headers,
      body: JSON.stringify({ key: enteredKey.trim(), device_id: deviceId }),
    });
    if (res.status === 403) return "invalid";
    if (res.status === 503) return "not-configured";
    if (!res.ok) return "unavailable";
    const data = await res.json().catch(() => null) as FieldAccessResponse | null;
    if (!data?.ok || typeof data.token !== "string" || !data.token) return "unavailable";
    await setFieldAccessToken(data.token);
    return "success";
  } catch {
    return "unavailable";
  }
}

export async function hasFieldAccess(): Promise<boolean> {
  const token = await getFieldAccessToken();
  if (!token) return false;
  if (!isJwtStillValid(token)) {
    await clearFieldAccessToken();
    return false;
  }
  return true;
}
