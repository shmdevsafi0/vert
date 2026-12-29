import type { NextFunction, Request, RequestHandler, Response } from "express";
import express from "express";
import type { CorsOptions } from "cors";
import zlib from "node:zlib";
import { consumeRateLimit, getClientIp } from "../lib/rateLimit";

// Origines autorisées à appeler l'API depuis un navigateur : l'application
// packagée (Capacitor) + les domaines déployés listés dans CORS_ORIGIN
// (séparés par des virgules). Les requêtes sans en-tête Origin (même origine,
// serveur à serveur) ne sont pas concernées par CORS.
const STATIC_ALLOWED_ORIGINS = ["capacitor://localhost", "https://localhost"];

export function getAllowedOrigins(): Set<string> {
  return new Set([
    ...STATIC_ALLOWED_ORIGINS,
    // `http://localhost` n'est utile qu'au développement Vite ; l'accepter
    // en production laisserait n'importe quel site local appeler l'API.
    ...(process.env.NODE_ENV === "production" ? [] : ["http://localhost", "http://127.0.0.1"]),
    ...(process.env.CORS_ORIGIN || "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  ]);
}

export function buildCorsOptions(): CorsOptions {
  const allowed = getAllowedOrigins();

  return {
    origin(origin, callback) {
      // Pas d'Origin = pas une requête cross-origin de navigateur.
      if (!origin || allowed.has(origin)) return callback(null, true);
      return callback(null, false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Idempotency-Key",
      "X-Device-Id",
      "X-Device-Token",
      "X-Field-Access",
    ],
    exposedHeaders: ["RateLimit-Remaining", "Retry-After"],
    maxAge: 600,
    credentials: false,
  };
}

/**
 * Refus explicite d'une origine étrangère.
 *
 * `cors()` se contente d'omettre l'en-tête `Access-Control-Allow-Origin`, ce
 * qui suffit à protéger un navigateur, mais laisse la requête atteindre les
 * handlers (utile pour un client qui ignorerait CORS). On refuse donc la
 * requête elle-même en 403 : l'API n'est pas ouverte aux pages tierces.
 */
export const rejectForeignOrigins: RequestHandler = (req, res, next) => {
  const origin = req.header("origin");
  if (!origin) return next();
  if (getAllowedOrigins().has(origin)) return next();

  if (req.method === "OPTIONS") return res.status(403).end();
  return res.status(403).json({ error: "Origin not allowed", data: null });
};

/** En-têtes de sécurité pour toutes les réponses de l'API. */
export const securityHeaders: RequestHandler = (_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "geolocation=(), microphone=(), camera=(), payment=(), usb=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  // Une réponse d'API ne doit jamais être rendue comme un document.
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }
  next();
};

/** En-têtes de sécurité de la coquille SPA servie par le serveur Node. */
export const spaSecurityHeaders: RequestHandler = (_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "geolocation=(), microphone=(), camera=(self)");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; base-uri 'self'; frame-ancestors 'self'; object-src 'none'; script-src 'self'; " +
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: https://*.supabase.co; " +
      "media-src 'self' https://*.supabase.co; font-src 'self' data: https://fonts.gstatic.com; " +
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co; form-action 'self'",
  );
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }
  next();
};

/** Données privées : jamais mises en cache par un navigateur ou un proxy. */
export const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
};

/**
 * Corps JSON avec une limite adaptée à la route.
 *
 * La limite globale Express (100 ko) bloquait les PDF base64 ; une limite
 * globale de 20 Mo offrait au contraire un vecteur de saturation mémoire sur
 * des routes qui n'en ont pas besoin (login, PIN). Chaque famille de route a
 * donc sa propre limite : 64 ko pour l'authentification, 1 Mo pour les
 * données, 21 Mo pour l'envoi de documents.
 */
export function jsonBody(limit: string): RequestHandler {
  const parser = express.json({
    type: ["application/json", "application/*+json"],
    limit,
    strict: true,
  });

  return (req, res, next) => {
    // Netlify : le corps a déjà été décodé par l'adaptateur serverless.
    if (req.body !== undefined && req.body !== null && typeof req.body === "object") return next();
    return parser(req, res, next);
  };
}

