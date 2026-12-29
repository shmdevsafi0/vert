import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireAuth } from "../middleware/requireAuth";
import { noStore } from "../middleware/security";
import { getServerSupabase } from "../lib/supabase";
import { MAX_PDF_BASE64_LENGTH, decodePdf } from "../lib/pdf";
import { titledStoragePath } from "../lib/storagePaths";

/**
 * Documents générés, un tableau par type : fiche_technique, proposition_marhala
 * et modele_hor. Toutes les requêtes sont limitées à la catégorie Mutaqaddim
 * (categorie_age_code = 2), valeur fixée par le serveur et jamais par le client.
 * Le corps est validé par zod, le PDF est vérifié (en-tête %PDF-, marqueur de
 * fin, taille bornée) et l'identifiant peut être fourni par le client pour
 * rendre le rejeu idempotent après une coupure réseau.
 */
const router = Router();
router.use(requireAuth, noStore);

type TemplateType = "technical" | "proposals" | "custom";
type DbRow = Record<string, unknown>;

const TEMPLATE_IDS = ["technical", "proposals", "custom"] as const;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MUTAQADDIM_CATEGORY_AGE_CODE = 2;
const MUTAQADDIM_FOLDER = "mutaqaddim";
const SIGNED_URL_TTL = 3600; // 1h — le bucket est privé, jamais d'URL publique permanente.

// Clés `values` du client -> colonnes de la table, et colonne des lignes (rows).
const TEMPLATE_TABLES: Record<
  TemplateType,
  { table: string; bucket: string; rowsColumn: string; fields: Record<string, string> }
> = {
  technical: {
    table: "fiche_technique",
    bucket: "fiche-technique",
    rowsColumn: "program_rows",
    fields: {
      authorName: "author_name",
      activity: "activity",
      goal: "goal",
      slogan: "slogan",
      date: "date_activite",
      place: "place",
      organizingCategory: "organizing_category",
      mediaContact: "media_contact",
      targetAudience: "target_audience",
      needs: "needs",
    },
  },
  proposals: {
    table: "proposition_marhala",
    bucket: "proposition-marhala",
    rowsColumn: "program_rows",
    fields: { authorName: "author_name", intro: "intro" },
  },
  custom: {
    table: "modele_hor",
    bucket: "modele-hor",
    rowsColumn: "table_rows",
    fields: {
      documentName: "document_name",
      documentTitle: "document_title",
      customText: "custom_text",
      columnOne: "column_one",
      columnTwo: "column_two",
    },
  },
};

const selectColumns = (template: TemplateType) => {
  const { fields, rowsColumn } = TEMPLATE_TABLES[template];
  const columns = ["id", ...Object.values(fields), rowsColumn, "pdf_url", "created_at"];
  if (template === "custom") columns.push("blocks");
  return columns.join(", ");
};

const blockSchema = z.discriminatedUnion("kind", [
  z
    .object({
      id: z.string().min(1).max(64),
      kind: z.literal("heading"),
      level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      text: z.string().max(2000),
    })
    .strict(),
  z
    .object({
      id: z.string().min(1).max(64),
      kind: z.literal("paragraph"),
      text: z.string().max(10000),
    })
    .strict(),
  z
    .object({
      id: z.string().min(1).max(64),
      kind: z.literal("table"),
      columns: z.array(z.string().max(500)).min(1).max(12),
      rows: z.array(z.array(z.string().max(2000)).max(12)).max(200),
    })
    .strict(),
]);

type DocumentBlock = z.infer<typeof blockSchema>;
const customPagesSchema = z.array(z.array(blockSchema).max(100)).min(1).max(50);

/** Anciens documents libres (colonnes fixes) convertis en une page de blocs. */
function legacyCustomPages(values: Record<string, string>, rows: string[][]): DocumentBlock[][] {
  const blocks: DocumentBlock[] = [];
  const title = values.documentTitle?.trim();
  if (title) blocks.push({ id: randomUUID(), kind: "heading", level: 1, text: title });
  const text = values.customText?.trim();
  if (text) blocks.push({ id: randomUUID(), kind: "paragraph", text });
  const filledRows = rows.filter((row) => row.some((cell) => cell.trim()));
  if (filledRows.length > 0) {
    blocks.push({
      id: randomUUID(),
      kind: "table",
      columns: [values.columnOne?.trim() || "—", values.columnTwo?.trim() || "—"],
      rows: filledRows,
    });
  }
  return [blocks];
}

const storagePath = (template: TemplateType, values: Record<string, string>, id: string) =>
  titledStoragePath(MUTAQADDIM_FOLDER, documentName(template, values), id, "pdf");

