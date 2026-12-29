/**
 * Client-side device trust.
 *
 * Mirrors server/lib/deviceTrust.ts. This module answers, without any
 * network access, the question the offline strategy hinges on:
 * "is this device still recognized as belonging to a chef who logged
 * in online within the last 10 days?"
 *
 * Storage choice — IndexedDB (via lib/offline/db.ts's `meta` store),
 * NOT localStorage: several browsers treat localStorage as more
 * disposable than IndexedDB, which is the wrong tradeoff for "the
 * thing that lets a chef work during a camp with no signal for a week".
 *
 * The session token itself stays in localStorage (sessionStore.ts).
 * Device trust is additive; it does not alter the online login flow.
 */

import { idbGet, idbPut, STORES } from "./db";

const DEVICE_ID_KEY = "device_id";
const DEVICE_TRUST_KEY = "device_trust";

interface StoredDeviceTrust {
  key: typeof DEVICE_TRUST_KEY;
  chef_id: string;
  signed_envelope: string;
  raw_token: string;
  expires_at: string;
}

/**
 * Returns this browser's stable device identifier, generating and
 * persisting one on first use. Deliberately not tied to any hardware
 * fingerprint (no canvas/audio fingerprinting) — it only needs to be
 * stable across sessions on THIS browser profile.
 */
export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await idbGet<{ key: string; value: string }>(
    STORES.meta,
    DEVICE_ID_KEY,
  );
  if (existing?.value) return existing.value;

  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `dev_${Date.now()}_${Math.random().toString(36).slice(2)}`;

  await idbPut(STORES.meta, { key: DEVICE_ID_KEY, value: id });
  return id;
}

/**
 * Call this right after a successful ONLINE login, if the server
 * response included a `device` block (server/routes/auth.ts). Stores
 * everything needed to later verify trust offline.
 */
export async function storeDeviceTrust(params: {
  chefId: string;
  rawToken: string;
  signedEnvelope: string;
  expiresAt: string;
}): Promise<void> {
  const record: StoredDeviceTrust = {
    key: DEVICE_TRUST_KEY,
    chef_id: params.chefId,
    signed_envelope: params.signedEnvelope,
    raw_token: params.rawToken,
    expires_at: params.expiresAt,
  };
  await idbPut(STORES.meta, record);
}

async function getStoredDeviceTrust(): Promise<StoredDeviceTrust | undefined> {
  return idbGet<StoredDeviceTrust>(STORES.meta, DEVICE_TRUST_KEY);
}

/**
 * The core offline check: a trust record exists for this chef and its
 * server-issued expiry has not passed according to the device clock.
 *
 * A malicious actor with access to the device's storage could, in
 * principle, extend expires_at locally. That is an accepted risk
 * explicitly scoped by the offline strategy: this is a convenience
 * mechanism for a chef's own phone during a camp, not a security
 * boundary against a compromised device. Offline trust only ever
 * grants READ access to already-cached data.
 */
export async function isDeviceTrusted(chefId: string): Promise<boolean> {
  const stored = await getStoredDeviceTrust();
  if (!stored) return false;
  if (stored.chef_id !== chefId) return false;

  const expiresAtMs = new Date(stored.expires_at).getTime();
  if (!Number.isFinite(expiresAtMs)) return false;

  return Date.now() < expiresAtMs;
}