/**
 * Compression gzip/brotli sans dépendance externe.
 *
 * Les réponses JSON de l'API (listes de rapports, tableau de bord) sont
 * répétitives et se compressent d'un facteur 5 à 10 : c'est le levier le plus
 * direct sur le temps de transfert en connexion instable. Les petites
 * réponses (< 1 ko) ne sont pas compressées (coût supérieur au gain).
 */
export const compressResponses: RequestHandler = (req, res, next) => {
  const acceptEncoding = String(req.headers["accept-encoding"] ?? "");
  if (req.method === "HEAD" || !/gzip|br/i.test(acceptEncoding)) return next();

  const originalJson = res.json.bind(res);
  const originalSend = res.send.bind(res);
  let handled = false;

  const encode = (encoding: "br" | "gzip", buffer: Buffer, send: (body: Buffer) => void) => {
    const callback = (error: Error | null, output: Buffer) => {
      if (error || !output) {
        res.removeHeader("Content-Encoding");
        res.setHeader("Content-Length", String(buffer.length));
        return send(buffer);
      }
      res.setHeader("Content-Encoding", encoding);
      res.setHeader("Content-Length", String(output.length));
      appendVary(res, "Accept-Encoding");
      return send(output);
    };
    if (encoding === "br") zlib.brotliCompress(buffer, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }, callback);
    else zlib.gzip(buffer, { level: 6 }, callback);
  };

  const finish = (body: unknown, contentType: string) => {
    handled = true;
    const buffer = Buffer.isBuffer(body)
      ? body
      : Buffer.from(typeof body === "string" ? body : JSON.stringify(body ?? null), "utf8");
    res.setHeader("Content-Type", contentType);

    if (buffer.length < 1024 || res.getHeader("Content-Encoding")) {
      res.setHeader("Content-Length", String(buffer.length));
      return originalSend(buffer);
    }

    const encoding = /br/i.test(acceptEncoding) ? "br" : "gzip";
    encode(encoding, buffer, (output) => originalSend(output));
    return res;
  };

  res.json = ((body: unknown) => {
    if (res.headersSent) return res;
    return finish(body, "application/json; charset=utf-8");
  }) as Response["json"];

  res.send = ((body: unknown) => {
    if (handled || res.headersSent) return originalSend(body);
    const contentType = String(res.getHeader("Content-Type") ?? "text/plain; charset=utf-8");
    // Ne pas recompresser un flux (fichiers statiques, PDF) : seulement le texte.
    if (typeof body !== "string" && !Buffer.isBuffer(body)) return originalSend(body);
    if (!/^(application\/json|text\/|application\/javascript)/i.test(contentType)) return originalSend(body);
    return finish(body, contentType);
  }) as Response["send"];

  next();
};

function appendVary(res: Response, value: string) {
  const current = String(res.getHeader("Vary") ?? "");
  const values = new Set(current.split(",").map((item) => item.trim()).filter(Boolean));
  values.add(value);
  res.setHeader("Vary", [...values].join(", "));
}

/** 404 JSON homogène pour toute route /api inconnue (au lieu du HTML de la SPA). */
export const apiNotFound: RequestHandler = (req, res) => {
  res.status(404).json({ error: "API endpoint not found", data: null });
};

/** Gestionnaire d'erreurs final : jamais de pile ni de message interne au client. */
export const errorHandler = (error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) return;
  const typed = error as { type?: string; status?: number; statusCode?: number };
  if (typed?.type === "entity.too.large" || typed?.status === 413 || typed?.statusCode === 413) {
    return res.status(413).json({ error: "Request body too large", data: null });
  }
  if (typed?.type === "entity.parse.failed" || typed?.status === 400 || typed?.statusCode === 400) {
    return res.status(400).json({ error: "Invalid request body", data: null });
  }
  console.error("[api] unhandled error:", error);
  return res.status(500).json({ error: "Internal server error", data: null });
};

