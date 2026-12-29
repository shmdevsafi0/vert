import { useState } from "react";
import { useNavigate } from "react-router-dom";
import Header from "../components/Header";
import Sidebar from "../components/Sidebar";
import Footer from "../components/Footer";
import CustomDocumentBuilder from "@/components/CustomDocumentBuilder";
import MemberCardsBatch from "@/components/MemberCardsBatch";
import { downloadPdf } from "@/lib/pdfFile";
import { buildPrintDocument, renderPdf, type DocumentContent, type TemplateId } from "@/lib/documentRenderer";
import { cleanCustomPages, type CustomPage } from "@/lib/customDocument";
import { createDocument } from "@/lib/documentsApi";
import { resolveDocumentHeader } from "@/lib/documentCategories";

/**
 * Générateur PDF du portail Mutaqaddim.
 */
type Choice = TemplateId | "member-cards";

const templates: { id: Choice; label: string; description: string; icon: string }[] = [
  { id: "technical", label: "بطاقة تقنية", description: "تفاصيل نشاط أو خرجة", icon: "📋" },
  { id: "proposals", label: "مقترحات مرحلة", description: "برنامج الدورية للموسم", icon: "🗓️" },
  { id: "custom", label: "نموذج حر", description: "إنشاء مستند مخصص", icon: "📝" },
  { id: "member-cards", label: "بطاقات الأعضاء", description: "إنشاء بطاقات متعددة مع رمز QR", icon: "🪪" },
];

