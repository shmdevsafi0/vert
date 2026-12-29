import { useEffect, useRef, useState } from "react";
import html2canvas from "html2canvas";
import { Camera, Trash2, Upload } from "lucide-react";
import Header from "../components/Header";
import Sidebar from "../components/Sidebar";
import Footer from "../components/Footer";
import { MemberCard } from "@/components/MemberCard";
import { downloadPdf } from "@/lib/pdfFile";
import { buildPrintDocument, renderPdf, type DocumentContent } from "@/lib/documentRenderer";
import { QADA_MARAHIL_CATEGORY } from "@/lib/documentCategories";
import { CARD_CONFIG } from "@/lib/cardConfig";

type MembershipTemplateId = "membership-card" | "membership-form";

const templates: { id: MembershipTemplateId; label: string; description: string; icon: string }[] = [
  { id: "membership-card", label: "بطاقة عضوية", description: "بطاقة عضوية القائد", icon: "🪪" },
  { id: "membership-form", label: "استمارة الانخراط", description: "استمارة الانخراط الكاملة", icon: "📄" },
];

const CARD_FIELDS = ["fullName", "birthDate", "role"] as const;
const FORM_FIELDS = [
  "fullName",
  "birthDate",
  "birthPlace",
  "nationalId",
  "address",
  "phone",
  "email",
  "season",
  "branch",
  "role",
] as const;

const PHOTO_WIDTH = 600;
const PHOTO_HEIGHT = 800;
const CARD_PHOTO_SIZE = 600;

function cropImage(src: string, width: number, height: number) {
  return new Promise<string>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.max(width / image.width, height / image.height);
      const drawWidth = image.width * scale;
      const drawHeight = image.height * scale;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d")?.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
      resolve(canvas.toDataURL("image/jpeg", 0.9));
    };
    image.onerror = () => reject(new Error("تعذّر قراءة الصورة."));
    image.src = src;
  });
}

function downloadDataUrl(dataUrl: string, filename: string) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  link.click();
}

