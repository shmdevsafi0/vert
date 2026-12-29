import jwt from "jsonwebtoken";
import { Router } from "express";
import { z } from "zod";
import { createRateLimiter, sensitiveActionLimiter } from "../middleware/security";
import { matchesFieldAccessKey } from "../lib/fieldAccessKey";

const router = Router();

const verifySchema = z
  .object({
    key: z.string().min(1).max(512),
    device_id: z.string().min(1).max(200),
  })
  .strict();

/** Anti force-brute par appareil : la clé terrain est courte, donc devinable. */
const fieldKeyLimiter = createRateLimiter({
  name: "field-key-device",
  windowMs: 60 * 60 * 1000,
  max: 10,
  perIp: false,
  keyPart: (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    return typeof body.device_id === "string" ? body.device_id.trim().slice(0, 200) : undefined;
  },
});

/**
 * POST /api/offline/verify-field-key
 *
 * Échange la clé d'accès terrain partagée contre un jeton local de 30 jours.
 * Le jeton n'ouvre AUCUNE route serveur : il ne sert qu'à déverrouiller la
 * lecture du cache IndexedDB sur l'appareil (voir client/lib/offline).
 *
 * Le jeton est signé avec FIELD_ACCESS_TOKEN_SECRET, un secret dédié — et non
 * avec FIELD_ACCESS_KEY lui-même, qui est un mot de passe partagé par tous les
 * chefs et ne doit jamais servir de clé cryptographique.
 */
router.post("/verify-field-key", sensitiveActionLimiter, fieldKeyLimiter, (req, res) => {
  const key = process.env.FIELD_ACCESS_KEY ?? "";
  const tokenSecret = process.env.FIELD_ACCESS_TOKEN_SECRET ?? "";
  if (!key || !tokenSecret) {
    return res.status(503).json({ ok: false, error: "الوصول الميداني غير مُهيّأ." });
  }

  const parsed = verifySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ ok: false, error: "طلب غير صالح." });
  }

  const submitted = parsed.data.key.trim();
  const deviceId = parsed.data.device_id.trim();
  if (!submitted) return res.status(400).json({ ok: false, error: "طلب غير صالح." });

  if (!matchesFieldAccessKey(submitted)) {
    return res.status(403).json({ ok: false, error: "المفتاح غير صحيح." });
  }

  const token = jwt.sign(
    { auth_mode: "team_token", device_id: deviceId },
    tokenSecret,
    {
      algorithm: "HS256",
      audience: "qada-field-access",
      issuer: "qada-api",
      expiresIn: "30d",
      jwtid: `field-${deviceId.slice(0, 24)}`,
    },
  );
  return res.json({ ok: true, token });
});

export default router;