/** Génère une URL signée à la demande ; le chemin seul est stocké dans pdf_url. */
async function signedUrlFor(template: TemplateType, path: unknown): Promise<string | null> {
  if (typeof path !== "string" || !path) return null;
  const { data, error } = await getServerSupabase()
    .storage.from(TEMPLATE_TABLES[template].bucket)
    .createSignedUrl(path, SIGNED_URL_TTL);
  if (error) {
    console.error("Document signed URL error:", (error as { message?: string }).message ?? "unknown");
    return null;
  }
  return data.signedUrl;
}

function documentName(template: TemplateType, values: Record<string, string>): string {
  const value = (key: string) => values[key]?.trim() || "—";
  if (template === "technical") return `بطاقة تقنية — ${value("activity")}`;
  if (template === "proposals") return `اقتراحات المرحلة — ${value("authorName")}`;
  return value("documentName");
}

function toColumns(template: TemplateType, values: Record<string, string>, rows: string[][]): DbRow {
  const { fields, rowsColumn } = TEMPLATE_TABLES[template];
  const columns: DbRow = { [rowsColumn]: rows };
  for (const [key, column] of Object.entries(fields)) {
    columns[column] = values[key]?.trim() || null;
  }
  return columns;
}

async function toSavedDocument(template: TemplateType, row: DbRow) {
  const { fields, rowsColumn } = TEMPLATE_TABLES[template];
  const values: Record<string, string> = {};
  for (const [key, column] of Object.entries(fields)) {
    values[key] = (row[column] as string | null) ?? "";
  }
  const rows = (row[rowsColumn] as string[][] | null) ?? [];
  const content =
    template === "custom"
      ? {
          values,
          rows,
          blocks: Array.isArray(row.blocks) ? (row.blocks as DocumentBlock[][]) : legacyCustomPages(values, rows),
        }
      : { values, rows };
  return {
    id: row.id,
    template_type: template,
    name: documentName(template, values),
    content,
    url: await signedUrlFor(template, row.pdf_url),
    created_at: row.created_at,
  };
}

async function findDocument(id: string): Promise<{ template: TemplateType; row: DbRow } | null> {
  const supabase = getServerSupabase();
  for (const template of TEMPLATE_IDS) {
    const { data, error } = await supabase
      .from(TEMPLATE_TABLES[template].table)
      .select(selectColumns(template))
      .eq("id", id)
      .eq("categorie_age_code", MUTAQADDIM_CATEGORY_AGE_CODE)
      .maybeSingle();
    if (error) throw error;
    if (data) return { template, row: data as unknown as DbRow };
  }
  return null;
}

const contentSchema = z
  .object({
    values: z.record(z.string().max(2000)).refine((values) => Object.keys(values).length <= 100, {
      message: "too many values",
    }),
    rows: z
      .array(z.array(z.string().max(2000)).max(20))
      .max(200),
    blocks: customPagesSchema.optional(),
  })
  .strict();

const createDocumentSchema = z
  .object({
    template_type: z.enum(TEMPLATE_IDS),
    name: z.string().trim().min(1).max(200),
    content: contentSchema,
    pdf: z.string().min(1).max(MAX_PDF_BASE64_LENGTH),
    client_op_id: z.string().uuid().optional(),
  })
  .strict();

const listQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(200).optional(),
    offset: z.coerce.number().int().min(0).max(100_000).optional(),
  })
  .strict();

router.get("/", async (req, res) => {
  const parsed = listQuerySchema.safeParse(req.query ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: "معاملات ترقيم غير صالحة." });
  }
  const limit = parsed.data.limit ?? 200;
  const offset = parsed.data.offset ?? 0;

  try {
    const supabase = getServerSupabase();
    const pages = await Promise.all(
      TEMPLATE_IDS.map(async (template) => {
        const { data, error, count } = await supabase
          .from(TEMPLATE_TABLES[template].table)
          .select(selectColumns(template), { count: "exact" })
          .eq("categorie_age_code", MUTAQADDIM_CATEGORY_AGE_CODE)
          .order("created_at", { ascending: false })
          .range(0, offset + limit - 1);
        if (error) throw error;
        return { template, rows: (data ?? []) as unknown as DbRow[], count: count ?? 0 };
      }),
    );

    const total = pages.reduce((sum, page) => sum + page.count, 0);
    const latest = pages
      .flatMap((page) => page.rows.map((row) => ({ template: page.template, row })))
      .sort((a, b) => Date.parse(String(b.row.created_at)) - Date.parse(String(a.row.created_at)))
      .slice(offset, offset + limit);
    const documents = await Promise.all(latest.map(({ template, row }) => toSavedDocument(template, row)));

    return res.json({ documents, page: { limit, offset, total } });
  } catch (error) {
    console.error("Documents list error:", (error as { code?: string }).code ?? "unknown");
    return res.status(500).json({ error: "تعذّر تحميل المستندات." });
  }
});

