import crypto, { randomBytes, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { getServerSupabase } from "../lib/supabase";
import { issueDeviceToken } from "../lib/deviceTrust";
import { matchesFieldAccessKey } from "../lib/fieldAccessKey";
import { normalizeEmail, sanitizeDisplayName } from "../lib/emailGuard";
import { signSessionToken } from "../lib/sessionTokens";

const registerRouter = Router();

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Comparaison en temps constant de deux empreintes hexadécimales. */
function hashesMatch(presented: string, stored: string): boolean {
  const a = Buffer.from(presented, "utf8");
  const b = Buffer.from(stored, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Comparaison bcrypt « factice » : quand le CIN est inconnu, on fait quand
 * même un bcrypt pour que le temps de réponse ne révèle pas l'existence du
 * compte (attaque par énumération temporelle).
 */
let dummyHash: string | null = null;
async function compareAgainstDummy(password: string): Promise<void> {
  if (!dummyHash) {
    dummyHash = await bcrypt.hash(`qada-dummy-${randomBytes(12).toString("hex")}`, 12);
  }
  await bcrypt.compare(password, dummyHash);
}

const registerSchema = z
  .object({
    cin: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    dateOfBirth: z.string().nullish(),
    phone: z.string(),
    password: z.string(),
    email: z.string(),
    referenceCode: z.string(),
    fieldAccessKey: z.string(),
  })
  .strict();

registerRouter.post("/", async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "جميع الحقول مطلوبة، بما في ذلك رمز التحقق ومفتاح الوصول الميداني", data: null });
  }
  const payload = parsed.data;
  const cin = payload.cin.trim();
  const firstName = sanitizeDisplayName(payload.firstName, 100);
  const lastName = sanitizeDisplayName(payload.lastName, 100);
  const dateOfBirth = typeof payload.dateOfBirth === "string" && payload.dateOfBirth.trim()
    ? payload.dateOfBirth.trim()
    : null;
  const phone = payload.phone.trim();
  const password = payload.password;
  let email = "";
  try {
    email = normalizeEmail(payload.email);
  } catch {
    return res.status(400).json({ error: "البريد الإلكتروني غير صالح", data: null });
  }
  const referenceCode = payload.referenceCode.trim();
  const fieldAccessKey = payload.fieldAccessKey.trim();

  if (!cin || !firstName || !lastName || !phone || !password || !email || !referenceCode || !fieldAccessKey) {
    return res.status(400).json({ error: "جميع الحقول مطلوبة، بما في ذلك رمز التحقق ومفتاح الوصول الميداني", data: null });
  }

  // Bornes alignées sur les colonnes texte de `user_chefs`.
  if (cin.length > 32 || phone.length > 32 || password.length > 200) {
    return res.status(400).json({ error: "بيانات غير صالحة", data: null });
  }

  if (dateOfBirth && (!DATE_PATTERN.test(dateOfBirth) || Number.isNaN(Date.parse(dateOfBirth)))) {
    return res.status(400).json({ error: "تاريخ الميلاد غير صالح", data: null });
  }

  if (password.length < 8) {
    return res.status(400).json({ error: "يجب أن تحتوي كلمة المرور على 8 أحرف على الأقل", data: null });
  }

  const signupCodeHash = process.env.SIGNUP_CODE_HASH ?? "";
  if (!signupCodeHash) {
    return res.status(503).json({ error: "التسجيل غير مُهيّأ على الخادم", data: null });
  }

  if (!process.env.FIELD_ACCESS_KEY) {
    return res.status(503).json({ error: "الوصول الميداني غير مُهيّأ.", data: null });
  }

  if (!/^\d+$/.test(referenceCode) || referenceCode.length > 12) {
    return res.status(400).json({ error: "يجب أن يحتوي رمز التحقق على أرقام فقط", data: null });
  }

  if (!matchesFieldAccessKey(fieldAccessKey)) {
    return res.status(403).json({ error: "كلمة مرور الوصول الميداني غير صحيحة", data: null });
  }

  try {
    const codeMatches = await bcrypt.compare(referenceCode, signupCodeHash);
    if (!codeMatches) {
      return res.status(403).json({ error: "رمز التحقق غير صحيح", data: null });
    }

    const supabase = getServerSupabase();

    const { data: existing } = await supabase
      .from("user_chefs")
      .select("cin")
      .eq("cin", cin)
      .maybeSingle();

    if (existing) {
      return res.status(409).json({ error: "رقم البطاقة الوطنية هذا مسجّل مسبقاً", data: null });
    }

    const { data: existingEmail } = await supabase
      .from("user_chefs")
      .select("cin")
      .ilike("email", email)
      .maybeSingle();

    if (existingEmail) {
      return res.status(409).json({ error: "هذا البريد الإلكتروني مستخدم بالفعل", data: null });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const { data: newChef, error } = await supabase
      .from("user_chefs")
      .insert({
        cin,
        first_name: firstName,
        last_name: lastName,
        date_of_birth: dateOfBirth,
        phone,
        password_hash: passwordHash,
        email,
        email_verified_at: null,
      })
      .select()
      .single();

    if (error || !newChef) {
      if ((error as { code?: string } | null)?.code === "23505") {
        return res.status(409).json({ error: "رقم البطاقة الوطنية أو البريد الإلكتروني مسجّل مسبقاً", data: null });
      }
      console.error("Registration insert error:", (error as { code?: string } | null)?.code ?? "unknown");
      return res.status(400).json({ error: "خطأ أثناء التسجيل", data: null });
    }

    const { password_hash: _passwordHash, ...safeChef } = newChef;
    res.json({ error: null, data: safeChef });
  } catch (error) {
    console.error("Registration error:", error instanceof Error ? error.message : "unknown");
    res.status(500).json({ error: "خطأ أثناء التسجيل", data: null });
  }
});

