import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import Header from "../components/Header";
import Sidebar from "../components/Sidebar";
import Footer from "../components/Footer";
import ListFiltersBar from "@/components/ListFiltersBar";
import { downloadPdf } from "@/lib/pdfFile";
import { buildPrintDocument, renderPdf, TEMPLATE_LABELS, type TemplateId } from "@/lib/documentRenderer";
import { deleteDocument, listDocuments, type SavedDocument } from "@/lib/documentsApi";
import { MUTAQADDIM_CATEGORY, resolveDocumentHeader } from "@/lib/documentCategories";
import { EMPTY_LIST_FILTERS, filterItems, type ListFilters } from "@/lib/listFilters";

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

function MesDocumentsContent() {
  const navigate = useNavigate();
  const [docs, setDocs] = useState<SavedDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filters, setFilters] = useState<ListFilters>(EMPTY_LIST_FILTERS);

  useEffect(() => {
    listDocuments()
      .then(setDocs)
      .catch((error) => setNotice(errorMessage(error)))
      .finally(() => setLoading(false));
  }, []);

  const visibleDocs = useMemo(() => filterItems(docs, filters, (doc) => doc.name), [docs, filters]);

  const handleDelete = async (doc: SavedDocument) => {
    if (!window.confirm(`حذف المستند «${doc.name}» نهائيًا؟`)) return;
    setDeleting(doc.id);
    setNotice(null);
    try {
      await deleteDocument(doc.id);
      setDocs((previous) => previous.filter((item) => item.id !== doc.id));
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setDeleting(null);
    }
  };

  const handleRegenerate = async (doc: SavedDocument) => {
    setExporting(doc.id);
    setNotice(null);
    try {
      const header = await resolveDocumentHeader();
      const { pages } = buildPrintDocument(doc.template_type, doc.content, header);
      setNotice(await downloadPdf(await renderPdf({ name: doc.name, pages })));
    } catch (error) {
      console.error("Erreur génération PDF:", error);
      setNotice(errorMessage(error));
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black shm-text-gradient md:text-4xl">المستندات</h1>
          <p className="mt-3 text-sm font-medium text-brand-900/60">المستندات المحفوظة</p>
        </div>
        <button onClick={() => navigate("/nouveau-document")} className="btn btn-primary px-5 py-3 text-sm shadow-lg shadow-brand-700/20">
          + إنشاء مستند
        </button>
      </div>

      {notice && <p className="text-sm font-bold text-emerald-700">{notice}</p>}

      {loading ? (
        <p className="text-center text-gray-400 font-bold">جاري التحميل...</p>
      ) : docs.length === 0 ? (
        <p className="text-center text-gray-400 font-bold">لا توجد مستندات محفوظة.</p>
      ) : (
        <>
          <ListFiltersBar value={filters} onChange={setFilters} />

          {visibleDocs.length === 0 ? (
            <p className="text-center text-gray-400 font-bold">لا توجد نتائج مطابقة للبحث أو الفلاتر.</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {visibleDocs.map((doc) => {
                return (
                  <div key={doc.id} className="shm-card space-y-3">
                    <div>
                      <p className="font-black text-gray-800">{doc.name}</p>
                      <p className="mt-1 text-xs font-medium text-gray-400">
                        {TEMPLATE_LABELS[doc.template_type as TemplateId] ?? doc.template_type} · {new Date(doc.created_at).toLocaleDateString("ar")}
                      </p>
                      <p className="mt-2 flex items-center gap-2 text-xs font-bold text-brand-900/70">
                        <span className="h-3 w-3 rounded-full" style={{ backgroundColor: MUTAQADDIM_CATEGORY.couleur }} />
                        {MUTAQADDIM_CATEGORY.nom_ar}
                      </p>
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        onClick={() => handleRegenerate(doc)}
                        disabled={exporting === doc.id}
                        className="btn btn-primary flex-1 py-2 text-xs"
                      >
                        {exporting === doc.id ? "جاري التجهيز..." : "تحميل PDF"}
                      </button>
                      <button
                        onClick={() => handleDelete(doc)}
                        disabled={deleting === doc.id}
                        className="btn btn-danger px-3 py-2 text-xs"
                      >
                        حذف
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function MesDocuments() {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="flex flex-col min-h-screen bg-brand-50/40">
      <Header onMenuClick={() => setSidebarOpen(!sidebarOpen)} />

      <div className="flex flex-1">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <main className="flex-1 container mx-auto px-4 py-8">
          <MesDocumentsContent />
        </main>
      </div>

      <Footer />
    </div>
  );
}