function DocumentGeneratorContent() {
  const navigate = useNavigate();
  const [template, setTemplate] = useState<Choice | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<string[][]>([["", ""]]);
  const [customName, setCustomName] = useState("");
  const [customPages, setCustomPages] = useState<CustomPage[]>([[]]);
  const [isExporting, setIsExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const setValue = (key: string, value: string) => setValues((current) => ({ ...current, [key]: value }));
  const setRowValue = (rowIndex: number, cellIndex: number, value: string) => {
    setRows((current) =>
      current.map((row, index) => (index === rowIndex ? row.map((cell, column) => (column === cellIndex ? value : cell)) : row)),
    );
  };

  const chooseTemplate = (id: Choice) => {
    setTemplate(id);
    setValues({});
    setRows([["", "", ...(id === "proposals" ? [""] : [])]]);
  };

  const input = (key: string, label: string, placeholder = "") => (
    <label key={key} className="block space-y-2">
      <span className="block text-sm font-bold text-brand-900/70">{label}</span>
      <input
        value={values[key] || ""}
        placeholder={placeholder}
        onChange={(event) => setValue(key, event.target.value)}
        className="w-full rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 font-medium outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 focus:bg-white"
      />
    </label>
  );

  const textarea = (key: string, label: string, rowsCount = 3) => (
    <label key={key} className="block space-y-2">
      <span className="block text-sm font-bold text-brand-900/70">{label}</span>
      <textarea
        rows={rowsCount}
        value={values[key] || ""}
        onChange={(event) => setValue(key, event.target.value)}
        className="w-full resize-y rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 font-medium outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 focus:bg-white"
      />
    </label>
  );

  const makeDocument = async () => {
    if (!template || template === "member-cards") return;
    if ((template === "technical" || template === "proposals") && !values.authorName?.trim()) {
      setNotice("اسم المعدّ مطلوب");
      return;
    }
    if (template === "custom" && cleanCustomPages(customPages).length === 0) {
      setNotice("أضف عنواناً أو فقرة أو جدولاً على الأقل");
      return;
    }

    setIsExporting(true);
    setNotice(null);
    try {
      const header = await resolveDocumentHeader();
      const content: DocumentContent =
        template === "custom"
          ? { values: { documentName: customName }, rows: [], blocks: cleanCustomPages(customPages) }
          : { values, rows };
      const { name, pages } = buildPrintDocument(template, content, header);
      const pdf = await renderPdf({ name, pages });
      const downloadNotice = await downloadPdf(pdf);
      const saved = await createDocument({ template_type: template, name, content, pdf });
      setNotice(
        saved.queued
          ? `${downloadNotice} — سيُحفظ المستند تلقائياً في قائمة المستندات عند عودة الاتصال.`
          : downloadNotice,
      );
    } catch (error) {
      console.error("Erreur génération PDF:", error);
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black shm-text-gradient md:text-4xl">إنشاء المستندات</h1>
          <p className="mt-3 text-sm font-medium text-brand-900/60">إنشاء وطباعة مستندات PDF الرسمية</p>
        </div>
        {template ? (
          <button onClick={() => setTemplate(null)} className="btn btn-secondary px-4 py-2 text-sm">
            العودة إلى النماذج
          </button>
        ) : (
          <div className="flex flex-wrap gap-3">
            <button onClick={() => navigate("/mes-documents")} className="btn btn-secondary px-4 py-2 text-sm">
              المستندات المحفوظة
            </button>
          </div>
        )}
      </div>

      {!template ? (
        <div className="grid gap-5 sm:grid-cols-2">
          {templates.map((item) => (
            <button key={item.id} onClick={() => chooseTemplate(item.id)} className="shm-card group text-start hover:-translate-y-1">
              <span className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl shm-gradient text-2xl text-white shadow-sm">{item.icon}</span>
              <span className="block text-xl font-black text-gray-800">{item.label}</span>
              <span className="mt-2 block text-sm font-medium text-brand-900/60">{item.description}</span>
            </button>
          ))}
        </div>
      ) : template === "member-cards" ? (
        <MemberCardsBatch />
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            makeDocument();
          }}
          className="space-y-6"
        >
          {template === "technical" && (
            <>
              <section className="shm-card">{input("authorName", "اسم المعدّ *")}</section>
              <section className="shm-card grid gap-4 sm:grid-cols-2">
                <h2 className="sm:col-span-2 text-lg font-black text-gray-800">معلومات النشاط</h2>
                {input("activity", "النشاط")}
                {textarea("goal", "الهدف من النشاط", 2)}
                {input("slogan", "شعار النشاط")}
                {input("date", "التاريخ")}
                {input("place", "المكان")}
                {input("organizingCategory", "الفئة المنظمة")}
                {input("mediaContact", "المكلف بالإعلام")}
                {textarea("targetAudience", "الفئة المستهدفة", 2)}
                {textarea("needs", "الحاجيات", 2)}
              </section>
              <section className="shm-card space-y-4">
                <h2 className="text-lg font-black text-gray-800">برنامج النشاط (اختياري)</h2>
                {rows.map((row, rowIndex) => (
                  <div key={rowIndex} className="grid gap-3 sm:grid-cols-[1fr_2fr_auto]">
                    {row.map((cell, cellIndex) => (
                      <input
                        key={cellIndex}
                        value={cell}
                        placeholder={cellIndex === 0 ? "التوقيت" : "الفقرة"}
                        onChange={(event) => setRowValue(rowIndex, cellIndex, event.target.value)}
                        className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 focus:bg-white transition"
                      />
                    ))}
                    <button
                      type="button"
                      onClick={() => setRows((current) => current.filter((_, index) => index !== rowIndex))}
                      className="btn btn-ghost px-3 font-bold"
                    >
                      حذف
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setRows((current) => [...current, ["", ""]])}
                  className="btn btn-secondary px-4 py-2 text-sm"
                >
                  + إضافة فقرة
                </button>
              </section>
            </>
          )}
          {template === "proposals" && (
            <>
              <section className="shm-card space-y-4">
                {input("authorName", "اسم المعدّ *")}
                {textarea("intro", "مقدمة (اختياري)", 3)}
              </section>
              <section className="shm-card space-y-4">
                <h2 className="text-lg font-black text-gray-800">البرنامج المقترح</h2>
                {rows.map((row, rowIndex) => (
                  <div key={rowIndex} className="grid gap-3 sm:grid-cols-[1fr_1fr_2fr_auto]">
                    {row.map((cell, cellIndex) => (
                      <input
                        key={cellIndex}
                        value={cell}
                        placeholder={["التاريخ", "الحصة", "التفاصيل"][cellIndex]}
                        onChange={(event) => setRowValue(rowIndex, cellIndex, event.target.value)}
                        className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 focus:bg-white transition"
                      />
                    ))}
                    <button
                      type="button"
                      onClick={() => setRows((current) => current.filter((_, index) => index !== rowIndex))}
                      className="btn btn-ghost px-3 font-bold"
                    >
                      حذف
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setRows((current) => [...current, ["", "", ""]])}
                  className="btn btn-secondary px-4 py-2 text-sm"
                >
                  + إضافة حصة
                </button>
              </section>
            </>
          )}
          {template === "custom" && (
            <CustomDocumentBuilder
              name={customName}
              onNameChange={setCustomName}
              pages={customPages}
              onPagesChange={setCustomPages}
            />
          )}
          <button
            type="submit"
            disabled={isExporting}
            className="btn btn-primary w-full rounded-2xl px-6 py-4 shadow-lg shadow-brand-700/20 sm:w-auto"
          >
            {isExporting ? "جاري تجهيز PDF..." : "إنشاء PDF"}
          </button>
          {notice && <p className="text-sm font-bold text-emerald-700">{notice}</p>}
        </form>
      )}
    </div>
  );
}

export default function NouveauDocument() {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="flex flex-col min-h-screen bg-brand-50/40">
      <Header onMenuClick={() => setSidebarOpen(!sidebarOpen)} />

      <div className="flex flex-1">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <main className="flex-1 container mx-auto px-4 py-8">
          <DocumentGeneratorContent />
        </main>
      </div>

      <Footer />
    </div>
  );
}
