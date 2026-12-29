import type { DocumentHeaderData } from "@/lib/documentCategories";
import type { PrintDocument } from "@/lib/documentRenderer";
import type { ReportInput } from "@/lib/reportsApi";

export function buildReportDocument(report: ReportInput, header: DocumentHeaderData): PrintDocument {
  const value = (text: string | null) => text?.trim() || "غير محدد";

  return {
    name: `تقرير — ${report.title}`,
    pages: [
      [
        { kind: "header", ...header },
        { kind: "heading", text: `تقرير حول: ${report.title}`, level: 1 },
        {
          kind: "keyvalue",
          rows: [
            ["الفئة المستهدفة", header.category.nom_ar],
            ["المكان", value(report.location)],
            ["التاريخ", value(report.date)],
            ["الوقت", value(report.time)],
            ["الجهة المنظمة", value(report.category)],
            [
              "عدد المشاركين",
              `${report.participants_boys} ذكور | ${report.participants_girls} إناث | ${report.leaders_count} قادة`,
            ],
            ["الهدف من النشاط", value(report.objective)],
            ["سير النشاط", value(report.description_original)],
            ["النقاط الإيجابية", value(report.evaluation_positive)],
            ["النقاط السلبية", value(report.evaluation_negative)],
            ["التوصيات", value(report.recommendations)],
          ],
        },
      ],
    ],
  };
}
