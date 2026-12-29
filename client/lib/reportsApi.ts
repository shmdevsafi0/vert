import { apiRequest } from "@/lib/api";
import { API_BASE_URL } from "@/lib/apiConfig";
import { blobToBase64 } from "@/lib/pdfFile";

export interface ReportInput {
  title: string;
  author_name: string;
  location: string;
  date: string | null;
  time: string;
  objective: string;
  participants_boys: number;
  participants_girls: number;
  leaders_count: number;
  category: string;
  description_original: string;
  evaluation_positive: string | null;
  evaluation_negative: string | null;
  recommendations: string | null;
}

export interface SavedReport {
  id: string;
  title: string | null;
  pdf_url: string | null;
  created_at: string;
}

const createdPdfs = new Map<string, Blob>();

/** PDF généré pendant la création, gardé le temps d'afficher la page de succès. */
export function getCreatedReportPdf(id: string): Blob | undefined {
  return createdPdfs.get(id);
}

export async function createReport(report: ReportInput, pdf: Blob): Promise<SavedReport> {
  const body = await apiRequest<{ data: SavedReport }>(`${API_BASE_URL}/api/data/reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...report, pdf: await blobToBase64(pdf) }),
  });
  createdPdfs.clear();
  createdPdfs.set(body.data.id, pdf);
  return body.data;
}
