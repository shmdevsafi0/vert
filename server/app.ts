import express, { type Express } from "express";
import cors from "cors";
import {
  apiLimiter,
  buildCorsOptions,
  compressResponses,
  jsonBody,
  noStore,
  rejectForeignOrigins,
  securityHeaders,
} from "./middleware/security";

/**
 * Squelette commun aux trois cibles de déploiement (Vite dev, Node, Netlify).
 *
 * Ordre volontaire : refus d'origine → en-têtes de sécurité → compression →
 * non-cache → limiteur → analyse du corps. Le limiteur s'exécute avant le
 * parsing pour qu'un corps volumineux ne coûte rien à un client déjà
 * au-delà de son quota.
 */
export function createBaseApp(): Express {
  const app = express();
  app.disable("x-powered-by");
  // Un seul niveau de proxy (Netlify / reverse proxy) : `true` faisait
  // confiance à n'importe quel X-Forwarded-For fourni par le client, ce qui
  // permettait de contourner les limiteurs de débit en changeant d'IP à
  // chaque requête.
  app.set("trust proxy", 1);
  app.use(cors(buildCorsOptions()));
  app.use("/api", rejectForeignOrigins);
  app.use("/api", securityHeaders);
  app.use(compressResponses);
  app.use("/api", noStore);
  app.use("/api", apiLimiter);

  // Limites de corps par famille de route (voir jsonBody). Aucun
  // `urlencoded` : tous les appels du client sont du JSON, et accepter des
  // formulaires élargissait inutilement la surface d'attaque.
  app.use("/api/documents", jsonBody("21mb"));
  app.use("/api/badges", jsonBody("5mb"));
  app.use("/api/auth", jsonBody("64kb"));
  app.use(jsonBody("1mb"));

  return app;
}
