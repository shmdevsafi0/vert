/**
 * File d'attente hors ligne persistante (IndexedDB).
 *
 * Périmètre volontairement limité à ce que le client a décidé : la création /
 * enregistrement de documents peut être faite sans réseau (le PDF est généré
 * localement), donc elle est mise en file et rejouée. Les rapports, eux, ne
 * sont jamais écrits hors ligne (seule leur liste générale est mise en cache).
 *
 * Garanties :
 *  - persistance avant toute tentative réseau : fermer l'onglet ne perd rien ;
 *  - clé d'idempotence stable (UUID généré à la création) : un rejeu après
 *    coupure ne crée pas de doublon ;
 *  - backoff exponentiel + jitter, nombre de tentatives borné ;
 *  - un élément définitivement refusé (4xx) sort de la boucle et reste
 *    visible en erreur, sans blocage des suivants.
 */
import { idbDelete, idbGetAll, idbPut, STORES } from "./db";
import { API_BASE_URL } from "../apiConfig";
import { getAuthHeaders } from "../api";
import { backoffDelay, fetchWithTimeout, NetworkError } from "../network";
import type { DocumentContent } from "../documentRenderer";

export const OUTBOX_EVENT = "qada:outbox-changed";
const MAX_ATTEMPTS = 12;

export interface DocumentOutboxPayload {
  template_type: string;
  name: string;
  content: DocumentContent;
  pdf: string;
}

export interface OutboxItem {
  id: string;
  kind: "document";
  created_at: string;
  attempts: number;
  next_attempt_at: number;
  failed: boolean;
  last_error?: string;
  payload: DocumentOutboxPayload;
}

export interface OutboxStats {
  pending: number;
  failed: number;
}

function notify(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OUTBOX_EVENT));
  }
}

export async function enqueueDocument(payload: DocumentOutboxPayload, id: string): Promise<void> {
  const item: OutboxItem = {
    id,
    kind: "document",
    created_at: new Date().toISOString(),
    attempts: 0,
    next_attempt_at: Date.now(),
    failed: false,
    payload,
  };
  await idbPut(STORES.outbox, item);
  notify();
}

export async function getOutboxItems(): Promise<OutboxItem[]> {
  try {
    const items = await idbGetAll<OutboxItem>(STORES.outbox);
    return items.sort((a, b) => a.created_at.localeCompare(b.created_at));
  } catch {
    return [];
  }
}

export async function getOutboxStats(): Promise<OutboxStats> {
  const items = await getOutboxItems();
  return {
    pending: items.filter((item) => !item.failed).length,
    failed: items.filter((item) => item.failed).length,
  };
}

async function sendDocument(item: OutboxItem): Promise<"sent" | "retry" | "drop"> {
  let response: Response;
  try {
    response = await fetchWithTimeout(
      `${API_BASE_URL}/api/documents`,
      {
        method: "POST",
        headers: {
          ...(await getAuthHeaders()),
          "Content-Type": "application/json",
          "Idempotency-Key": item.id,
        },
        body: JSON.stringify({ ...item.payload, client_op_id: item.id }),
      },
      60_000,
    );
  } catch (error) {
    // Réseau absent ou serveur muet : on réessaiera plus tard.
    return error instanceof NetworkError ? "retry" : "retry";
  }

  if (response.ok) return "sent";

  // 401/403 : la session a expiré, inutile de réessayer en boucle. On garde
  // l'élément en erreur pour que le chef puisse se reconnecter.
  if (response.status === 401 || response.status === 403) return "drop";
  // 429/5xx : réessai ultérieur. 4xx métier : contenu invalide, abandon.
  if (response.status === 429 || response.status >= 500) return "retry";
  return "drop";
}

let flushing = false;

/** Rejoue les éléments dus. Idempotent : peut être appelé plusieurs fois. */
export async function flushOutbox(): Promise<OutboxStats> {
  if (flushing) return getOutboxStats();
  if (typeof navigator !== "undefined" && navigator.onLine === false) return getOutboxStats();

  flushing = true;
  try {
    const items = await getOutboxItems();
    for (const item of items) {
      if (item.failed) continue;
      if (item.next_attempt_at > Date.now()) continue;

      const outcome = await sendDocument(item);
      if (outcome === "sent") {
        await idbDelete(STORES.outbox, item.id);
        continue;
      }

      const attempts = item.attempts + 1;
      const failed = outcome === "drop" || attempts >= MAX_ATTEMPTS;
      await idbPut(STORES.outbox, {
        ...item,
        attempts,
        failed,
        next_attempt_at: Date.now() + backoffDelay(attempts, 1_000, 60_000),
        last_error: outcome === "drop" ? "rejected" : "network",
      });
    }
    notify();
    return await getOutboxStats();
  } finally {
    flushing = false;
  }
}
