import { createCipheriv, randomBytes } from "node:crypto";

const PREFIX = "A1";
const IV_BYTES = 12;

export function readBadgeKey(): Buffer | null {
  const raw = process.env.BADGE_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

export function encryptBadgeToken(generatedId: string, key: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(PREFIX));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify({ m: generatedId }), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}.${Buffer.concat([iv, ciphertext, tag]).toString("base64url")}`;
}
