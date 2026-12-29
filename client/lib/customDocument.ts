export type CustomHeadingLevel = 1 | 2 | 3;

export type CustomBlock =
  | { id: string; kind: "heading"; level: CustomHeadingLevel; text: string }
  | { id: string; kind: "paragraph"; text: string }
  | { id: string; kind: "table"; columns: string[]; rows: string[][] };

export type CustomTableBlock = Extract<CustomBlock, { kind: "table" }>;

export type CustomPage = CustomBlock[];

export type NewCustomBlock = { kind: "heading"; level: CustomHeadingLevel } | { kind: "paragraph" } | { kind: "table" };

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export function createCustomBlock(spec: NewCustomBlock): CustomBlock {
  const id = newId();
  if (spec.kind === "heading") return { id, kind: "heading", level: spec.level, text: "" };
  if (spec.kind === "paragraph") return { id, kind: "paragraph", text: "" };
  return { id, kind: "table", columns: ["", ""], rows: [["", ""]] };
}

const isBlank = (value: string) => value.trim() === "";

function isBlankBlock(block: CustomBlock): boolean {
  if (block.kind === "table") return block.columns.every(isBlank) && block.rows.every((row) => row.every(isBlank));
  return isBlank(block.text);
}

export function cleanCustomPages(pages: CustomPage[]): CustomPage[] {
  return pages
    .map((page) =>
      page
        .filter((block) => !isBlankBlock(block))
        .map((block): CustomBlock =>
          block.kind === "table" ? { ...block, rows: block.rows.filter((row) => row.some((cell) => !isBlank(cell))) } : block,
        ),
    )
    .filter((page) => page.length > 0);
}