const loginRouter = Router();

const loginSchema = z
  .object({
    cin: z.string(),
    password: z.string(),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    rememberMe: z.boolean().optional(),
    device_id: z.string().optional(),
    device_label: z.string().optional(),
  })
  .strict();

loginRouter.post("/", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "All login fields are required", data: null });
  }

  const cin = parsed.data.cin.trim();
  const password = parsed.data.password;
  const firstName = sanitizeDisplayName(parsed.data.firstName, 100);
  const lastName = sanitizeDisplayName(parsed.data.lastName, 100);
  // Optional: present when the client already has (or just generated)
  // a stable local device identifier.
  const deviceId = typeof parsed.data.device_id === "string" ? parsed.data.device_id.trim() : "";
  const deviceLabel = typeof parsed.data.device_label === "string"
    ? sanitizeDisplayName(parsed.data.device_label, 120)
    : undefined;
  const secret = process.env.JWT_SECRET;

  // Sans secret, aucun JWT ne peut être émis : mieux vaut un 503 explicite
  // qu'une connexion "réussie" avec un token nul.
  if (!secret) {
    console.error("Login refused: JWT_SECRET is not configured.");
    return res.status(503).json({ error: "الخادم غير مُهيّأ لتسجيل الدخول", data: null });
  }

  if (!cin || !password || !firstName || !lastName) {
    return res.status(400).json({ error: "All login fields are required", data: null });
  }

  if (cin.length > 32 || password.length > 200 || deviceId.length > 200) {
    return res.status(400).json({ error: "All login fields are required", data: null });
  }

  try {
    const supabase = getServerSupabase();
    const { data: chef, error } = await supabase
      .from("user_chefs")
      .select("*")
      .eq("cin", cin)
      .maybeSingle();

    if (error || !chef) {
      await compareAgainstDummy(password);
      return res.status(401).json({ error: "رقم البطاقة الوطنية أو كلمة المرور غير صحيحة", data: null });
    }

    // Transparent migration: existing accounts still have an old sha256
    // hash (64 hex chars, no bcrypt "$2..." prefix).
    const storedHash = typeof chef.password_hash === "string" ? chef.password_hash : "";
    const isLegacySha256Hash = /^[a-f0-9]{64}$/i.test(storedHash);

    let passwordMatches: boolean;
    if (isLegacySha256Hash) {
      const legacyHash = crypto.createHash("sha256").update(password).digest("hex");
      passwordMatches = hashesMatch(legacyHash, storedHash);
    } else if (storedHash.startsWith("$2")) {
      passwordMatches = await bcrypt.compare(password, storedHash);
    } else {
      passwordMatches = false;
    }

    if (!passwordMatches) {
      return res.status(401).json({ error: "رقم البطاقة الوطنية أو كلمة المرور غير صحيحة", data: null });
    }

    // Only an account that HAS an email but hasn't confirmed its PIN yet is refused.
    if (chef.email && !chef.email_verified_at) {
      return res.status(403).json({
        error: "البريد الإلكتروني غير مؤكد. تحقّق من صندوق الوارد للحصول على الرمز المرسل عند التسجيل.",
        error_code: "EMAIL_NOT_VERIFIED",
        email: chef.email,
        data: null,
      });
    }

    if (isLegacySha256Hash) {
      const upgradedHash = await bcrypt.hash(password, 12);
      await supabase.from("user_chefs").update({ password_hash: upgradedHash }).eq("id", chef.id);
    }

    if (
      typeof chef.first_name !== "string" ||
      typeof chef.last_name !== "string" ||
      chef.first_name.trim().toLowerCase() !== firstName.toLowerCase() ||
      chef.last_name.trim().toLowerCase() !== lastName.toLowerCase()
    ) {
      return res.status(401).json({ error: "الاسم أو اللقب لا يطابق رقم البطاقة الوطنية", data: null });
    }

    const { password_hash: _passwordHash, ...safeChef } = chef;
    let token: string;
    try {
      token = signSessionToken(String(chef.id), parsed.data.rememberMe === true);
    } catch (error) {
      console.error("JWT creation failed:", error instanceof Error ? error.message : "unknown");
      return res.status(500).json({ error: "خطأ أثناء تسجيل الدخول", data: null });
    }

    // Device trust: only attempted when the client sent a device_id
    // AND DEVICE_TOKEN_SECRET is configured.
    let device: { token: string; signed_envelope: string; expires_at: string } | null = null;
    if (deviceId && process.env.DEVICE_TOKEN_SECRET) {
      try {
        const issued = await issueDeviceToken(String(chef.id), deviceId, deviceLabel);
        device = {
          token: issued.deviceToken,
          signed_envelope: issued.signedEnvelope,
          expires_at: issued.expiresAt,
        };
      } catch (deviceError) {
        console.error("Device token issuance failed:", deviceError instanceof Error ? deviceError.message : "unknown");
      }
    }

    return res.json({ error: null, data: safeChef, token, device });
  } catch (error) {
    console.error("Chef login error:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ error: "خطأ أثناء تسجيل الدخول", data: null });
  }
});

export { loginRouter, registerRouter };
