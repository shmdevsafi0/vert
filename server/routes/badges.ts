import { Router } from "express";
import { z } from "zod";
import { readBadgeKey } from "../lib/badgeToken";
import {
  createMemberArtifactSignedUrl,
  decodePngDataUrl,
  downloadMemberArtifact,
  pngDataUrl,
  renderMemberQrPng,
  uploadMemberArtifact,
} from "../lib/memberArtifacts";
import { getServerSupabase } from "../lib/supabase";
import { requireAuth } from "../middleware/requireAuth";
import { noStore } from "../middleware/security";

const router = Router();
router.use(requireAuth, noStore);

const generatedIdSchema = z.string().trim().min(1).max(64);
const cardSchema = z.object({ dataUrl: z.string().min(1).max(5 * 1024 * 1024) });
const qrBatchSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(20) });

router.get("/members", async (_req, res) => {
  try {
    const { data, error } = await getServerSupabase()
      .from("users_kachaf")
      .select("id, generated_id, first_name, last_name, gender")
      .order("first_name", { ascending: true });
    if (error) throw error;
    return res.json({ error: null, data: data ?? [] });
  } catch (error) {
    console.error("Badge members error:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ error: "Impossible de charger les membres", data: null });
  }
});

router.post("/qr", async (req, res) => {
  const body = qrBatchSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "Sélection invalide", data: null });

  const badgeKey = readBadgeKey();
  if (!badgeKey) return res.status(503).json({ error: "Chiffrement des badges non configuré", data: null });

  try {
    const supabase = getServerSupabase();
    const { data: members, error: membersError } = await supabase
      .from("users_kachaf")
      .select("id, generated_id, first_name, last_name, qr_code_url")
      .in("id", body.data.ids);
    if (membersError) throw membersError;

    const results: { id: string; qrDataUrl: string }[] = [];
    for (const member of members ?? []) {
      let qrPng: Buffer;
      if (member.qr_code_url) {
        qrPng = await downloadMemberArtifact(member.qr_code_url, member.generated_id, "qr.png");
      } else {
        qrPng = await renderMemberQrPng(member.generated_id, badgeKey);
        const qrUrl = await uploadMemberArtifact(member.first_name, member.last_name, member.generated_id, "qr.png", qrPng);
        const { error: updateError } = await supabase.from("users_kachaf").update({ qr_code_url: qrUrl }).eq("id", member.id);
        if (updateError) throw updateError;
      }
      results.push({ id: member.id, qrDataUrl: pngDataUrl(qrPng) });
    }
    return res.json({ error: null, data: results });
  } catch (error) {
    console.error("Badge QR batch error:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ error: "Impossible de préparer les QR", data: null });
  }
});

router.post("/:generated_id/card", async (req, res) => {
  const generatedId = generatedIdSchema.safeParse(req.params.generated_id);
  const body = cardSchema.safeParse(req.body);
  if (!generatedId.success || !body.success) return res.status(400).json({ error: "Carte invalide", data: null });

  const png = decodePngDataUrl(body.data.dataUrl);
  if (!png) return res.status(400).json({ error: "Carte invalide", data: null });

  try {
    const supabase = getServerSupabase();
    const { data: member, error: memberError } = await supabase
      .from("users_kachaf")
      .select("id, first_name, last_name")
      .eq("generated_id", generatedId.data)
      .maybeSingle();
    if (memberError) throw memberError;
    if (!member) return res.status(404).json({ error: "Membre introuvable", data: null });

    const cardPath = await uploadMemberArtifact(member.first_name, member.last_name, generatedId.data, "card.png", png);
    const { error: updateError } = await supabase
      .from("users_kachaf")
      .update({ pdf_url: cardPath, documents_generated_at: new Date().toISOString() })
      .eq("id", member.id);
    if (updateError) throw updateError;

    const cardUrl = await createMemberArtifactSignedUrl(cardPath);
    return res.json({ error: null, data: { cardUrl } });
  } catch (error) {
    console.error("Badge card error:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ error: "Impossible d'enregistrer la carte", data: null });
  }
});

export default router;
