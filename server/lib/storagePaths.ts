const arabicToLatin: Record<string, string> = {
  ا: "a", أ: "a", إ: "a", آ: "a", ٱ: "a", ب: "b", ت: "t", ث: "th", ج: "j", ح: "h", خ: "kh",
  د: "d", ذ: "dh", ر: "r", ز: "z", س: "s", ش: "ch", ص: "s", ض: "d", ط: "t", ظ: "z", ع: "a",
  غ: "gh", ف: "f", ق: "q", ك: "k", ل: "l", م: "m", ن: "n", ه: "h", ة: "a", و: "w", ؤ: "w",
  ي: "y", ئ: "y", ى: "a", ء: "", پ: "p", چ: "ch", ژ: "j", گ: "g", ڤ: "v", ڨ: "q",
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
};

export function storageSlug(value: string, maxLength = 96): string {
  const slug = value
    .normalize("NFKC")
    .replace(/[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]/g, (char) => arabicToLatin[char] ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
  return slug || "fichier";
}

export function titledStoragePath(folder: string, title: string, id: string, extension: string): string {
  const suffix = id.replace(/[^a-z\d]/gi, "").slice(-8).toLowerCase();
  return `${folder}/${storageSlug(title)}-${suffix}.${extension}`;
}

export const KACHAFA_MEMBER_FOLDER = "kachafa";

export function memberArtifactPath(
  firstName: string,
  lastName: string,
  generatedId: string,
  artifact: string,
): string {
  const name = storageSlug(`${firstName} ${lastName}`, 72);
  const id = storageSlug(generatedId, 64);
  return `${KACHAFA_MEMBER_FOLDER}/${name}_${id}/${artifact}`;
}

export function storedMemberArtifactPath(value: string | null | undefined, legacyPath: string): string {
  if (!value) return legacyPath;
  if (!/^https?:\/\//i.test(value)) return value;

  for (const marker of ["/object/public/member-artifacts/", "/object/sign/member-artifacts/", "/object/member-artifacts/"]) {
    const index = value.indexOf(marker);
    if (index >= 0) {
      const path = value.slice(index + marker.length).split(/[?#]/, 1)[0];
      try {
        return decodeURIComponent(path);
      } catch {
        return legacyPath;
      }
    }
  }

  return legacyPath;
}
