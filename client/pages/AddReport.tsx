import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import Header from "../components/Header";
import Sidebar from "../components/Sidebar";
import Footer from "../components/Footer";
import { cn } from "@/lib/utils";
import { MUTAQADDIM_CATEGORY, resolveDocumentHeader } from "@/lib/documentCategories";
import { renderPdf } from "@/lib/documentRenderer";
import { buildReportDocument } from "@/lib/reportDocument";
import { createReport, type ReportInput } from "@/lib/reportsApi";

const ORGANIZING_CATEGORIES = [
  { id: "ashbal_zahrat", label: "براعم و أشبال و زهرات" },
  { id: "kashafa_mourshidat", label: "كشافة و مرشدات" },
  { id: "kashaf_moutaqadim_raidat", label: "كشاف متقدم و رائدات" },
  { id: "jawala_dalilat", label: "الجوالة و الدليلات" },
];

const inputClass =
  "w-full rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 font-medium outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 focus:bg-white";

const emptyForm = {
  title: "",
  authorName: "",
  location: "",
  date: "",
  time: "",
  objective: "",
  boysCount: "0",
  girlsCount: "0",
  leadersCount: "0",
  description: "",
  evaluationPositive: "",
  evaluationNegative: "",
  recommendations: "",
};

type FormState = typeof emptyForm;

const toCount = (value: string) => Math.max(0, Math.floor(Number(value) || 0));
const optionalText = (value: string) => value.trim() || null;

function AddReportContent() {
  const navigate = useNavigate();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [selectedOrganizers, setSelectedOrganizers] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const setField = (name: keyof FormState, value: string) => setForm((current) => ({ ...current, [name]: value }));

  const toggleOrganizer = (id: string) => {
    setSelectedOrganizers((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const field = (name: keyof FormState, label: string, props: { type?: string; required?: boolean; min?: number } = {}) => (
    <label className="block space-y-2">
      <span className="block text-sm font-bold text-brand-900/70">{label}</span>
      <input
        type={props.type ?? "text"}
        name={name}
        value={form[name]}
        required={props.required}
        min={props.min}
        onChange={(event) => setField(name, event.target.value)}
        className={inputClass}
      />
    </label>
  );

  const textarea = (name: keyof FormState, label: string, rows: number, required = false) => (
    <label className="block space-y-2">
      <span className="block text-sm font-bold text-brand-900/70">{label}</span>
      <textarea
        name={name}
        rows={rows}
        required={required}
        value={form[name]}
        onChange={(event) => setField(name, event.target.value)}
        className={cn(inputClass, "resize-y")}
      />
    </label>
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (selectedOrganizers.length === 0) {
      setNotice("يرجى اختيار فئة منظمة واحدة على الأقل.");
      return;
    }

    const organizingLabels = selectedOrganizers
      .map((id) => ORGANIZING_CATEGORIES.find((item) => item.id === id)?.label)
      .filter(Boolean)
      .join(" - ");

    const report: ReportInput = {
      title: form.title.trim(),
      author_name: form.authorName.trim(),
      location: form.location.trim(),
      date: form.date || null,
      time: form.time,
      objective: form.objective.trim(),
      participants_boys: toCount(form.boysCount),
      participants_girls: toCount(form.girlsCount),
      leaders_count: toCount(form.leadersCount),
      category: organizingLabels,
      description_original: form.description.trim(),
      evaluation_positive: optionalText(form.evaluationPositive),
      evaluation_negative: optionalText(form.evaluationNegative),
      recommendations: optionalText(form.recommendations),
    };

    setIsSubmitting(true);
    setNotice(null);
    try {
      const header = await resolveDocumentHeader();
      const pdf = await renderPdf(buildReportDocument(report, header));
      const saved = await createReport(report, pdf);
      navigate("/report-success", { state: { report: saved } });
    } catch (error) {
      console.error("Report save error:", error);
      setNotice(error instanceof Error ? error.message : "حدث خطأ أثناء إرسال التقرير.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black shm-text-gradient md:text-4xl">إضافة تقرير SHM</h1>
          <p className="mt-3 text-sm font-medium text-brand-900/60">إنشاء تقرير نشاط وحفظه بصيغة PDF</p>
          <div className="mt-4 flex items-center gap-3">
            <span className="h-3 w-3 rounded-full" style={{ backgroundColor: MUTAQADDIM_CATEGORY.couleur }} />
            <span className="text-sm font-bold text-gray-700">الفئة المستهدفة: {MUTAQADDIM_CATEGORY.nom_ar}</span>
          </div>
        </div>
      </div>

      <form onSubmit={submit} className="space-y-6">
        <section className="shm-card grid gap-4 sm:grid-cols-2">
          <h2 className="sm:col-span-2 text-lg font-black text-gray-800">معلومات التقرير</h2>
          {field("authorName", "اسم المُعدّ / الصفة", { required: true })}
          {field("title", "عنوان التقرير", { required: true })}
          {field("location", "المكان", { required: true })}
          {field("date", "التاريخ", { type: "date" })}
          {field("time", "الوقت", { type: "time", required: true })}
          {field("leadersCount", "عدد القادة", { type: "number", min: 0, required: true })}
        </section>

        <section className="shm-card space-y-4">
          <h2 className="text-lg font-black text-gray-800">الفئة المنظمة *</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {ORGANIZING_CATEGORIES.map((item) => {
              const selected = selectedOrganizers.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleOrganizer(item.id)}
                  aria-pressed={selected}
                  className={cn(
                    "rounded-2xl border-2 px-4 py-4 text-sm font-black transition",
                    selected
                      ? "border-transparent bg-brand-700 text-white shadow-lg shadow-brand-700/20"
                      : "border-transparent bg-brand-50 text-brand-900/60 hover:bg-brand-100",
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </section>

        <section className="shm-card grid gap-4 sm:grid-cols-2">
          <h2 className="sm:col-span-2 text-lg font-black text-gray-800">المشاركون والنشاط</h2>
          {field("boysCount", "عدد الذكور", { type: "number", min: 0 })}
          {field("girlsCount", "عدد الإناث", { type: "number", min: 0 })}
          <div className="sm:col-span-2">{textarea("objective", "الهدف / السياق", 2, true)}</div>
          <div className="sm:col-span-2">{textarea("description", "الوصف التفصيلي", 5, true)}</div>
        </section>

        <section className="shm-card grid gap-4 sm:grid-cols-2">
          <h2 className="sm:col-span-2 text-lg font-black text-gray-800">التقييم والتوصيات</h2>
          {textarea("evaluationPositive", "التقييم (نقط إيجابية)", 3)}
          {textarea("evaluationNegative", "التقييم (نقط سلبية)", 3)}
          <div className="sm:col-span-2">{textarea("recommendations", "التوصيات", 3)}</div>
        </section>

        <button
          type="submit"
          disabled={isSubmitting}
          className="btn btn-primary w-full rounded-2xl px-6 py-4 shadow-lg shadow-brand-700/20 sm:w-auto"
        >
          {isSubmitting ? "جاري إنشاء التقرير..." : "إرسال التقرير"}
        </button>
        {notice && <p className="text-sm font-bold text-red-600">{notice}</p>}
      </form>
    </div>
  );
}

export default function AddReport() {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="flex flex-col min-h-screen bg-brand-50/40">
      <Header onMenuClick={() => setSidebarOpen(!sidebarOpen)} />

      <div className="flex flex-1">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <main className="flex-1 container mx-auto px-4 py-8">
          <AddReportContent />
        </main>
      </div>

      <Footer />
    </div>
  );
}
