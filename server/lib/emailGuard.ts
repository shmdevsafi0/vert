import { consumeOnce, consumeRateLimit } from "./rateLimit";

/**
 * Garde-fous anti-abus SMTP.
 *
 * Objectif : le portail ne doit jamais pouvoir servir de relais de spam, de
 * « mail bomb » vers une boîte réelle, ni d'outil d'énumération de comptes.
 *
 * Défenses appliquées ici (toutes côté serveur, aucun client ne peut les
 * contourner) :
 *  - normalisation + validation stricte de l'adresse (longueur, caractères) ;
 *  - rejet de tout caractère de contrôle (CR/LF, NUL, tabulation) : injection
 *    d'en-têtes impossible même si un champ est un jour concaténé ;
 *  - plafond par destinataire (10/h), plafond quotidien (5/j) et délai
 *    minimum de 60 s entre deux envois vers la même adresse, en plus du
 *    limiteur par IP posé sur la route ;
 *  - aucun contenu HTML fourni par l'utilisateur : le corps est un gabarit
 *    fixe, les seules variables (prénom, code) sont échappées.
 */

const MAX_EMAIL_LENGTH = 254;
const EMAIL_PATTERN = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export class InvalidEmailError extends Error {}

export function normalizeEmail(raw: unknown): string {
  if (typeof raw !== "string") throw new InvalidEmailError("email");
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > MAX_EMAIL_LENGTH) throw new InvalidEmailError("email");
  // Contrôle explicite : \r \n \0 \t et tout autre caractère de contrôle.
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) throw new InvalidEmailError("email");
  if (!EMAIL_PATTERN.test(trimmed)) throw new InvalidEmailError("email");
  return trimmed;
}

/** Nettoie un libellé destiné au corps du message (jamais à un en-tête). */
export function sanitizeDisplayName(raw: unknown, maxLength = 80): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export interface EmailQuotaResult {
  allowed: boolean;
  reason?: "recipient-window" | "recipient-daily" | "too-soon";
  retryAfterSeconds?: number;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const PER_RECIPIENT_PER_HOUR = 10;
const PER_RECIPIENT_PER_DAY = 5;
const MIN_INTERVAL_MS = 60 * 1000;

/**
 * Réserve un envoi vers `email`. À appeler AVANT de générer le PIN et de
 * contacter le SMTP. Le compteur est partagé entre instances si un magasin
 * Redis est configuré (voir server/lib/rateLimit.ts).
 */
export async function reserveEmailSend(email: string): Promise<EmailQuotaResult> {
  const hourly = await consumeRateLimit(`smtp:recipient:hour:${email}`, HOUR_MS, PER_RECIPIENT_PER_HOUR);
  if (!hourly.allowed) {
    return { allowed: false, reason: "recipient-window", retryAfterSeconds: hourly.retryAfterSeconds };
  }

  const daily = await consumeRateLimit(`smtp:recipient:day:${email}`, DAY_MS, PER_RECIPIENT_PER_DAY);
  if (!daily.allowed) {
    return { allowed: false, reason: "recipient-daily", retryAfterSeconds: daily.retryAfterSeconds };
  }

  const immediate = await consumeOnce(`smtp:recipient:min:${email}`, MIN_INTERVAL_MS);
  if (!immediate) {
    return { allowed: false, reason: "too-soon", retryAfterSeconds: Math.ceil(MIN_INTERVAL_MS / 1000) };
  }

  return { allowed: true };
}

/** Paramètres de transport Nodemailer : délais courts, pas de pièce jointe. */
export function smtpTransportOptions() {
  return {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 15_000,
    // Aucun envoi en masse depuis cette application.
    pool: false,
    maxConnections: 1,
    tls: { minVersion: "TLSv1.2" as const },
  };
}
