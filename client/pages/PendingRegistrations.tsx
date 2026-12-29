import { useEffect, useRef, useState } from "react";
import html2canvas from "html2canvas";
import Header from "@/components/Header";
import Sidebar from "@/components/Sidebar";
import Footer from "@/components/Footer";
import { MemberCard } from "@/components/MemberCard";
import { apiRequest } from "@/lib/api";
import { API_BASE_URL } from "@/lib/apiConfig";
import { toast } from "@/hooks/use-toast";

interface PendingRequest {
  id: string;
  generated_id: string;
  first_name: string;
  last_name: string;
  birth_date: string | null;
  user_phone: string | null;
  email: string | null;
  additional_info: string | null;
}

interface PendingListResponse {
  error: null;
  data: PendingRequest[];
  nextOffset: number | null;
}

interface AcceptResponse {
  error: null;
  data: { id: string; generated_id: string; qrDataUrl: string };
}

type CardState =
  | { status: "pending" }
  | { status: "ready"; dataUrl: string; publicUrl: string | null; saved: boolean }
  | { status: "failed" };

interface CardSaveResponse {
  error: null;
  data: { cardUrl: string };
}

interface ValidatedMember {
  req: PendingRequest;
  qrDataUrl: string;
  card: CardState;
}

function errorMessage(e: unknown, fallback: string): string {
  return e instanceof Error ? e.message : fallback;
}

function documentBaseName(req: PendingRequest): string {
  const name = `${req.first_name} ${req.last_name}`.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
  return name || req.generated_id;
}

