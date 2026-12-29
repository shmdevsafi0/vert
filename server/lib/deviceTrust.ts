import crypto from "node:crypto";
import { getServerSupabase } from "./supabase";

/**
 * Device trust — the mechanism behind "the chef's phone is recognized
 * for 10 days after an online login" from the v2.0 offline strategy.
 *
 * This is deliberately NOT the same token as the short-lived session
 * JWT (server/middleware/requireAuth.ts, 12h/21d, used for normal
 * online API calls). Device trust exists for one narrower purpose:
 * let the client locally verify "am I still allowed to read cached
 * offline data" WITHOUT a network call, for up to 10 days.
 *
 * How it works:
 *  1. On a successful ONLINE login, the server calls issueDeviceToken.
 *     It generates a random token, stores only its sha256 hash in
 *     `trusted_devices` (never the raw token), and returns the raw
 *     token + signed envelope + expiry to the client once.
 *  2. The client stores the raw token and expiry in IndexedDB (see
 *     client/lib/offline/deviceTrust.ts) and checks the expiry locally
 *     before showing cached member data. This never touches the
 *     network.
 *  3. Whenever the client IS online, it uses the normal session JWT
 *     for actual API calls.
 *
 * The signed envelope is an HMAC-SHA256 over the payload with
 * DEVICE_TOKEN_SECRET, so any future server-side re-verification can
 * prove the expiry came from this server rather than from the client.
 *
 * Note: this module only issues device records. There is currently no
 * route that verifies a device token server-side or revokes one; the
 * functions that used to do so were unreachable and have been removed
 * (see REFACTORING.md). Offline trust therefore only ever grants READ
 * access to already-cached data.
 */

const DEVICE_TRUST_LIFETIME_MS = 10 * 24 * 60 * 60 * 1000; // 10 days

export interface DeviceTokenIssueResult {
  deviceToken: string;
  signedEnvelope: string;
  expiresAt: string;
}

function getDeviceTokenSecret(): string {
  const secret = process.env.DEVICE_TOKEN_SECRET;
  if (!secret) {
    throw new Error("DEVICE_TOKEN_SECRET is not configured");
  }
  return secret;
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Builds a signed envelope the client can verify offline:
 *   base64url(payloadJson) + "." + hmacSha256(payloadJson)
 * This is intentionally simpler than a full JWT (no header, no alg
 * negotiation) since it only ever needs to be verified by this same
 * codebase with one fixed algorithm.
 */
function signEnvelope(payload: {
  chef_id: string;
  device_id: string;
  expires_at: string;
}): string {
  const secret = getDeviceTokenSecret();
  const payloadJson = JSON.stringify(payload);
  const payloadB64 = Buffer.from(payloadJson, "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${signature}`;
}

/**
 * Issue or refresh a trusted-device record for a chef who just logged
 * in online. Called from server/routes/auth.ts after a successful
 * CIN/password check.
 */
export async function issueDeviceToken(
  chefId: string,
  deviceId: string,
  deviceLabel?: string,
): Promise<DeviceTokenIssueResult> {
  const supabase = getServerSupabase();
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + DEVICE_TRUST_LIFETIME_MS);

  const { error } = await supabase.from("trusted_devices").upsert(
    {
      chef_id: chefId,
      device_id: deviceId,
      device_label: deviceLabel ?? null,
      device_token_hash: tokenHash,
      issued_at: issuedAt.toISOString(),
      expires_at: expiresAt.toISOString(),
      last_seen_online_at: issuedAt.toISOString(),
      revoked_at: null,
    },
    { onConflict: "chef_id,device_id" },
  );

  if (error) {
    throw new Error(`Failed to issue device token: ${error.message}`);
  }

  const signedEnvelope = signEnvelope({
    chef_id: chefId,
    device_id: deviceId,
    expires_at: expiresAt.toISOString(),
  });

  return {
    deviceToken: rawToken,
    signedEnvelope,
    expiresAt: expiresAt.toISOString(),
  };
}