interface LimiterOptions {
  /** Nom court, sert à séparer les compteurs entre limiteurs. */
  name: string;
  windowMs: number;
  max: number;
  /** Partie variable de la clé en plus de l'IP (ex. identifiant de connexion). */
  keyPart?: (req: Request) => string | undefined;
  /** `false` : compte sur la clé seule, sans l'IP (repli sur l'IP si la clé est absente). */
  perIp?: boolean;
}

/** Surcharge opérationnelle (ex. test de charge, camp derrière un seul NAT). */
function envMax(name: string, fallback: number): number {
  const key = `RATE_LIMIT_${name.toUpperCase().replace(/-/g, "_")}_MAX`;
  const raw = Number(process.env[key]);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

export function createRateLimiter(options: LimiterOptions): RequestHandler {
  const max = envMax(options.name, options.max);

  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ip = getClientIp({ ip: req.ip, headers: req.headers as Record<string, unknown> });
      const extra = options.keyPart?.(req);
      const route = req.baseUrl || req.path || "";
      const subject = options.perIp === false && extra ? extra : `${ip}${extra ? `:${extra}` : ""}`;
      const key = `${options.name}:${route}:${subject}`;
      const result = await consumeRateLimit(key, options.windowMs, max);

      res.setHeader("RateLimit-Remaining", String(result.remaining));
      if (!result.allowed) {
        if (process.env.DEBUG_RATE_LIMIT === "1") console.warn("[rate-limit] blocked", key, result);
        res.setHeader("Retry-After", String(result.retryAfterSeconds));
        return res.status(429).json({
          error: "محاولات كثيرة جداً. أعد المحاولة بعد بضع دقائق.",
          data: null,
        });
      }
      return next();
    } catch (error) {
      // Un limiteur en panne ne doit pas ouvrir complètement la route.
      console.error("[rate-limit] failure:", error);
      return res.status(503).json({ error: "Service temporarily unavailable", data: null });
    }
  };
}

const MINUTE = 60_000;

/**
 * Plafond général par IP. Relevé par rapport à la version précédente
 * (600/min) : 200 utilisateurs derrière le même Wi-Fi de camp partagent une
 * seule IP publique. Le plafond anti-abus par identifiant reste inchangé.
 */
export const apiLimiter = createRateLimiter({
  name: "api",
  windowMs: MINUTE,
  // 200 utilisateurs derrière un même NAT génèrent ~8 000 requêtes/min avec
  // le scénario de charge réel ; 12 000/min laisse une marge sans autoriser
  // un débit illimité depuis une seule IP.
  max: 12_000,
});

/** Anti force-brute : par IP + identifiant saisi. */
export const loginLimiter = createRateLimiter({
  name: "login",
  windowMs: 15 * MINUTE,
  max: 10,
  keyPart: (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const id = body.cin ?? body.generated_id ?? body.identifier ?? body.email;
    return typeof id === "string" ? id.trim().toLowerCase().slice(0, 80) : undefined;
  },
});

/** Vérification du PIN de confirmation : plafond par e-mail, quelle que soit l'IP. */
export const verifyEmailPinLimiter = createRateLimiter({
  name: "verify-email-pin",
  windowMs: 5 * MINUTE,
  max: 5,
  perIp: false,
  keyPart: (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = body.email;
    return typeof email === "string" ? email.trim().toLowerCase().slice(0, 254) : undefined;
  },
});

/** Plafond par IP sur les tentatives de connexion, tous identifiants confondus. */
// 300 connexions / 15 min par IP : un camp entier (200 chefs sur le même
// Wi-Fi) peut se connecter ; la protection anti-force-brute par identifiant
// (10 / 15 min) reste, elle, inchangée.
export const loginIpLimiter = createRateLimiter({ name: "login-ip", windowMs: 15 * MINUTE, max: 300 });

/** Inscription, envoi de PIN / e-mail, réinitialisation de mot de passe (compteur par route). */
export const sensitiveActionLimiter = createRateLimiter({
  name: "sensitive",
  windowMs: 15 * MINUTE,
  // Inscriptions + vérifications d'un camp derrière une IP partagée ;
  // les plafonds par destinataire (10/h, 5/j) restent la vraie barrière SMTP.
  max: 300,
});
