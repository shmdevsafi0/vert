/**
 * Client API pour le générateur de documents.
 *
 * Toutes les requêtes passent par /api/documents (requireAuth) : un chef ne
 * peut jamais lire/modifier/supprimer les documents d'un autre.
 *
 * Robustesse réseau : le PDF est généré localement, donc une création peut
 * avoir lieu sans connexion. Dans ce cas le document est mis en file
 * persistante (IndexedDB) avec un identifiant d'idempotence stable et sera
 * rejoué au retour du réseau, sans doublon.
 */
import { apiRequest, getAuthHeaders } from "@/lib/api";
import { API_BASE_URL } from "@/lib/apiConfig";
import type { DocumentContent, TemplateId } from "@/lib/documentRenderer";
import { blobToBase64 } from "@/lib/pdfFile";
import { fetchWithRetry, NetworkError } from "@/lib/network";
import { enqueueDocument } from "@/lib/offline/outbox";

export interface SavedDocument {
  id: string;
  template_type: TemplateId;
  name: string;
  content: DocumentContent;
  url: string | null;
  created_at: string;
}

function newOperationId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const random = (Math.random() * 16) | 0;
    const value = char === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

export async function listDocuments(): Promise<SavedDocument[]> {
  const body = await apiRequest<{ documents: SavedDocument[] }>(`${API_BASE_URL}/api/documents`);
  return body.documents;
}

export interface CreateDocumentResult {
  /** true : le document est enregistré localement et sera envoyé plus tard. */
  queued: boolean;
}

export async function createDocument(
  document: Pick<SavedDocument, "template_type" | "name" | "content"> & { pdf: Blob },
): Promise<CreateDocumentResult> {
  const pdf = await blobToBase64(document.pdf);
  const operationId = newOperationId();
  const payload = {
    template_type: document.template_type,
    name: document.name,
    content: document.content,
    pdf,
  };

  try {
    const response = await fetchWithRetry(
      `${API_BASE_URL}/api/documents`,
      {
        method: "POST",
        headers: {
          ...(await getAuthHeaders()),
          "Content-Type": "application/json",
          "Idempotency-Key": operationId,
        },
        body: JSON.stringify({ ...payload, client_op_id: operationId }),
      },
      { attempts: 2, timeoutMs: 60_000, baseDelayMs: 500 },
    );

    if (response.ok) return { queued: false };

    if (response.status === 429 || response.status >= 500) {
      await enqueueDocument(payload, operationId);
      return { queued: true };
    }

    const body = await response.json().catch(() => null);
    throw new Error(body?.error || "تعذّر حفظ المستند.");
  } catch (error) {
    if (error instanceof NetworkError) {
      await enqueueDocument(payload, operationId);
      return { queued: true };
    }
    throw error;
  }
}

export async function deleteDocument(id: string): Promise<void> {
  await apiRequest(`${API_BASE_URL}/api/documents/${encodeURIComponent(id)}`, { method: "DELETE" });
}
