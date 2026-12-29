import QRCode from "qrcode";
import { encryptBadgeToken } from "./badgeToken";
import { getServerSupabase } from "./supabase";
import { memberArtifactPath, storedMemberArtifactPath } from "./storagePaths";

export const MEMBER_ARTIFACTS_BUCKET = "member-artifacts";
export const MAX_CARD_BYTES = 3 * 1024 * 1024;

const PNG_DATA_URL_PREFIX = "data:image/png;base64,";
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export type ArtifactName = "qr.png" | "card.png";

export function pngDataUrl(png: Buffer): string {
  return `${PNG_DATA_URL_PREFIX}${png.toString("base64")}`;
}

export function decodePngDataUrl(dataUrl: string): Buffer | null {
  if (!dataUrl.startsWith(PNG_DATA_URL_PREFIX)) return null;
  const png = Buffer.from(dataUrl.slice(PNG_DATA_URL_PREFIX.length), "base64");
  if (png.length === 0 || png.length > MAX_CARD_BYTES) return null;
  if (!png.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) return null;
  return png;
}

export async function uploadMemberArtifact(
  firstName: string,
  lastName: string,
  generatedId: string,
  name: ArtifactName,
  png: Buffer,
): Promise<string> {
  const path = memberArtifactPath(firstName, lastName, generatedId, name);
  const { error } = await getServerSupabase()
    .storage.from(MEMBER_ARTIFACTS_BUCKET)
    .upload(path, png, { contentType: "image/png", upsert: true });
  if (error) throw error;

  return path;
}

export async function createMemberArtifactSignedUrl(path: string): Promise<string> {
  const { data, error } = await getServerSupabase()
    .storage.from(MEMBER_ARTIFACTS_BUCKET)
    .createSignedUrl(path, 60 * 60);
  if (error || !data?.signedUrl) throw error ?? new Error("URL signée indisponible");
  return data.signedUrl;
}

export function renderMemberQrPng(generatedId: string, badgeKey: Buffer): Promise<Buffer> {
  const token = encryptBadgeToken(generatedId, badgeKey);
  return QRCode.toBuffer(token, { type: "png", width: 920, margin: 1 });
}

export async function downloadMemberArtifact(
  storedPath: string | null | undefined,
  generatedId: string,
  name: ArtifactName,
): Promise<Buffer> {
  const path = storedMemberArtifactPath(storedPath, `${generatedId}/${name}`);
  const { data, error } = await getServerSupabase().storage.from(MEMBER_ARTIFACTS_BUCKET).download(path);
  if (error) throw error;
  return Buffer.from(await data.arrayBuffer());
}

export async function removeMemberArtifact(path: string): Promise<void> {
  await getServerSupabase().storage.from(MEMBER_ARTIFACTS_BUCKET).remove([path]);
}
