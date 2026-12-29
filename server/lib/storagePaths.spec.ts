import { describe, expect, it } from "vitest";
import { memberArtifactPath, storageSlug, storedMemberArtifactPath, titledStoragePath } from "./storagePaths";

describe("storageSlug", () => {
  it("translittère les noms arabes en chemins ASCII", () => {
    expect(storageSlug("محمد بن عبد الله")).toBe("mhmd-bn-abd-allh");
    expect(storageSlug("Élodie O'Connor")).toBe("elodie-o-connor");
  });

  it("limite la longueur et fournit un nom de secours", () => {
    expect(storageSlug("a".repeat(110))).toHaveLength(96);
    expect(storageSlug("العربية")).toBe("alarbya");
  });
});

describe("storage paths", () => {
  it("inclut le titre et un suffixe stable d'identifiant dans les PDF", () => {
    expect(titledStoragePath("achbal_baraim", "تقرير; ترفيهي", "12345678-1234-1234-1234-123456789abc", "pdf"))
      .toBe("achbal_baraim/tqryr-trfyhy-56789abc.pdf");
  });

  it("range les artefacts par nom translittéré et identifiant membre", () => {
    expect(memberArtifactPath("محمد", "الأمين", "AB-123", "qr.png"))
      .toBe("kachafa/mhmd-alamyn_ab-123/qr.png");
  });

  it("lit les chemins relatifs et les anciennes URL publiques ou signées", () => {
    const path = "achbal_baraim/mhmd-alamyn_ab-123/qr.png";
    expect(storedMemberArtifactPath(path, "AB-123/qr.png")).toBe(path);
    expect(storedMemberArtifactPath(`https://storage.example/object/public/member-artifacts/${path}`, "legacy"))
      .toBe(path);
    expect(storedMemberArtifactPath(`https://storage.example/object/sign/member-artifacts/${path}?token=secret`, "legacy"))
      .toBe(path);
    expect(storedMemberArtifactPath("https://invalid.example/file.png", "AB-123/qr.png")).toBe("AB-123/qr.png");
  });
});
