import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { isSessionTokenRevoked, TOKEN_ALGORITHM, TOKEN_AUDIENCE, TOKEN_ISSUER } from "../lib/sessionTokens";

declare global {
  namespace Express {
    interface Request {
      user_id?: string;
      auth?: { jti: string; exp: number; mode: "chef" | "team" };
      field_device_id?: string;
    }
  }
}

/** Conservé pour compatibilité avec les imports existants. */
export const CHEF_TOKEN_AUDIENCE = TOKEN_AUDIENCE;

/**
 * Authentification de toutes les routes privées.
 *
 * Le contrôle est intégralement côté serveur : aucun en-tête, cookie ou
 * paramètre fourni par le client ne peut désigner l'utilisateur. Le jeton doit
 * être signé HS256, avec l'émetteur et l'audience attendus, et ne pas avoir été
 * révoqué.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authorization = req.header("authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Authentication required", data: null });
  }

  const token = authorization.slice("Bearer ".length).trim();
  if (!token || token.length > 4096) {
    return res.status(401).json({ error: "Invalid authentication token", data: null });
  }

  const secret = process.env.JWT_SECRET;
  if (secret) {
    try {
      const payload = jwt.verify(token, secret, {
        algorithms: [TOKEN_ALGORITHM],
        audience: TOKEN_AUDIENCE,
        issuer: TOKEN_ISSUER,
        clockTolerance: 5,
      });

      if (
        typeof payload === "object" &&
        typeof payload.user_id === "string" &&
        payload.user_id &&
        typeof payload.jti === "string" &&
        payload.jti &&
        typeof payload.exp === "number"
      ) {
        if (await isSessionTokenRevoked(payload.jti)) {
          return res.status(401).json({ error: "Invalid or expired authentication token", data: null });
        }
        req.user_id = payload.user_id;
        req.auth = { jti: payload.jti, exp: payload.exp, mode: "chef" };
        return next();
      }
    } catch {
      // The same Authorization header may contain a separately signed field token.
    }
  }

  const fieldSecret = process.env.FIELD_ACCESS_TOKEN_SECRET;
  if (fieldSecret) {
    try {
      const payload = jwt.verify(token, fieldSecret, {
        algorithms: ["HS256"],
        audience: "qada-field-access",
        issuer: TOKEN_ISSUER,
        clockTolerance: 5,
      });
      if (
        typeof payload === "object" &&
        payload.auth_mode === "team_token" &&
        typeof payload.device_id === "string" &&
        payload.device_id &&
        typeof payload.jti === "string" &&
        payload.jti &&
        typeof payload.exp === "number"
      ) {
        req.field_device_id = payload.device_id;
        req.auth = { jti: payload.jti, exp: payload.exp, mode: "team" };
        return next();
      }
    } catch {
      // Return the common authentication error below.
    }
  }

  return res.status(401).json({ error: "Invalid or expired authentication token", data: null });
}

export function requireChefSession(req: Request, res: Response, next: NextFunction) {
  if (req.auth?.mode !== "chef" || !req.user_id) {
    return res.status(403).json({ error: "A personal chef session is required", data: null });
  }
  return next();
}
