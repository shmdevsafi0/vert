import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import html2canvas from "html2canvas";
import jsPDF from "jspdf";
import { DocumentHeader } from "@/components/DocumentHeader";
import type { DocumentHeaderData } from "@/lib/documentCategories";
import { cleanCustomPages, type CustomBlock, type CustomPage } from "@/lib/customDocument";

export type TemplateId =
  | "hierarchy"
  | "technical"
  | "proposals"
  | "custom"
  | "membership-form";

export const TEMPLATE_LABELS: Record<TemplateId, string> = {
  hierarchy: "هيكلة دورية",
  technical: "بطاقة تقنية",
  proposals: "مقترحات مرحلة",
  custom: "نموذج حر",
  "membership-form": "استمارة الانخراط",
};

export type PrintBlock =
  | { kind: "heading"; text: string; level: 1 | 2 | 3 }
  | { kind: "text"; text: string }
  | { kind: "keyvalue"; rows: [string, string][] }
  | { kind: "table"; columns: string[]; rows: string[][] }
  | { kind: "photo"; src: string }
  | ({ kind: "header" } & DocumentHeaderData);

export interface PrintDocument {
  name: string;
  pages: PrintBlock[][];
}

export interface DocumentContent {
  values: Record<string, string>;
  rows: string[][];
  blocks?: CustomPage[];
  photo?: string;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[character] || character);

const HEADING_TAGS = { 1: "h2", 2: "h3", 3: "h4" } as const;

function renderBlock(block: PrintBlock): string {
  if (block.kind === "header") {
    return renderToStaticMarkup(
      createElement(DocumentHeader, {
        category: block.category,
        categoryLogoSrc: block.categoryLogoSrc,
        baseUrl: window.location.origin,
      }),
    );
  }
  if (block.kind === "heading") {
    const tag = HEADING_TAGS[block.level];
    return `<${tag}>${escapeHtml(block.text)}</${tag}>`;
  }
  if (block.kind === "text") return `<p>${escapeHtml(block.text)}</p>`;
  if (block.kind === "photo") return `<div class="photo"><img src="${escapeHtml(block.src)}" alt=""></div>`;
  if (block.kind === "keyvalue") {
    return `<table class="keyvalue"><tbody>${block.rows
      .map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`)
      .join("")}</tbody></table>`;
  }
  return `<table><thead><tr>${block.columns.map((column) => `<th>${escapeHtml(column)}</th>`).join("")}</tr></thead><tbody>${block.rows
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`)
    .join("")}</tbody></table>`;
}

