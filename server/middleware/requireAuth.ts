import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { isSessionTokenRevoked, TOKEN_ALGORITHM, TOKEN_AUDIENCE, TOKEN_ISSUER } from "../lib/sessionTokens";

declare global {
  namespace Express {
    interface Request {
      user_id?: string;
      auth?: { jti: string; exp: number };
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
  const secret = process.env.JWT_SECRET;
  const authorization = req.header("authorization");

  if (!secret || !authorization?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Authentication required", data: null });
  }

  const token = authorization.slice("Bearer ".length).trim();
  if (!token || token.length > 4096) {
    return res.status(401).json({ error: "Invalid authentication token", data: null });
  }

  try {
    const payload = jwt.verify(token, secret, {
      algorithms: [TOKEN_ALGORITHM],
      audience: TOKEN_AUDIENCE,
      issuer: TOKEN_ISSUER,
      clockTolerance: 5,
    });

    if (
      typeof payload !== "object" ||
      typeof payload.user_id !== "string" ||
      !payload.user_id ||
      typeof payload.jti !== "string" ||
      !payload.jti ||
      typeof payload.exp !== "number"
    ) {
      return res.status(401).json({ error: "Invalid authentication token", data: null });
    }

    if (await isSessionTokenRevoked(payload.jti)) {
      return res.status(401).json({ error: "Invalid or expired authentication token", data: null });
    }

    req.user_id = payload.user_id;
    req.auth = { jti: payload.jti, exp: payload.exp };
    return next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired authentication token", data: null });
  }
}