function downloadDataUrl(dataUrl: string, filename: string) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export default function PendingRegistrations() {
  const [requests, setRequests] = useState<PendingRequest[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [validated, setValidated] = useState<ValidatedMember | null>(null);
  const [capturing, setCapturing] = useState<{ req: PendingRequest; qrDataUrl: string } | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void loadRequests(0);
  }, []);

  useEffect(() => {
    if (!capturing) return;
    const { req, qrDataUrl } = capturing;
    let cancelled = false;

    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(async () => {
        const el = cardRef.current;
        if (!el) return;
        let card: CardState;
        try {
          const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: "#f4f4f4" });
          const dataUrl = canvas.toDataURL("image/png");
          downloadDataUrl(dataUrl, `carte-${documentBaseName(req)}.png`);
          let saved = true;
          let publicUrl: string | null = null;
          try {
            const result = await apiRequest<CardSaveResponse>(`${API_BASE_URL}/api/badges/${encodeURIComponent(req.generated_id)}/card`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ dataUrl }),
            });
            publicUrl = result.data.cardUrl;
          } catch {
            saved = false;
          }
          card = { status: "ready", dataUrl, publicUrl, saved };
        } catch {
          card = { status: "failed" };
        }
        if (cancelled) return;
        setValidated((current) => (current && current.req.id === req.id ? { req, qrDataUrl, card } : current));
        setCapturing(null);
      }),
    );

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [capturing]);

  async function loadRequests(offset: number) {
    if (offset === 0) {
      setLoading(true);
      setError("");
    } else {
      setLoadingMore(true);
    }
    try {
      const json = await apiRequest<PendingListResponse>(
        `${API_BASE_URL}/api/pending-registrations?offset=${offset}`,
      );
      setRequests((current) => (offset === 0 ? json.data : [...current, ...json.data]));
      setNextOffset(json.nextOffset);
    } catch (e) {
      setError(errorMessage(e, "Erreur de chargement"));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }

  async function handleReject(req: PendingRequest) {
    if (!confirm(`Refuser la demande de ${req.first_name} ${req.last_name} ?`)) return;
    setProcessingId(req.id);
    setError("");
    try {
      await apiRequest(`${API_BASE_URL}/api/pending-registrations/${req.id}/reject`, { method: "POST" });
      await loadRequests(0);
      toast({ title: "Demande refusée", description: "La demande d'inscription a été refusée." });
    } catch (e) {
      setError(errorMessage(e, "Erreur lors du refus"));
    } finally {
      setProcessingId(null);
    }
  }

  async function handleAccept(req: PendingRequest) {
    setProcessingId(req.id);
    setError("");
    setValidated(null);
    try {
      const accepted = await apiRequest<AcceptResponse>(`${API_BASE_URL}/api/pending-registrations/${req.id}/accept`, {
        method: "POST",
      });

      const { qrDataUrl } = accepted.data;
      downloadDataUrl(qrDataUrl, `badge-${documentBaseName(req)}.png`);
      setValidated({ req, qrDataUrl, card: { status: "pending" } });
      setCapturing({ req, qrDataUrl });
      await loadRequests(0);
      toast({
        title: "Membre validé",
        description: `${req.first_name} ${req.last_name} a été validé. Le QR et la carte sont prêts au téléchargement.`,
      });
    } catch (e) {
      setError(errorMessage(e, "Erreur lors de la validation du membre"));
    } finally {
      setProcessingId(null);
    }
  }

  return (
    <div className="flex flex-col min-h-screen bg-gray-50">
      <Header onMenuClick={() => setSidebarOpen(!sidebarOpen)} />

      <div className="flex flex-1">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <main className="flex-1 container mx-auto px-4 py-8">
          {error && <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-base font-semibold">{error}</div>}

          {validated && (
            <section className="mb-6 rounded-lg border border-green-200 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-4 mb-4">
                <div>
                  <p className="text-xl font-extrabold text-green-700">
                    Membre validé : {validated.req.first_name} {validated.req.last_name}
                  </p>
                  <p className="text-base font-semibold text-gray-700">{validated.req.generated_id}</p>
                </div>
                <button onClick={() => setValidated(null)} className="text-base font-bold text-gray-600 hover:text-gray-900">
                  Fermer
                </button>
              </div>

              <div className="grid gap-6 md:grid-cols-2">
                <div className="text-center">
                  <img
                    src={validated.qrDataUrl}
                    alt={`QR de ${validated.req.first_name} ${validated.req.last_name}`}
                    className="mx-auto w-48 h-48"
                  />
                  <a
                    href={validated.qrDataUrl}
                    download={`badge-${documentBaseName(validated.req)}.png`}
                    className="mt-3 inline-block text-base font-bold text-red-700"
                  >
                    Télécharger le QR (PNG)
                  </a>
                </div>

                <div className="text-center">
                  {validated.card.status === "ready" && (
                    <>
                      <img
                        src={validated.card.publicUrl ?? validated.card.dataUrl}
                        alt={`Carte de ${validated.req.first_name} ${validated.req.last_name}`}
                        className="mx-auto w-full max-w-md rounded"
                      />
                      <a
                        href={validated.card.dataUrl}
                        download={`carte-${documentBaseName(validated.req)}.png`}
                        className="mt-3 inline-block text-base font-bold text-red-700"
                      >
                        Télécharger la carte (PNG)
                      </a>
                      {!validated.card.saved && (
                        <p className="mt-2 text-base font-semibold text-red-600">La carte n'a pas pu être enregistrée sur le serveur.</p>
                      )}
                    </>
                  )}
                  {validated.card.status === "pending" && <p className="text-base font-semibold text-gray-700">Génération de la carte…</p>}
                  {validated.card.status === "failed" && (
                    <p className="text-base font-semibold text-red-600">La carte n'a pas pu être générée. Le QR reste disponible.</p>
                  )}
                </div>
              </div>
            </section>
          )}

          {loading ? (
            <p className="text-lg font-bold text-gray-700">Chargement…</p>
          ) : requests.length === 0 ? (
            <p className="text-lg font-bold text-gray-700">Aucune demande en attente.</p>
          ) : (
            <div className="space-y-4">
              {requests.map((req) => (
                <div key={req.id} className="border border-gray-200 bg-white rounded-lg p-4 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xl font-extrabold text-gray-900">{req.first_name} {req.last_name}</p>
                    <p className="text-base font-semibold text-gray-700">{req.generated_id} · {req.birth_date ?? "date inconnue"} · {req.user_phone ?? "—"}</p>
                    <p className="text-base font-semibold text-gray-700">{req.email ?? "—"}</p>
                    {req.additional_info && <p className="text-base font-bold text-amber-700 mt-1">Infos : {req.additional_info}</p>}
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button
                      onClick={() => handleAccept(req)}
                      disabled={processingId === req.id}
                      className="px-6 py-3 bg-green-600 text-white rounded-lg text-base font-bold disabled:opacity-50"
                    >
                      {processingId === req.id ? "Validation…" : "Valider"}
                    </button>
                    <button
                      onClick={() => handleReject(req)}
                      disabled={processingId === req.id}
                      className="px-6 py-3 bg-red-50 text-red-700 border border-red-200 rounded-lg text-base font-bold disabled:opacity-50"
                    >
                      Refuser
                    </button>
                  </div>
                </div>
              ))}
              {nextOffset !== null && (
                <button
                  type="button"
                  onClick={() => loadRequests(nextOffset)}
                  disabled={loadingMore}
                  className="mx-auto flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-5 py-3 text-base font-bold text-gray-800 disabled:opacity-60"
                >
                  {loadingMore ? "Chargement…" : "Charger plus de demandes"}
                </button>
              )}
            </div>
          )}

          {capturing && (
            <div style={{ position: "fixed", left: -99999, top: 0 }} aria-hidden>
              <MemberCard
                ref={cardRef}
                firstName={capturing.req.first_name}
                lastName={capturing.req.last_name}
                birthDate={capturing.req.birth_date ?? undefined}
                qrCodeUrl={capturing.qrDataUrl}
              />
            </div>
          )}
        </main>
      </div>

      <Footer />
    </div>
  );
}
