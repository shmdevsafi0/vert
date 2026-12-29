import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const PREFIX = "A1";
const IV_BYTES = 12;

export function readBadgeKey(): Buffer | null {
  const raw = process.env.BADGE_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

export function readBadgeKeys(): Buffer[] {
  const values = [process.env.BADGE_ENCRYPTION_KEY, process.env.BADGE_ENCRYPTION_KEY_NEXT];
  return values.flatMap((value) => {
    if (!value?.trim()) return [];
    const key = Buffer.from(value.trim(), "base64");
    return key.length === 32 ? [key] : [];
  }).filter((key, index, keys) => keys.findIndex((candidate) => candidate.equals(key)) === index);
}

export function decryptBadgeToken(token: string, keys: Buffer[]): string | null {
  const [prefix, encoded, ...extra] = token.split(".");
  if (prefix !== PREFIX || !encoded || extra.length > 0) return null;

  const payload = Buffer.from(encoded, "base64url");
  if (payload.length <= IV_BYTES + 16 || payload.toString("base64url") !== encoded) return null;

  const iv = payload.subarray(0, IV_BYTES);
  const ciphertext = payload.subarray(IV_BYTES, -16);
  const tag = payload.subarray(-16);

  for (const key of keys) {
    try {
      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAAD(Buffer.from(PREFIX));
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
      const parsed: unknown = JSON.parse(plaintext);
      if (typeof parsed === "object" && parsed !== null && "m" in parsed) {
        const generatedId = (parsed as { m?: unknown }).m;
        if (typeof generatedId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(generatedId)) return generatedId;
      }
    } catch {
      continue;
    }
  }

  return null;
}

export function encryptBadgeToken(generatedId: string, key: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(PREFIX));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify({ m: generatedId }), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}.${Buffer.concat([iv, ciphertext, tag]).toString("base64url")}`;
}
