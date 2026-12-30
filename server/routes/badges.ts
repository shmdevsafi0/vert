import { Router } from "express";
import { z } from "zod";
import { readBadgeKey } from "../lib/badgeToken";
import {
  decodePngDataUrl,
  downloadMemberArtifact,
  MEMBER_CARDS_BUCKET,
  pngDataUrl,
  renderMemberQrPng,
  uploadMemberArtifact,
  uploadPublicMemberCard,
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
      .select("id, generated_id, first_name, last_name, gender, pdf_url")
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

router.post("/:generated_id/card/publish", async (req, res) => {
  const generatedId = generatedIdSchema.safeParse(req.params.generated_id);
  if (!generatedId.success) return res.status(400).json({ error: "Carte invalide", data: null });

  try {
    const supabase = getServerSupabase();
    const { data: member, error: memberError } = await supabase
      .from("users_kachaf")
      .select("id, first_name, last_name, pdf_url")
      .eq("generated_id", generatedId.data)
      .maybeSingle();
    if (memberError) throw memberError;
    if (!member) return res.status(404).json({ error: "Membre introuvable", data: null });
    if (typeof member.pdf_url !== "string" || !member.pdf_url.trim()) {
      return res.status(404).json({ error: "Aucune carte enregistrée", data: null });
    }

    const storedUrl = member.pdf_url.trim();
    let parsedUrl: URL | null = null;
    try {
      parsedUrl = new URL(storedUrl);
    } catch {}

    if (parsedUrl?.pathname.includes(`/object/public/${MEMBER_CARDS_BUCKET}/`)) {
      return res.json({ error: null, data: { cardUrl: storedUrl } });
    }
    if (parsedUrl && !/\/object\/(?:public|sign|authenticated)\/member-artifacts\//.test(parsedUrl.pathname)) {
      return res.status(409).json({ error: "Le chemin de la carte ne peut pas être converti", data: null });
    }

    const png = await downloadMemberArtifact(storedUrl, generatedId.data, "card.png");
    const cardUrl = await uploadPublicMemberCard(member.first_name, member.last_name, generatedId.data, png);
    const { error: updateError } = await supabase
      .from("users_kachaf")
      .update({ pdf_url: cardUrl, documents_generated_at: new Date().toISOString() })
      .eq("id", member.id);
    if (updateError) throw updateError;

    return res.json({ error: null, data: { cardUrl } });
  } catch (error) {
    console.error("Badge card migration error:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ error: "Impossible de convertir la carte", data: null });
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

    const cardUrl = await uploadPublicMemberCard(member.first_name, member.last_name, generatedId.data, png);
    const { error: updateError } = await supabase
      .from("users_kachaf")
      .update({ pdf_url: cardUrl, documents_generated_at: new Date().toISOString() })
      .eq("id", member.id);
    if (updateError) throw updateError;

    return res.json({ error: null, data: { cardUrl } });
  } catch (error) {
    console.error("Badge card error:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ error: "Impossible d'enregistrer la carte", data: null });
  }
});

export default router;
