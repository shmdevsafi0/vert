import { createHash, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { counterStore } from "./rateLimit";

/**
 * Émission et révocation des jetons de session chefs.
 *
 * Le jeton est un JWT HS256 avec :
 *  - `aud` = shm-chefs : un jeton du portail membres ne peut pas ouvrir l'API chefs ;
 *  - `iss` = qada-api : un jeton signé par un autre service avec le même secret
 *    (rotation partagée) n'est pas accepté ;
 *  - `jti` : identifiant unique permettant une révocation ciblée (déconnexion) ;
 *  - une durée de vie courte par défaut (12 h), 21 j uniquement si l'utilisateur
 *    a explicitement demandé « se souvenir de moi ».
 */

export const TOKEN_ISSUER = "qada-api";
export const TOKEN_AUDIENCE = "shm-chefs";
export const TOKEN_ALGORITHM = "HS256" as const;

const SHORT_TTL_SECONDS = 12 * 60 * 60;
const LONG_TTL_SECONDS = 21 * 24 * 60 * 60;

export interface SessionClaims {
  user_id: string;
  jti: string;
  exp: number;
  iat: number;
  aud: string;
  iss: string;
}

export function getJwtSecret(): string | null {
  const secret = process.env.JWT_SECRET?.trim();
  return secret ? secret : null;
}

export function signSessionToken(userId: string, rememberMe: boolean): string {
  const secret = getJwtSecret();
  if (!secret) throw new Error("JWT_SECRET is not configured");

  return jwt.sign(
    { user_id: userId, aud: TOKEN_AUDIENCE, iss: TOKEN_ISSUER },
    secret,
    {
      algorithm: TOKEN_ALGORITHM,
      expiresIn: rememberMe ? LONG_TTL_SECONDS : SHORT_TTL_SECONDS,
      jwtid: randomUUID(),
    },
  );
}

function revocationKey(jti: string): string {
  return `revoked-token:${jti}`;
}

/** Révoque un jeton jusqu'à son expiration naturelle (max 22 jours). */
export async function revokeSessionToken(jti: string, expSeconds: number): Promise<void> {
  const ttlMs = Math.max(1_000, expSeconds * 1000 - Date.now());
  if (ttlMs > 22 * 24 * 60 * 60 * 1000) return;
  await counterStore.set(revocationKey(jti), "1", ttlMs);
}

export async function isSessionTokenRevoked(jti: string): Promise<boolean> {
  if (!jti) return true;
  return (await counterStore.get(revocationKey(jti))) !== null;
}

/** Empreinte courte d'un jeton, pour les journaux (jamais le jeton lui-même). */
export function tokenFingerprint(token: string): string {
  return createHash("sha256").update(token).digest("hex").slice(0, 16);
}
