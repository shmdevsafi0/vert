import { randomInt, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import nodemailer, { type Transporter } from "nodemailer";
import { z } from "zod";
import { getServerSupabase } from "../lib/supabase";
import {
  InvalidEmailError,
  normalizeEmail,
  reserveEmailSend,
  sanitizeDisplayName,
  smtpTransportOptions,
} from "../lib/emailGuard";

/**
 * Envoi et vérification du PIN de confirmation d'e-mail des chefs.
 *
 * Même table `pins` et mêmes variables SMTP_* que l'application membres.
 *
 * Défenses SMTP (voir aussi server/lib/emailGuard.ts) :
 *  - cette route ne peut envoyer QUE le gabarit PIN à une adresse qui
 *    correspond à un compte chef non encore vérifié ;
 *  - quota par destinataire (10/h, 5/j), délai minimum de 60 s, quota par IP
 *    posé par le middleware ;
 *  - sujet et corps sont des constantes : aucun en-tête ni HTML utilisateur ;
 *  - la réponse est identique que le compte existe ou non ;
 *  - le transport a des délais courts et n'accepte aucune pièce jointe.
 */

const PIN_TTL_MS = 5 * 60 * 1000;
const PIN_PATTERN = /^\d{6}$/;

const router = Router();

let cachedTransporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) return null;
  if (!cachedTransporter) cachedTransporter = nodemailer.createTransport(smtpTransportOptions());
  return cachedTransporter;
}

function generatePin(): string {
  return String(randomInt(100000, 1000000));
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/** Gabarit fixe : les seules variables sont un prénom assaini et un PIN numérique. */
function buildPinEmail(firstName: string, pin: string): string {
  const safeName = escapeHtml(firstName || "Chef");
  const safePin = /^\d{6}$/.test(pin) ? pin : "000000";
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8"><style>
body{font-family:Arial,sans-serif;background:#f4f4f7;padding:20px}.card{max-width:600px;margin:auto;background:#fff;border-radius:8px;padding:24px;box-shadow:0 2px 8px rgba(0,0,0,.08)}h1{color:#2c3e50;font-size:20px}p{color:#444;line-height:1.5}.pin{display:inline-block;margin:16px 0;padding:12px 24px;font-size:28px;letter-spacing:6px;font-weight:bold;color:#fff;background:#2c3e50;border-radius:6px}.footer{margin-top:20px;font-size:12px;color:#999;text-align:center}
</style></head><body><div class="card"><h1>Confirmation de votre compte SHM Qiadati</h1><p>Bonjour ${safeName},</p><p>Veuillez confirmer votre adresse e-mail. Voici votre code de confirmation :</p><div class="pin">${safePin}</div><p>Ce code expire dans 5 minutes et ne peut être utilisé qu'une seule fois.</p><p>Si cet e-mail n'apparaît pas dans votre boîte de réception, vérifiez votre dossier spam ou courrier indésirable.</p></div><div class="footer">Envoyé automatiquement depuis Qiadati -- Scoutisme Hassanien Marocain Safi</div></body></html>`;
}

const sendPinSchema = z
  .object({
    email: z.string(),
    firstName: z.string().optional(),
  })
  .strict();

/**
 * POST /api/auth/send-verification-pin
 * Body: { email, firstName? }
 */
router.post("/send-verification-pin", async (req, res) => {
  const parsed = sendPinSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "البريد الإلكتروني غير صالح" });
  }

  let email: string;
  try {
    email = normalizeEmail(parsed.data.email);
  } catch (error) {
    return res.status(400).json({ error: "البريد الإلكتروني غير صالح" });
  }

  const transporter = getTransporter();
  if (!transporter) {
    console.error("send-verification-pin: SMTP_* env vars are not configured.");
    return res.status(503).json({ error: "إرسال البريد الإلكتروني غير مُهيّأ على الخادم" });
  }

  // Le quota est consommé AVANT toute lecture en base : une adresse inconnue
  // et une adresse réelle sont donc soumises au même plafond, ce qui évite
  // d'utiliser les 429 comme oracle d'existence de compte.
  const quota = await reserveEmailSend(email);
  if (!quota.allowed) {
    res.setHeader("Retry-After", String(quota.retryAfterSeconds ?? 60));
    return res.status(429).json({ error: "تم تجاوز عدد الرسائل المسموح به لهذا البريد. أعد المحاولة لاحقاً." });
  }

  try {
    const supabase = getServerSupabase();

    // N'envoyer un PIN qu'à un compte chef existant dont l'e-mail n'est pas
    // encore confirmé. La réponse reste identique pour ne pas révéler
    // l'existence d'un compte.
    const { data: chef, error: chefError } = await supabase
      .from("user_chefs")
      .select("id, email_verified_at")
      .ilike("email", email)
      .maybeSingle();

    if (chefError) {
      console.error("send-verification-pin: chef lookup failed:", chefError.code ?? "unknown");
      return res.status(500).json({ error: "تعذّر إنشاء رمز التأكيد" });
    }
    if (!chef || chef.email_verified_at) {
      return res.status(202).json({ success: true });
    }

    const pin = generatePin();
    const { error: insertError } = await supabase.from("pins").insert({ email, pin, used: false });
    if (insertError) {
      console.error("send-verification-pin: PIN insert failed:", insertError.code ?? "unknown");
      return res.status(500).json({ error: "تعذّر إنشاء رمز التأكيد" });
    }

    const firstName = sanitizeDisplayName(parsed.data.firstName, 80);
    try {
      await transporter.sendMail({
        from: { name: "SHM Qiadati", address: process.env.SMTP_USER as string },
        to: email,
        subject: "Votre code de confirmation SHM Qiadati",
        text: `Bonjour ${firstName || "Chef"},\n\nVotre code de confirmation est : ${pin}\n\nIl expire dans 5 minutes et ne peut être utilisé qu'une seule fois.\n\nSHM Qiadati`,
        html: buildPinEmail(firstName, pin),
        headers: { "Auto-Submitted": "auto-generated" },
      });
    } catch (sendError) {
      // Ne jamais transformer une erreur SMTP en oracle d'existence de compte.
      console.error("send-verification-pin: SMTP delivery failed:", sendError instanceof Error ? sendError.name : "unknown");
      return res.status(202).json({ success: true });
    }

    return res.status(202).json({ success: true });
  } catch (error) {
    console.error("send-verification-pin error:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ error: "تعذّر إرسال رمز التأكيد" });
  }
});

