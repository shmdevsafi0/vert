import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import html2canvas from "html2canvas";
import { MemberCard } from "@/components/MemberCard";
import { apiRequest } from "@/lib/api";
import { API_BASE_URL } from "@/lib/apiConfig";
import { createZip, type ZipEntry } from "@/lib/zip";

interface BatchMember {
  id: string;
  generated_id: string;
  first_name: string;
  last_name: string;
  birth_date: string | null;
  pdf_url: string | null;
}

interface MembersResponse {
  error: null;
  data: BatchMember[];
}

interface QrResponse {
  error: null;
  data: { id: string; qrDataUrl: string }[];
}

interface CardPublishResponse {
  error: null;
  data: { cardUrl: string };
}

const QR_BATCH_SIZE = 20;

function waitForPaint() {
  return new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

function dataUrlToBytes(dataUrl: string): Uint8Array<ArrayBuffer> {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

function safeFileName(value: string) {
  return value.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
}

function hasLegacyCardUrl(value: string | null) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return !url.pathname.includes("/object/public/member-cards/");
  } catch {
    return true;
  }
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function MemberCardsBatch() {
  const [members, setMembers] = useState<BatchMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [rendering, setRendering] = useState<{ member: BatchMember; qrDataUrl: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    apiRequest<MembersResponse>(`${API_BASE_URL}/api/badges/members`)
      .then((json) => setMembers(json.data))
      .catch((e) => setError(e instanceof Error ? e.message : "Erreur de chargement"))
      .finally(() => setLoading(false));
  }, []);

  const allSelected = members.length > 0 && selected.size === members.length;
  const selectedLegacyMembers = members.filter((member) => selected.has(member.id) && hasLegacyCardUrl(member.pdf_url));

  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(members.map((member) => member.id)));

  const toggleOne = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function publishSelectedCards() {
    if (selectedLegacyMembers.length === 0) return;

    setRunning(true);
    setError(null);
    setNotice(null);
    let published = 0;
    let failures = 0;

    for (const [index, member] of selectedLegacyMembers.entries()) {
      setProgress({ done: index, total: selectedLegacyMembers.length });
      try {
        const result = await apiRequest<CardPublishResponse>(
          `${API_BASE_URL}/api/badges/${encodeURIComponent(member.generated_id)}/card/publish`,
          { method: "POST" },
        );
        setMembers((current) =>
          current.map((item) => (item.id === member.id ? { ...item, pdf_url: result.data.cardUrl } : item)),
        );
        published++;
      } catch {
        failures++;
      }
    }

    setNotice(`تم نشر ${published} بطاقة${failures > 0 ? ` · تعذّر تحويل ${failures}` : ""}`);
    setProgress(null);
    setRunning(false);
  }

  async function generate() {
    const selectedMembers = members.filter((member) => selected.has(member.id));
    if (selectedMembers.length === 0) return;

    setRunning(true);
    setError(null);
    setNotice(null);
    const entries: ZipEntry[] = [];
    let captureFailures = 0;
    let saveFailures = 0;
    try {
      const qrById = new Map<string, string>();
      for (let start = 0; start < selectedMembers.length; start += QR_BATCH_SIZE) {
        const ids = selectedMembers.slice(start, start + QR_BATCH_SIZE).map((member) => member.id);
        const json = await apiRequest<QrResponse>(`${API_BASE_URL}/api/badges/qr`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids }),
        });
        for (const item of json.data) qrById.set(item.id, item.qrDataUrl);
      }

      for (const [index, member] of selectedMembers.entries()) {
        setProgress({ done: index, total: selectedMembers.length });
        const qrDataUrl = qrById.get(member.id);
        if (!qrDataUrl) {
          captureFailures++;
          continue;
        }

        flushSync(() => setRendering({ member, qrDataUrl }));
        await waitForPaint();
        try {
          const el = cardRef.current;
          if (!el) throw new Error("La carte n'a pas été rendue.");
          const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: "#f4f4f4" });
          const dataUrl = canvas.toDataURL("image/png");
          try {
            await apiRequest(`${API_BASE_URL}/api/badges/${encodeURIComponent(member.generated_id)}/card`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ dataUrl }),
            });
          } catch {
            saveFailures++;
          }
          const name = safeFileName(`${member.first_name} ${member.last_name}`) || member.generated_id;
          entries.push({ name: `${member.generated_id}-${name}.png`, data: dataUrlToBytes(dataUrl) });
        } catch {
          captureFailures++;
        }
      }

      if (entries.length > 0) {
        downloadBlob(createZip(entries), `fiches-membres-${new Date().toISOString().slice(0, 10)}.zip`);
      }
      const parts = [`تم إنشاء ${entries.length} بطاقة`];
      if (captureFailures > 0) parts.push(`فشل إنشاء ${captureFailures}`);
      if (saveFailures > 0) parts.push(`لم تُحفظ على الخادم ${saveFailures}`);
      setNotice(parts.join(" · "));
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر إنشاء البطاقات.");
    } finally {
      setRendering(null);
      setProgress(null);
      setRunning(false);
    }
  }

  return (
    <section className="shm-card space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-lg font-black text-gray-800">بطاقات الأعضاء</h2>
        <span className="text-sm font-bold text-brand-900/70">
          محدّد: {selected.size} / {members.length}
        </span>
      </div>

      {loading ? (
        <p className="text-sm font-medium text-brand-900/60">جاري تحميل الأعضاء…</p>
      ) : members.length === 0 ? (
        <p className="text-sm font-medium text-brand-900/60">لا يوجد أعضاء.</p>
      ) : (
        <>
          <label className="flex cursor-pointer items-center gap-3 font-bold text-gray-800">
            <input type="checkbox" checked={allSelected} onChange={toggleAll} disabled={running} className="h-5 w-5" />
            تحديد الكل
          </label>
          <ul className="max-h-96 divide-y divide-brand-100 overflow-y-auto rounded-xl border border-brand-200">
            {members.map((member) => (
              <li key={member.id}>
                <label className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-brand-50">
                  <input
                    type="checkbox"
                    checked={selected.has(member.id)}
                    onChange={() => toggleOne(member.id)}
                    disabled={running}
                    className="h-5 w-5"
                  />
                  <span className="font-bold text-gray-800">
                    {member.first_name} {member.last_name}
                  </span>
                  <span className="text-sm text-gray-500">{member.generated_id}</span>
                </label>
              </li>
            ))}
          </ul>
          {selectedLegacyMembers.length > 0 && (
            <button
              type="button"
              onClick={publishSelectedCards}
              disabled={running}
              className="btn btn-secondary w-full rounded-2xl px-6 py-4 disabled:opacity-60 sm:w-auto"
            >
              {running ? "جاري التحويل…" : `تحويل ${selectedLegacyMembers.length} بطاقة قديمة إلى روابط عامة`}
            </button>
          )}
          <button
            type="button"
            onClick={generate}
            disabled={running || selected.size === 0}
            className="btn btn-primary w-full rounded-2xl px-6 py-4 shadow-lg shadow-brand-700/20 disabled:opacity-60 sm:w-auto"
          >
            {running
              ? progress
                ? `جاري الإنشاء ${progress.done} / ${progress.total}`
                : "جاري التحضير…"
              : `إنشاء ${selected.size} بطاقة`}
          </button>
        </>
      )}

      {error && <p className="text-sm font-bold text-red-600">{error}</p>}
      {notice && <p className="text-sm font-bold text-emerald-700">{notice}</p>}

      {rendering && (
        <div style={{ position: "fixed", left: -99999, top: 0 }} aria-hidden>
          <MemberCard
            ref={cardRef}
            firstName={rendering.member.first_name}
            lastName={rendering.member.last_name}
            birthDate={rendering.member.birth_date ?? undefined}
            qrCodeUrl={rendering.qrDataUrl}
          />
        </div>
      )}
    </section>
  );
}
