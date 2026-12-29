/**
 * Export PDF — téléchargement navigateur uniquement. Le dépôt qada n'a
 * ni @capacitor/filesystem ni @capacitor/share (voir package.json).
 */

export const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve((reader.result as string).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

const makeFileName = () => `document-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.pdf`;

export async function downloadPdf(blob: Blob, fileName = makeFileName()): Promise<string> {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "✓ تم تنزيل الملف";
}

export async function sharePdf(blob: Blob, title: string, fileName = makeFileName()): Promise<string> {
  const file = new File([blob], fileName, { type: "application/pdf" });
  if (!navigator.canShare?.({ files: [file] })) return downloadPdf(blob, fileName);
  try {
    await navigator.share({ files: [file], title });
    return "✓ تمت المشاركة";
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return "";
    throw error;
  }
}
