import { createNetlifyHandler } from "../../server/lib/netlifyFunction";
import { apiNotFound } from "../../server/middleware/security";
import sessionRoutes from "../../server/routes/session";

export const handler = createNetlifyHandler((app) => {
  app.get("/api/ping", (_req, res) => {
    res.json({ message: process.env.PING_MESSAGE ?? "ping" });
  });
  // Révocation de jeton : accessible via /api/auth/logout (redirect générique).
  app.use("/api/auth", sessionRoutes);
  app.use("/api", apiNotFound);
});
