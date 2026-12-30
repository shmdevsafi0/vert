import { Router } from "express";
import { requireAuth, requireChefSession } from "../middleware/requireAuth";
import { revokeSessionToken } from "../lib/sessionTokens";

/**
 * POST /api/auth/logout
 *
 * Révocation serveur du jeton courant : même si un jeton a fuité (partage
 * d'URL, sauvegarde de navigateur), il cesse d'être accepté immédiatement.
 * Le client efface aussi sa copie locale, mais la sécurité ne repose plus
 * uniquement sur ce geste côté navigateur.
 */
const router = Router();

router.post("/logout", requireAuth, requireChefSession, async (req, res) => {
  try {
    if (req.auth?.jti) {
      await revokeSessionToken(req.auth.jti, req.auth.exp);
    }
    return res.status(204).end();
  } catch (error) {
    console.error("[auth] logout revocation failed:", error instanceof Error ? error.message : "unknown");
    return res.status(503).json({ error: "تعذّر إلغاء الجلسة، أعد المحاولة.", data: null });
  }
});

export default router;
