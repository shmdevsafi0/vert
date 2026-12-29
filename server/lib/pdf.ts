export const MAX_PDF_BYTES = 15 * 1024 * 1024;
// base64 : 4 caractères pour 3 octets, plus le remplissage.
export const MAX_PDF_BASE64_LENGTH = Math.ceil(MAX_PDF_BYTES / 3) * 4 + 4;

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export function decodePdf(base64: string): Buffer | null {
  if (!BASE64_PATTERN.test(base64)) return null;
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length === 0 || buffer.length > MAX_PDF_BYTES) return null;
  if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") return null;
  // Un PDF valide termine par %%EOF (éventuellement suivi d'espaces/octets).
  if (!buffer.subarray(Math.max(0, buffer.length - 2048)).includes("%%EOF")) return null;
  return buffer;
}
