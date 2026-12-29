import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Eye, Download, Edit, Trash2, X, Save, Loader2 } from 'lucide-react';
import { fetchData, mutateData } from '../lib/api';
import Header from '../components/Header';
import Sidebar from '../components/Sidebar';
import Footer from '../components/Footer';
import { toast } from '@/hooks/use-toast';
import { getCachedReports } from '../lib/offline';
import { NetworkError } from '../lib/network';

interface Report {
  id: string;
  title: string | null;
  location: string | null;
  time: string | null;
  objective: string | null;
  responsible: string | null;
  category: string | null;
  beneficiary: string | null;
  description_original: string | null;
  description_reformulated: string | null;
  pdf_url: string | null;
  created_at: string;
}

export default function Reports() {
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [reports, setReports] = useState<Report[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isOfflineCache, setIsOfflineCache] = useState(false);
  const [editingReport, setEditingReport] = useState<Report | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleDeleteReport = async (report: Report) => {
    if (!confirm(`هل تريد حذف التقرير "${report.title || 'بدون عنوان'}" نهائياً؟`)) return;
    setDeletingId(report.id);
    try {
      await mutateData(`/reports/${report.id}`, 'DELETE');
      setReports((prev) => prev.filter((r) => r.id !== report.id));
      toast({ title: 'تم حذف التقرير', description: 'تم حذف التقرير نهائياً.' });
    } catch (err) {
      toast({
        title: 'خطأ',
        description: err instanceof Error ? err.message : 'تعذّر حذف التقرير',
        variant: 'destructive',
      });
    } finally {
      setDeletingId(null);
    }
  };

  useEffect(() => {
    const controller = new AbortController();

    const fetchReports = async (silent = false) => {
      try {
        if (!silent) {
          setIsLoading(true);
          setError(null);
        }
        const data = await fetchData<Report[]>('/reports', { signal: controller.signal });
        setIsOfflineCache(false);
        setError(null);
        setReports(data || []);
      } catch (error) {
        if (controller.signal.aborted) return;
        const msg = error instanceof Error ? error.message : 'خطأ غير معروف';
        console.error('[ERROR] Failed to fetch reports:', msg);

        const authFailure = ['Authentication required', 'Invalid authentication token', 'Invalid or expired authentication token'].includes(msg);
        const networkFailure = error instanceof NetworkError;

        // Repli sur le cache : session expirée (comportement historique) OU
        // connexion instable/absente — c'est exactement le cas d'usage du
        // mode hors ligne sur le terrain.
        if (authFailure || networkFailure) {
          const cachedReports = await getCachedReports();
          if (cachedReports.length > 0) {
            setReports(cachedReports.map((report) => ({
              ...report,
              description_original: null,
              description_reformulated: null,
              pdf_url: null,
            })));
            setIsOfflineCache(true);
            setError(null);
            return;
          }
        }
        if (!silent) setError(`حدث خطأ أثناء تحميل التقارير: ${msg}`);
      } finally {
        if (!silent && !controller.signal.aborted) setIsLoading(false);
      }
    };

    void fetchReports();

    // Actualisation automatique, uniquement quand le réseau est là.
    const interval = setInterval(() => {
      if (typeof navigator === 'undefined' || navigator.onLine) void fetchReports(true);
    }, 30000);

    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, []);

  const filteredReports = reports.filter(
    (report) =>
      (report.title || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (report.location || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (report.category || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (report.responsible || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('ar', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="flex flex-col min-h-screen bg-brand-50/40">
      <Header onMenuClick={() => setSidebarOpen(!sidebarOpen)} />

      <div className="flex flex-1">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <main className="flex-1 container mx-auto px-4 py-8">
          {isOfflineCache && (
            <div className="mb-6 p-4 bg-amber-50 border border-amber-200 rounded-lg">
              <p className="text-amber-800 text-sm font-medium">
                يتم عرض التقارير المحفوظة على هذا الجهاز؛ قد لا تكون محدّثة.
              </p>
            </div>
          )}

          {/* Error Banner */}
          {error && (
            <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg">
              <p className="text-red-700 text-sm font-medium">{error}</p>
            </div>
          )}

          {/* Header */}
          <div className="mb-8">
            <h1 className="section-title">التقارير المسجلة</h1>
            <p className="text-brand-900/70">
              {filteredReports.length} تقرير في المجموع
            </p>
          </div>

          {/* Search Bar */}
          <div className="mb-6">
            <div className="relative">
              <Search className="absolute start-3 top-3 text-gray-400" size={20} />
              <input
                type="text"
                placeholder="ابحث بالعنوان أو الدورية أو النشاط..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full ps-10 pe-4 py-2 border border-brand-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-700"
              />
            </div>
          </div>

          {/* Loading State */}
          {isLoading && (
            <div className="flex items-center justify-center py-12">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-600"></div>
              <p className="ms-2 text-brand-900/70">جارٍ تحميل التقارير...</p>
            </div>
          )}

          {/* Reports List */}
          {!isLoading && (
            <div className="space-y-4">
              {filteredReports.length > 0 ? (
                filteredReports.map((report) => (
                  <div
                    key={report.id}
                    className="bg-white rounded-xl border border-brand-100 shadow-sm p-6 hover:shadow-lg hover:border-brand-200 transition-all"
                  >
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex-1">
                        <h3 className="text-lg font-semibold text-brand-900">
                          {report.title || 'تقرير بدون عنوان'}
                        </h3>
                        <div className="flex gap-4 mt-2 text-sm text-brand-900/70">
                          {report.location && (
                            <span className="inline-block px-3 py-1 bg-warm/15 text-warm rounded-full">
                              {report.location}
                            </span>
                          )}
                          {report.category && (
                            <span className="inline-block px-3 py-1 bg-brand-100 text-brand-800 rounded-full">
                              {report.category}
                            </span>
                          )}
                        </div>
                      </div>
                      <time className="text-xs text-brand-900/60">
                        {formatDate(report.created_at)}
                      </time>
                    </div>
                    <p className="text-brand-900/70 text-sm line-clamp-2 mb-4">
                      {report.description_reformulated || report.description_original || report.objective || 'لا يوجد وصف متاح'}
                    </p>
                    {!isOfflineCache && <div className="flex justify-end gap-2">
                      <button
                        onClick={() => navigate(`/reports/${report.id}`)}
                        className="btn btn-ghost text-brand-700"
                        title="عرض المزيد"
                      >
                        <Eye size={18} />
                        <span>عرض المزيد</span>
                      </button>
                      {report.pdf_url && (
                        <button
                          onClick={() => {
                            const link = document.createElement('a');
                            link.href = report.pdf_url as string;
                            link.download = `rapport-${report.id}.pdf`;
                            document.body.appendChild(link);
                            link.click();
                            document.body.removeChild(link);
                          }}
                          className="btn-icon text-brand-700 hover:bg-brand-50 active:bg-brand-100"
                          title="تحميل ملف PDF"
                        >
                          <Download size={18} />
                        </button>
                      )}
                      <button
                        onClick={() => setEditingReport(report)}
                        className="btn-icon text-brand-600 hover:bg-brand-50 active:bg-brand-100"
                        title="تعديل"
                      >
                        <Edit size={18} />
                      </button>
                      <button
                        onClick={() => handleDeleteReport(report)}
                        disabled={deletingId === report.id}
                        className="btn-icon text-red-600 hover:bg-red-50 active:bg-red-100 disabled:opacity-40"
                        title="حذف"
                      >
                        <Trash2 size={18} />
                      </button>
                    </div>}
                  </div>
                ))
              ) : (
                <div className="bg-white rounded-xl border border-brand-100 shadow-sm px-6 py-12 text-center">
                  <p className="text-brand-900/60 text-sm">
                    {searchTerm ? 'لا توجد تقارير تطابق بحثك' : 'لا توجد تقارير مسجلة'}
                  </p>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      <Footer />

      {editingReport && (
        <EditReportModal
          report={editingReport}
          onClose={() => setEditingReport(null)}
          onSaved={(updated) => {
            setReports((prev) => prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)));
            setEditingReport(null);
          }}
        />
      )}
    </div>
  );
}

function EditReportModal({
  report,
  onClose,
  onSaved,
}: {
  report: Report;
  onClose: () => void;
  onSaved: (updated: Report) => void;
}) {
  const [title, setTitle] = useState(report.title || '');
  const [location, setLocation] = useState(report.location || '');
  const [category, setCategory] = useState(report.category || '');
  const [description, setDescription] = useState(
    report.description_reformulated || report.description_original || '',
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    if (!title.trim()) {
      setError('العنوان مطلوب');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await mutateData<Report>(`/reports/${report.id}`, 'PATCH', {
        title: title.trim(),
        location: location.trim() || null,
        category: category.trim() || null,
        description_reformulated: description.trim() || null,
      });
      onSaved(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر الحفظ');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-lg font-bold text-brand-900">تعديل التقرير</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-brand-900/70">
            <X size={20} />
          </button>
        </div>

        <div className="space-y-4 mb-6">
          <div>
            <label className="block text-xs font-medium text-brand-900/60 mb-1">العنوان</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full border border-brand-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-brand-900/60 mb-1">المكان</label>
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full border border-brand-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-brand-900/60 mb-1">الفئة</label>
            <input
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full border border-brand-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-brand-900/60 mb-1">الوصف</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              className="w-full border border-brand-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            />
          </div>
        </div>

        {error && <p className="text-red-600 text-sm mb-4">{error}</p>}

        <button
          onClick={handleSave}
          disabled={saving}
          className="btn btn-primary w-full py-3"
        >
          {saving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
          {saving ? 'جارٍ الحفظ...' : 'حفظ'}
        </button>
      </div>
    </div>
  );
}