const verifyPinSchema = z
  .object({
    email: z.string(),
    pin: z.union([z.string(), z.number()]),
  })
  .strict();

const VERIFY_FAILED = "الرمز غير صحيح أو منتهي الصلاحية";

/**
 * POST /api/auth/verify-email-pin
 * Body: { email, pin }
 */
router.post("/verify-email-pin", async (req, res) => {
  const parsed = verifyPinSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "البريد الإلكتروني والرمز مطلوبان" });
  }

  let email: string;
  try {
    email = normalizeEmail(parsed.data.email);
  } catch (error) {
    return res.status(400).json({ error: "البريد الإلكتروني غير صالح" });
  }

  const pin = String(parsed.data.pin).trim();
  if (!PIN_PATTERN.test(pin)) {
    return res.status(400).json({ error: VERIFY_FAILED });
  }

  try {
    const supabase = getServerSupabase();

    const { data: entry, error: selectError } = await supabase
      .from("pins")
      .select("id, pin, generated_at, used")
      .eq("email", email)
      .order("generated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (selectError) {
      console.error("verify-email-pin: PIN lookup failed:", selectError.code ?? "unknown");
      return res.status(500).json({ error: "تعذّر التحقق من الرمز" });
    }
    // Toutes les causes d'échec renvoient exactement le même message : pas
    // d'oracle permettant de savoir si un compte ou un PIN existe.
    if (!entry || entry.used) return res.status(400).json({ error: VERIFY_FAILED });
    if (new Date(entry.generated_at).getTime() + PIN_TTL_MS <= Date.now()) {
      return res.status(400).json({ error: VERIFY_FAILED });
    }

    const presentedPin = Buffer.from(String(entry.pin), "utf8");
    const submittedPin = Buffer.from(pin, "utf8");
    const pinMatches =
      presentedPin.length === submittedPin.length && timingSafeEqual(presentedPin, submittedPin);
    if (!pinMatches) return res.status(400).json({ error: VERIFY_FAILED });

    const { data: consumed, error: updateError } = await supabase
      .from("pins")
      .update({ used: true })
      .eq("id", entry.id)
      .eq("used", false)
      .select("id")
      .maybeSingle();

    if (updateError || !consumed) {
      return res.status(400).json({ error: VERIFY_FAILED });
    }

    const { error: chefUpdateError } = await supabase
      .from("user_chefs")
      .update({ email_verified_at: new Date().toISOString() })
      .ilike("email", email);

    if (chefUpdateError) {
      console.error("verify-email-pin: chef update failed:", chefUpdateError.code ?? "unknown");
      return res.status(500).json({ error: "الرمز صحيح لكن تعذّر التأكيد، تواصل مع أحد المسؤولين" });
    }

    return res.json({ success: true });
  } catch (error) {
    console.error("verify-email-pin error:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ error: "تعذّر التحقق من الرمز" });
  }
});

export default router;