router.post("/", async (req, res) => {
  const parsed = createDocumentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "بيانات المستند غير صالحة." });
  }
  const { template_type: template, content } = parsed.data;
  if (template !== "custom" && !content.values.authorName?.trim()) {
    return res.status(400).json({ error: "بيانات المستند غير صالحة." });
  }
  if (template === "custom" && !content.blocks) {
    return res.status(400).json({ error: "بيانات المستند غير صالحة." });
  }

  const pdf = decodePdf(parsed.data.pdf);
  if (!pdf) {
    return res.status(400).json({ error: "بيانات المستند غير صالحة." });
  }

  // Clé d'idempotence : soit fournie par le client (rejeu hors ligne), soit
  // générée ici. Le format UUID est imposé, ce qui interdit toute injection
  // dans le chemin de stockage.
  const headerKey = req.header("idempotency-key");
  const candidateId = parsed.data.client_op_id ?? (headerKey && UUID_PATTERN.test(headerKey) ? headerKey : randomUUID());
  const id = candidateId.toLowerCase();

  const supabase = getServerSupabase();
  const { table, bucket: bucketName } = TEMPLATE_TABLES[template];
  const path = storagePath(template, content.values, id);
  const bucket = supabase.storage.from(bucketName);

  try {
    // Rejeu : si ce document existe déjà, on le renvoie tel quel au lieu d'en créer un second.
    const existing = await findDocument(id);
    if (existing) {
      return res.status(200).json({ document: await toSavedDocument(existing.template, existing.row) });
    }

    const { error: uploadError } = await bucket.upload(path, pdf, {
      contentType: "application/pdf",
      upsert: false,
    });
    if (uploadError) {
      console.error("Document upload error:", (uploadError as { message?: string }).message ?? "unknown");
      return res.status(500).json({ error: "تعذّر حفظ ملف PDF." });
    }

    const { data, error } = await supabase
      .from(table)
      .insert({
        id,
        categorie_age_code: MUTAQADDIM_CATEGORY_AGE_CODE,
        pdf_url: path,
        ...toColumns(template, content.values, content.rows),
        ...(template === "custom" ? { blocks: content.blocks } : {}),
      })
      .select(selectColumns(template))
      .single();

    if (error) {
      // Course entre deux rejeux concurrents : la contrainte primaire a gagné,
      // on renvoie le document déjà enregistré.
      if ((error as { code?: string }).code === "23505") {
        const raced = await findDocument(id);
        if (raced) return res.status(200).json({ document: await toSavedDocument(raced.template, raced.row) });
      }
      console.error("Document insert error:", (error as { code?: string }).code ?? "unknown");
      await bucket.remove([path]);
      return res.status(500).json({ error: "تعذّر حفظ المستند." });
    }

    return res.status(201).json({ document: await toSavedDocument(template, data as unknown as DbRow) });
  } catch (error) {
    console.error("Document create error:", (error as { code?: string }).code ?? "unknown");
    return res.status(500).json({ error: "تعذّر حفظ المستند." });
  }
});

router.delete("/:id", async (req, res) => {
  const id = req.params.id;
  if (!UUID_PATTERN.test(id)) {
    return res.status(400).json({ error: "معرّف المستند غير صالح." });
  }

  const supabase = getServerSupabase();
  try {
    for (const template of TEMPLATE_IDS) {
      const { data, error } = await supabase
        .from(TEMPLATE_TABLES[template].table)
        .delete()
        .eq("id", id)
        .eq("categorie_age_code", MUTAQADDIM_CATEGORY_AGE_CODE)
        .select("pdf_url");
      if (error) throw error;

      const deleted = data?.[0] as DbRow | undefined;
      if (!deleted) continue;

      if (typeof deleted.pdf_url === "string" && deleted.pdf_url) {
        const { error: removeError } = await supabase.storage
          .from(TEMPLATE_TABLES[template].bucket)
          .remove([deleted.pdf_url]);
        if (removeError) console.error("Document file delete error:", (removeError as { message?: string }).message ?? "unknown");
      }
      return res.status(204).end();
    }
    return res.status(404).json({ error: "المستند غير موجود." });
  } catch (error) {
    console.error("Document delete error:", (error as { code?: string }).code ?? "unknown");
    return res.status(500).json({ error: "تعذّر حذف المستند." });
  }
});

export default router;
