import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { Download, ExternalLink, Share2 } from "lucide-react";
import Header from "../components/Header";
import Sidebar from "../components/Sidebar";
import Footer from "../components/Footer";
import { downloadPdf, sharePdf } from "@/lib/pdfFile";
import { getCreatedReportPdf, type SavedReport } from "@/lib/reportsApi";

interface ReportSuccessState {
  report: SavedReport;
}

function ReportSuccessContent({ report }: { report: SavedReport }) {
  const pdf = useMemo(() => getCreatedReportPdf(report.id), [report.id]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (!pdf) return;
    const url = URL.createObjectURL(pdf);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [pdf]);

  const run = async (action: () => Promise<string>) => {
    setIsBusy(true);
    setMessage(null);
    try {
      const result = await action();
      if (result) setMessage(result);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذّر تنفيذ العملية.");
    } finally {
      setIsBusy(false);
    }
  };

  const fileTitle = report.title ?? "تقرير";

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <section className="shm-card space-y-4 text-center">
        <h1 className="text-3xl font-black shm-text-gradient md:text-4xl">تم إنشاء التقرير بنجاح</h1>
        <p className="text-sm font-medium text-brand-900/60">{fileTitle}</p>
        <div className="flex flex-wrap justify-center gap-3">
          {pdf && (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => run(() => downloadPdf(pdf, `${fileTitle}.pdf`))}
                className="btn btn-primary"
              >
                <Download size={18} />
                تحميل PDF
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => run(() => sharePdf(pdf, fileTitle, `${fileTitle}.pdf`))}
                className="btn btn-secondary"
              >
                <Share2 size={18} />
                مشاركة
              </button>
            </>
          )}
          {report.pdf_url && (
            <a href={report.pdf_url} target="_blank" rel="noreferrer" className="btn btn-secondary">
              <ExternalLink size={18} />
              فتح الرابط
            </a>
          )}
          <Link to="/reports" className="btn btn-ghost">
            قائمة التقارير
          </Link>
        </div>
        {message && <p className="text-sm font-bold text-brand-900/70">{message}</p>}
      </section>

      {previewUrl ? (
        <section className="shm-card p-0 overflow-hidden">
          <iframe src={previewUrl} title="معاينة التقرير" className="h-[1123px] w-full border-0" />
        </section>
      ) : (
        <p className="shm-card text-center text-brand-900/60">
          المعاينة غير متاحة بعد إعادة تحميل الصفحة. استخدم رابط الملف أو قائمة التقارير.
        </p>
      )}
    </div>
  );
}

export default function ReportSuccess() {
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const state = location.state as ReportSuccessState | null;

  if (!state?.report) return <Navigate to="/reports" replace />;

  return (
    <div className="flex flex-col min-h-screen bg-brand-50/40">
      <Header onMenuClick={() => setSidebarOpen(!sidebarOpen)} />

      <div className="flex flex-1">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <main className="flex-1 container mx-auto px-4 py-8">
          <ReportSuccessContent report={state.report} />
        </main>
      </div>

      <Footer />
    </div>
  );
}
