import path from "node:path";
import express from "express";
import type { Server } from "node:http";
import { createServer } from "./index";
import { spaSecurityHeaders } from "./middleware/security";
import { assertSecretStrength, assertStartupEnv, ConfigurationError } from "./lib/env";

// Refus de démarrer si la configuration critique manque : mieux vaut un
// échec explicite au déploiement qu'un service qui répond 500 à chaque appel.
try {
  assertStartupEnv();
  assertSecretStrength();
} catch (error) {
  if (error instanceof ConfigurationError) {
    console.error(`\n[configuration] ${error.message}\n`);
    process.exit(1);
  }
  throw error;
}

if (process.env.SUPABASE_STUB === "1") {
  console.warn("[configuration] SUPABASE_STUB=1 : base Supabase simulée en mémoire (test de charge uniquement).");
}

const app = createServer();
const port = Number(process.env.PORT || 3000);

// In production, serve the built SPA files
const __dirname = import.meta.dirname;
const distPath = path.join(__dirname, "../spa");

app.use(spaSecurityHeaders);

app.use(
  express.static(distPath, {
    index: false,
    etag: true,
    lastModified: true,
    setHeaders(res, filePath) {
      // Les fichiers du build Vite sont hachés : immuables. La coquille HTML
      // doit au contraire être revalidée pour que le déploiement soit pris en
      // compte immédiatement.
      if (/\/assets\//.test(filePath)) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      } else {
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  }),
);

// Handle React Router - serve index.html for all non-API routes.
// Express 5 (path-to-regexp v8) n'accepte plus la chaîne "*" : une RegExp
// est la forme supportée pour ce catch-all.
app.get(/.*/, (req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ error: "API endpoint not found", data: null });
  }

  res.setHeader("Cache-Control", "no-cache");
  res.sendFile(path.join(distPath, "index.html"));
});

const server: Server = app.listen(port, () => {
  console.log(`🚀 Portail Kachafa server running on port ${port}`);
  console.log(`📱 Frontend: http://localhost:${port}`);
  console.log(`🔧 API: http://localhost:${port}/api`);
});

// Keep-alive : indispensable quand 200 navigateurs réutilisent leurs
// connexions ; les valeurs par défaut de Node (5 s) provoquent des
// fermetures de socket en rafale derrière un proxy.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.requestTimeout = 30_000;
server.maxRequestsPerSocket = 0;

const sockets = new Set<import("node:net").Socket>();
server.on("connection", (socket) => {
  sockets.add(socket);
  socket.on("close", () => sockets.delete(socket));
});

// Graceful shutdown : on cesse d'accepter, on laisse les requêtes en cours
// se terminer, puis on ferme de force après 10 s.
let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`🛑 ${signal} received, shutting down gracefully`);

  server.close(() => {
    console.log("✅ HTTP server closed");
    process.exit(0);
  });

  setTimeout(() => {
    console.warn("⚠️ Forcing shutdown after timeout");
    for (const socket of sockets) socket.destroy();
    process.exit(1);
  }, 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
  console.error("[process] unhandled rejection:", reason instanceof Error ? reason.message : "unknown");
});
