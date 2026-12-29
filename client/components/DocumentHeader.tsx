import type { CSSProperties } from "react";
import type { DocumentCategory } from "@/lib/documentCategories";

export const SHM_SAFI_LOGO_PATH = "/assets/logos/shm-safi.png";

const BRAND_COLOR = "#15803D";
const BAND_COLOR = "#7C3AED";
const LOGO_SIZE = 116;
const LOGO_COLUMN = 176;

const rule: CSSProperties = { height: 4, background: BRAND_COLOR };

const violetBand: CSSProperties = { height: 4, background: BAND_COLOR };

// Les styles du document (th, td, table) s'appliquent à tous les tableaux :
// on les neutralise ici en ligne pour que l'en-tête reste une simple rangée.
const tableStyle: CSSProperties = {
  width: "100%",
  tableLayout: "fixed",
  borderCollapse: "collapse",
  margin: "14px 0",
  direction: "ltr",
};

const cell: CSSProperties = {
  border: "none",
  padding: 0,
  background: "transparent",
  verticalAlign: "middle",
};

const logoImage: CSSProperties = {
  display: "inline-block",
  maxWidth: "100%",
  maxHeight: LOGO_SIZE,
  objectFit: "contain",
  verticalAlign: "middle",
};

const letterPlaceholder: CSSProperties = {
  width: LOGO_SIZE,
  height: LOGO_SIZE,
  borderRadius: "50%",
  background: "#e5e7eb",
  color: "#374151",
  display: "inline-block",
  lineHeight: `${LOGO_SIZE}px`,
  textAlign: "center",
  fontSize: 38,
  fontWeight: 800,
};

interface DocumentHeaderProps {
  category: DocumentCategory | null;
  categoryLogoSrc: string | null;
  shmLogoSrc?: string | null;
  baseUrl?: string;
}

// Accepte un chemin (/assets/...) ou une data-URI (data:image/...).
const withBase = (src: string, baseUrl: string) =>
  src.startsWith("data:") || /^https?:/.test(src) ? src : `${baseUrl}${src}`;

export function DocumentHeader({ category, categoryLogoSrc, shmLogoSrc, baseUrl = "" }: DocumentHeaderProps) {
  return (
    <>
      <div style={rule} />
      <table style={tableStyle}>
        <tbody>
          <tr>
            <td style={{ ...cell, width: LOGO_COLUMN, textAlign: "left" }}>
              {category &&
                (categoryLogoSrc ? (
                  <img src={withBase(categoryLogoSrc, baseUrl)} alt={category.nom_fr} style={logoImage} />
                ) : (
                  <span style={letterPlaceholder}>{category.nom_fr.charAt(0).toUpperCase()}</span>
                ))}
            </td>
            <td style={{ ...cell, textAlign: "center", direction: "rtl", lineHeight: 1.6 }}>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                <p style={{ margin: 0, fontWeight: 900, fontSize: 24, color: "#1f2937" }}>بسم الله الرحمن الرحيم</p>
                <p style={{ margin: 0, fontWeight: 900, fontSize: 21, color: BRAND_COLOR }}>الكشفية الحسنية المغربية</p>
              </div>
            </td>
            <td style={{ ...cell, width: LOGO_COLUMN, textAlign: "right" }}>
              <img src={withBase(shmLogoSrc || SHM_SAFI_LOGO_PATH, baseUrl)} alt="SHM Safi" style={logoImage} />
            </td>
          </tr>
        </tbody>
      </table>
      <div style={violetBand} />
    </>
  );
}
