import { Router } from "express";
import { z } from "zod";
import { readBadgeKey } from "../lib/badgeToken";
import { pngDataUrl, removeMemberArtifact, renderMemberQrPng, uploadMemberArtifact } from "../lib/memberArtifacts";
import { getServerSupabase } from "../lib/supabase";
import { requireAuth } from "../middleware/requireAuth";
import { noStore } from "../middleware/security";

const router = Router();
router.use(requireAuth, noStore);

const PAGE_SIZE = 30;
const PENDING_COLUMNS = [
  "id",
  "generated_id",
  "first_name",
  "last_name",
  "birth_date",
  "gender",
  "user_phone",
  "email",
  "patrol_id",
  "role_id",
  "is_high_patrol",
  "high_patrol_role_id",
  "additional_info",
  "status",
  "created_at",
].join(", ");

const listQuerySchema = z.object({
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

const idSchema = z.string().uuid();

router.get("/", async (req, res) => {
  const parsed = listQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: "Pagination invalide", data: null });

  const offset = parsed.data.offset;
  try {
    const { data, error } = await getServerSupabase()
      .from("pending_registrations_vert")
      .select(PENDING_COLUMNS)
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;

    const rows = data ?? [];
    return res.json({
      error: null,
      data: rows,
      nextOffset: rows.length === PAGE_SIZE ? offset + PAGE_SIZE : null,
    });
  } catch (error) {
    console.error("Pending list error:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ error: "Erreur serveur", data: null });
  }
});

router.post("/:id/reject", async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Demande invalide", data: null });

  try {
    const { data, error } = await getServerSupabase()
      .from("pending_registrations_vert")
      .update({ status: "rejected", reviewed_by_chef_id: req.user_id ?? null, reviewed_at: new Date().toISOString() })
      .eq("id", id.data)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: "Demande introuvable ou déjà traitée", data: null });
    return res.json({ error: null, data: { id: data.id } });
  } catch (error) {
    console.error("Pending reject error:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ error: "Erreur serveur", data: null });
  }
});

type PendingRow = Record<string, unknown> & {
  id: string;
  generated_id: string;
  first_name: string;
  last_name: string;
  birth_date: string;
  email: string | null;
  user_phone: string | null;
};

async function memberConflictExists(row: PendingRow): Promise<boolean> {
  const users = () => getServerSupabase().from("users_kachaf").select("id").limit(1);
  const queries = [
    users().eq("first_name", row.first_name).eq("last_name", row.last_name).eq("birth_date", row.birth_date),
    ...(row.email ? [users().eq("email", row.email)] : []),
    ...(row.user_phone ? [users().eq("user_phone", row.user_phone)] : []),
  ];
  const results = await Promise.all(queries);
  return results.some(({ data, error }) => {
    if (error) throw error;
    return (data ?? []).length > 0;
  });
}

async function restorePending(row: PendingRow, qrPath: string | null) {
  const { error } = await getServerSupabase().from("pending_registrations_vert").insert(row);
  if (error) console.error("Pending restore failed for registration", row.id, error.code ?? "unknown");
  if (qrPath) await removeMemberArtifact(qrPath);
}

router.post("/:id/accept", async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Demande invalide", data: null });

  const badgeKey = readBadgeKey();
  if (!badgeKey) return res.status(503).json({ error: "Chiffrement des badges non configuré", data: null });

  const supabase = getServerSupabase();
  let removed: PendingRow | null = null;
  let qrPath: string | null = null;
  try {
    const { data: candidate, error: readError } = await supabase
      .from("pending_registrations_vert")
      .select("*")
      .eq("id", id.data)
      .eq("status", "pending")
      .maybeSingle();
    if (readError) throw readError;
    if (!candidate) return res.status(404).json({ error: "Demande introuvable ou déjà traitée", data: null });
    if (await memberConflictExists(candidate)) {
      return res.status(409).json({ error: "Ces informations correspondent déjà à un compte existant.", data: null });
    }

    const { data: row, error: claimError } = await supabase
      .from("pending_registrations_vert")
      .delete()
      .eq("id", id.data)
      .eq("status", "pending")
      .select("*")
      .maybeSingle();
    if (claimError) throw claimError;
    if (!row) return res.status(404).json({ error: "Demande introuvable ou déjà traitée", data: null });
    removed = row;

    const qrPng = await renderMemberQrPng(row.generated_id, badgeKey);
    const qrUrl = await uploadMemberArtifact(row.first_name, row.last_name, row.generated_id, "qr.png", qrPng);
    qrPath = qrUrl;

    const { error: insertError } = await supabase.from("users_kachaf").insert({
      generated_id: row.generated_id,
      first_name: row.first_name,
      last_name: row.last_name,
      birth_date: row.birth_date,
      gender: row.gender,
      user_phone: row.user_phone,
      email: row.email,
      password: row.password,
      additional_info: row.additional_info,
      patrol_id: row.patrol_id,
      role_id: row.role_id,
      is_high_patrol: row.is_high_patrol,
      high_patrol_role_id: row.high_patrol_role_id,
      qr_code_url: qrUrl,
      documents_generated_at: new Date().toISOString(),
    });

    if (insertError) {
      console.error(
        "Pending accept transfer error:",
        insertError.code ?? "unknown",
        insertError.message ?? "",
        insertError.details ?? "",
        insertError.hint ?? "",
      );
      await restorePending(row, qrPath);
      return res.status(400).json({ error: "Échec du transfert vers les membres", data: null });
    }

    return res.json({
      error: null,
      data: { id: row.id, generated_id: row.generated_id, qrDataUrl: pngDataUrl(qrPng) },
    });
  } catch (error) {
    console.error("Pending accept error:", error instanceof Error ? error.message : "unknown");
    if (removed) await restorePending(removed, qrPath);
    return res.status(500).json({ error: "Erreur serveur", data: null });
  }
});

export default router;
