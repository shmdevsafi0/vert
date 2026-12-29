import { useEffect, useState, useCallback } from 'react';
import { RefreshCw, UploadCloud, FileText } from 'lucide-react';
import Header from '../components/Header';
import Sidebar from '../components/Sidebar';
import Footer from '../components/Footer';
import { getCachedReports, getReportsLastSyncedAt, downloadReportsForOffline } from '../lib/offline/reportsCache';
import { getOutboxStats, OUTBOX_EVENT, type OutboxStats } from '../lib/offline/outbox';

export default function SyncCache() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [reportCount, setReportCount] = useState(0);
  const [reportsSyncedAt, setReportsSyncedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [outbox, setOutbox] = useState<OutboxStats>({ pending: 0, failed: 0 });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [reports, reportsSync] = await Promise.all([getCachedReports(), getReportsLastSyncedAt()]);
      setReportCount(reports.length);
      setReportsSyncedAt(reportsSync);
      setOutbox(await getOutboxStats());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    const handleOutbox = () => void getOutboxStats().then(setOutbox);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener(OUTBOX_EVENT, handleOutbox);
    handleOutbox();
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener(OUTBOX_EVENT, handleOutbox);
    };
  }, [load]);

  const handleDownloadNow = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      const reports = await downloadReportsForOffline();
      if (reports.error) setDownloadError(reports.error);
    } finally {
      setDownloading(false);
      await load();
    }
  };

  const formatSyncDate = (date: Date | null) =>
    date ? date.toLocaleString('ar') : 'لم تتم المزامنة أبداً';

  return (
    <div className="flex flex-col min-h-screen bg-brand-50/40">
      <Header onMenuClick={() => setSidebarOpen(!sidebarOpen)} />
      <div className="flex flex-1">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <main className="flex-1 container mx-auto px-4 py-8 max-w-2xl">
          <div className="mb-6 flex items-center justify-between flex-wrap gap-3">
            <div>
              <h1 className="section-title">مساحة التخزين</h1>
              <span
                className={`inline-flex items-center gap-1.5 mt-1 rounded-full px-3 py-1 text-xs font-bold ${
                  isOnline ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                {isOnline ? 'متصل' : 'بدون اتصال'}
              </span>
            </div>
            <div className="flex gap-2 flex-wrap">
              <button
                onClick={load}
                disabled={loading}
                className="btn btn-secondary"
              >
                <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                تحديث
              </button>
              <button
                onClick={handleDownloadNow}
                disabled={downloading || !isOnline}
                title={!isOnline ? 'يلزم الاتصال للتحميل' : undefined}
                className="btn btn-primary"
              >
                <UploadCloud size={16} className={downloading ? 'animate-pulse' : ''} />
                {downloading ? 'جارٍ التحميل...' : 'تحميل التقارير'}
              </button>
            </div>
          </div>

          {downloadError && (
            <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg">
              <p className="text-red-700 text-sm font-medium">{downloadError}</p>
            </div>
          )}

          <div className="bg-white rounded-xl border border-brand-100 shadow-sm p-6">
            <h2 className="font-bold text-brand-900 mb-4">البيانات المتاحة بدون اتصال</h2>
            <div className="flex items-center justify-between py-3">
              <div className="flex items-center gap-3">
                <FileText size={18} className="text-brand-700 flex-shrink-0" />
                <div>
                  <p className="font-medium text-brand-900 text-sm">التقارير</p>
                  <p className="text-xs text-brand-900/60">
                    آخر مزامنة: {formatSyncDate(reportsSyncedAt)}
                  </p>
                </div>
              </div>
              <span className={`text-sm font-bold ${reportCount > 0 ? 'text-emerald-600' : 'text-gray-400'}`}>
                {reportCount} {reportCount === 1 ? 'تقرير' : 'تقارير'}
              </span>
            </div>
            <div className="flex items-center justify-between py-3 border-t border-brand-100">
              <div className="flex items-center gap-3">
                <UploadCloud size={18} className="text-brand-700 flex-shrink-0" />
                <div>
                  <p className="font-medium text-brand-900 text-sm">مستندات في انتظار المزامنة</p>
                  <p className="text-xs text-brand-900/60">
                    تُرسل تلقائياً عند عودة الاتصال
                  </p>
                </div>
              </div>
              <span className={`text-sm font-bold ${outbox.failed > 0 ? 'text-red-600' : outbox.pending > 0 ? 'text-amber-600' : 'text-gray-400'}`}>
                {outbox.pending} قيد الانتظار{outbox.failed > 0 ? ` — ${outbox.failed} خطأ` : ''}
              </span>
            </div>
          </div>
        </main>
      </div>
      <Footer />
    </div>
  );
}