function buildHtml(documentData: PrintDocument) {
  const footer = `<footer class="footer">تم إنشاء هذا المستند بواسطة نظام إدارة التقارير · ${new Date().toLocaleDateString("fr-FR")}</footer>`;
  const sheets = documentData.pages
    .map((page) => `<section class="sheet">${page.map(renderBlock).join("")}${footer}</section>`)
    .join("");
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${escapeHtml(documentData.name)}</title><style>
    @page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;color:#243024;font-family:Tahoma,Arial,sans-serif;font-size:14px}.sheet{display:flex;flex-direction:column;width:794px;min-height:1120px;padding:38px 72px;background:#fff}h2{text-align:center;font-size:23px;margin:24px 0 12px}h3{font-size:16px;color:#624b2b;margin:20px 0 8px}h4{font-size:14px;font-weight:700;color:#624b2b;margin:16px 0 6px}p{line-height:1.9;white-space:pre-wrap;margin:10px 0}table{width:100%;border-collapse:collapse;margin:12px 0 18px}th,td{border:1px solid #d8c9a9;padding:10px 12px;text-align:right;vertical-align:top;line-height:1.7}th{background:#f5e6c8;color:#5f4a2b}.keyvalue th{width:34%}.keyvalue td{white-space:pre-wrap}.photo{display:flex;justify-content:center;margin:14px 0 6px}.photo img{width:150px;height:200px;object-fit:cover;border:2px solid #d8c9a9;border-radius:8px}.footer{margin-top:auto;border-top:1px solid #e2e8f0;padding-top:12px;text-align:center;color:#8993a1;font-size:11px}@media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
    </style></head><body>${sheets}</body></html>`;
}

function appendCanvas(pdf: jsPDF, canvas: HTMLCanvasElement) {
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const imgHeight = (canvas.height * pageWidth) / canvas.width;
  const imgData = canvas.toDataURL("image/jpeg", 0.92);

  let position = 0;
  pdf.addImage(imgData, "JPEG", 0, position, pageWidth, imgHeight);
  let heightLeft = imgHeight - pageHeight;
  while (heightLeft > 0) {
    position -= pageHeight;
    pdf.addPage();
    pdf.addImage(imgData, "JPEG", 0, position, pageWidth, imgHeight);
    heightLeft -= pageHeight;
  }
}

export async function renderPdf(documentData: PrintDocument): Promise<Blob> {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;left:0;top:0;width:794px;height:1123px;border:0;opacity:0;pointer-events:none";
  const loaded = new Promise<void>((resolve) => {
    frame.onload = () => resolve();
  });
  frame.srcdoc = buildHtml(documentData);
  document.body.appendChild(frame);

  try {
    await loaded;
    const doc = frame.contentDocument;
    if (!doc) throw new Error("تعذّر تحضير المستند.");

    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const sheets = Array.from(doc.querySelectorAll<HTMLElement>(".sheet"));
    for (let index = 0; index < sheets.length; index++) {
      const canvas = await html2canvas(sheets[index], {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
        windowWidth: 794,
      });
      if (index > 0) pdf.addPage();
      appendCanvas(pdf, canvas);
    }

    return pdf.output("blob");
  } finally {
    frame.remove();
  }
}

export function buildDocumentBlocks(
  template: Exclude<TemplateId, "custom">,
  values: Record<string, string>,
  rows: string[][],
  header: DocumentHeaderData,
  photo?: string,
) {
  const value = (key: string) => values[key]?.trim() || "—";
  const photoBlocks: PrintBlock[] = photo ? [{ kind: "photo", src: photo }] : [];
  let name = "مستند فوج عمر الفاروق";
  let blocks: PrintBlock[] = [];

  if (template === "hierarchy") {
    name = `هيكلة دورية ${value("patrolName")}`;
    blocks = [
      { kind: "heading", text: "هيكلة دورية", level: 1 },
      { kind: "heading", text: "معلومات الدورية", level: 2 },
      { kind: "keyvalue", rows: [["اسم الدورية", value("patrolName")], ["عدد الأفراد", value("memberCount")], ["الصيحة", value("cry")]] },
      { kind: "heading", text: "هيكلة الأفراد", level: 2 },
      {
        kind: "table",
        columns: ["المهمة", "الاسم"],
        rows: [
          ["الرائد", value("leader")],
          ["الكاتب", value("writer")],
          ["المساعد", value("assistant")],
          ...rows.filter((row) => row[0]).map((row) => [row[0], row[1]?.trim() || "—"]),
        ],
      },
    ];
  } else if (template === "technical") {
    name = `بطاقة تقنية — ${value("activity")}`;
    blocks = [
      { kind: "heading", text: "بطاقة تقنية", level: 1 },
      { kind: "keyvalue", rows: [["معدّ البطاقة التقنية", value("authorName")]] },
      { kind: "heading", text: "معلومات النشاط", level: 2 },
      { kind: "keyvalue", rows: [["النشاط", value("activity")], ["الهدف من النشاط", value("goal")], ["شعار النشاط", value("slogan")], ["التاريخ", value("date")], ["المكان", value("place")], ["الفئة المنظمة", value("organizingCategory")], ["المكلف بالإعلام", value("mediaContact")], ["الفئة المستهدفة", value("targetAudience")],["الحاجيات", value("needs")]] },
      ...(rows.some((row) => row.some((cell) => cell.trim())) ? [{ kind: "heading", text: "برنامج النشاط", level: 2 } as PrintBlock, { kind: "table", columns: ["التوقيت", "الفقرة"], rows: rows.filter((row) => row.some((cell) => cell.trim())) } as PrintBlock] : []),
    ];
  } else if (template === "membership-form") {
    name = `استمارة انخراط — ${value("fullName")}`;
    blocks = [
      { kind: "heading", text: "استمارة الانخراط", level: 1 },
      ...photoBlocks,
      { kind: "heading", text: "معلومات شخصية", level: 2 },
      { kind: "keyvalue", rows: [["الاسم و النسب", value("fullName")], ["تاريخ الازدياد", value("birthDate")], ["مكان الازدياد", value("birthPlace")], ["رقم البطاقة الوطنية", value("nationalId")], ["العنوان", value("address")], ["الهاتف", value("phone")], ["البريد الإلكتروني", value("email")]] },
      { kind: "heading", text: "معلومات الانخراط", level: 2 },
      { kind: "keyvalue", rows: [["الموسم الكشفي", value("season")], ["الفرع", value("branch")], ["الدور", value("role")]] },
    ];
  } else {
    name = `اقتراحات المرحلة — ${value("authorName")}`;
    blocks = [
      { kind: "heading", text: "اقتراحات المرحلة القادمة", level: 1 },
      { kind: "keyvalue", rows: [["معدّ الاقتراحات", value("authorName")]] },
      ...(values.intro?.trim() ? [{ kind: "text", text: values.intro.trim() } as PrintBlock] : []),
      { kind: "table", columns: ["التاريخ", "الحصة", "التفاصيل"], rows: rows.filter((row) => row.some((cell) => cell.trim())) },
    ];
  }

  return { name, blocks: [{ kind: "header", ...header } as PrintBlock, ...blocks] };
}

function toPrintBlock(block: CustomBlock): PrintBlock {
  if (block.kind === "heading") return { kind: "heading", text: block.text.trim(), level: block.level };
  if (block.kind === "paragraph") return { kind: "text", text: block.text.trim() };
  return {
    kind: "table",
    columns: block.columns.map((column) => column.trim()),
    rows: block.rows.map((row) => row.map((cell) => cell.trim())),
  };
}

function buildCustomDocument(values: Record<string, string>, pages: CustomPage[], header: DocumentHeaderData): PrintDocument {
  const headerBlock = { kind: "header", ...header } as PrintBlock;
  return {
    name: values.documentName?.trim() || "—",
    pages: cleanCustomPages(pages).map((page, index) => [
      ...(index === 0 ? [headerBlock] : []),
      ...page.map(toPrintBlock),
    ]),
  };
}

export function buildPrintDocument(template: TemplateId, content: DocumentContent, header: DocumentHeaderData): PrintDocument {
  if (template === "custom") return buildCustomDocument(content.values, content.blocks ?? [], header);
  const { name, blocks } = buildDocumentBlocks(template, content.values, content.rows, header, content.photo);
  return { name, pages: [blocks] };
}