function DocumentGeneratorContent() {
  const [template, setTemplate] = useState<MembershipTemplateId | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [isExporting, setIsExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [cardCapture, setCardCapture] = useState<{ fullName: string; birthDate: string; role: string; photo: string } | null>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!cardCapture) return;
    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(async () => {
        const el = cardRef.current;
        if (!el) return;
        try {
          const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: "#f4f4f4" });
          const safeName = cardCapture.fullName.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
          downloadDataUrl(canvas.toDataURL("image/png"), `carte-${safeName}.png`);
          setNotice("تم تحميل البطاقة");
        } catch (error) {
          console.error("Erreur génération carte:", error);
          setNotice(error instanceof Error ? error.message : String(error));
        }
      }),
    );
    return () => cancelAnimationFrame(frame);
  }, [cardCapture]);

  const readPhoto = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setNotice("الملف المختار ليس صورة");
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        setPhoto(await cropImage(String(reader.result), PHOTO_WIDTH, PHOTO_HEIGHT));
        setNotice(null);
      } catch (error) {
        setNotice(error instanceof Error ? error.message : String(error));
      }
    };
    reader.readAsDataURL(file);
  };

  const setValue = (key: string, value: string) => setValues((current) => ({ ...current, [key]: value }));

  const chooseTemplate = (id: MembershipTemplateId) => {
    setTemplate(id);
    setValues({ season: CARD_CONFIG.season, branch: CARD_CONFIG.branch });
    setNotice(null);
  };

  const input = (key: string, label: string) => (
    <label key={key} className="block space-y-2">
      <span className="block text-sm font-bold text-brand-900/70">{label}</span>
      <input
        value={values[key] || ""}
        onChange={(event) => setValue(key, event.target.value)}
        className="w-full rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 font-medium outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 focus:bg-white"
      />
    </label>
  );

  const fieldLabels: Record<string, string> = {
    fullName: "الاسم و النسب *",
    birthDate: "تاريخ الازدياد",
    birthPlace: "مكان الازدياد",
    nationalId: "رقم البطاقة الوطنية",
    address: "العنوان",
    phone: "الهاتف",
    email: "البريد الإلكتروني",
    season: "الموسم الكشفي",
    branch: "الفرع",
    role: "الدور",
  };

  const makeDocument = async () => {
    if (!template) return;
    if (!values.fullName?.trim()) {
      setNotice("الاسم و النسب مطلوب");
      return;
    }
    if (!photo) {
      setNotice("صورة العضو مطلوبة");
      return;
    }

    setIsExporting(true);
    setNotice(null);
    try {
      if (template === "membership-card") {
        const squarePhoto = await cropImage(photo, CARD_PHOTO_SIZE, CARD_PHOTO_SIZE);
        setCardCapture({
          fullName: values.fullName.trim(),
          birthDate: values.birthDate?.trim() || "",
          role: values.role?.trim() || "",
          photo: squarePhoto,
        });
        return;
      }
      const header = { category: QADA_MARAHIL_CATEGORY, categoryLogoSrc: QADA_MARAHIL_CATEGORY.logo_url };
      const content: DocumentContent = { values, rows: [], photo };
      const { name, pages } = buildPrintDocument(template, content, header);
      const pdf = await renderPdf({ name, pages });
      setNotice(await downloadPdf(pdf));
    } catch (error) {
      console.error("Erreur génération document:", error);
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setIsExporting(false);
    }
  };

  const fields = template === "membership-card" ? CARD_FIELDS : FORM_FIELDS;

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black shm-text-gradient md:text-4xl">إنشاء المستندات</h1>
          <p className="mt-3 text-sm font-medium text-brand-900/60">إنشاء وطباعة مستندات PDF الرسمية</p>
          <div className="mt-4 flex items-center gap-3">
            <span className="h-3 w-3 rounded-full" style={{ backgroundColor: QADA_MARAHIL_CATEGORY.couleur }} />
            <span className="text-sm font-bold text-gray-700">الفئة: {QADA_MARAHIL_CATEGORY.nom_ar}</span>
          </div>
        </div>
        {template && (
          <button onClick={() => setTemplate(null)} className="btn btn-secondary px-4 py-2 text-sm">
            العودة إلى النماذج
          </button>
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
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            makeDocument();
          }}
          className="space-y-6"
        >
          <section className="shm-card space-y-6">
            <span className="block text-sm font-bold text-brand-900/70">صورة العضو *</span>
            <div className="flex flex-col items-center gap-5 sm:flex-row">
              {photo ? (
                <img src={photo} alt="صورة العضو" className="h-52 w-40 rounded-xl border border-brand-200 object-cover" />
              ) : (
                <div className="flex h-52 w-40 items-center justify-center rounded-xl border-2 border-dashed border-brand-200 bg-brand-50 text-center text-sm font-medium text-brand-900/50">
                  لا توجد صورة
                </div>
              )}
              <div className="flex flex-wrap gap-3">
                <button type="button" onClick={() => cameraInputRef.current?.click()} className="btn btn-secondary flex items-center gap-2 px-4 py-2 text-sm">
                  <Camera className="h-4 w-4" /> فتح الكاميرا
                </button>
                <button type="button" onClick={() => fileInputRef.current?.click()} className="btn btn-secondary flex items-center gap-2 px-4 py-2 text-sm">
                  <Upload className="h-4 w-4" /> تحميل صورة
                </button>
                {photo && (
                  <button type="button" onClick={() => setPhoto(null)} className="btn btn-secondary flex items-center gap-2 px-4 py-2 text-sm">
                    <Trash2 className="h-4 w-4" /> حذف الصورة
                  </button>
                )}
              </div>
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="user"
                className="hidden"
                onChange={(event) => {
                  readPhoto(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(event) => {
                  readPhoto(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">{fields.map((key) => input(key, fieldLabels[key]))}</div>
          </section>
          <button
            type="submit"
            disabled={isExporting}
            className="btn btn-primary w-full rounded-2xl px-6 py-4 shadow-lg shadow-brand-700/20 sm:w-auto"
          >
            {isExporting ? "جاري التحضير..." : template === "membership-card" ? "إنشاء البطاقة" : "إنشاء PDF"}
          </button>
          {notice && <p className="text-sm font-bold text-emerald-700">{notice}</p>}
        </form>
      )}

      {cardCapture && (
        <div style={{ position: "fixed", left: -99999, top: 0 }} aria-hidden>
          <MemberCard
            ref={cardRef}
            firstName={cardCapture.fullName}
            lastName=""
            birthDate={cardCapture.birthDate}
            role={cardCapture.role}
            photoUrl={cardCapture.photo}
          />
        </div>
      )}
    </div>
  );
}

export default function NouveauDocumentQada() {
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
