import "dotenv/config";
import { createBaseApp } from "./app";
import {
  apiNotFound,
  errorHandler,
  loginIpLimiter,
  loginLimiter,
  sensitiveActionLimiter,
  verifyEmailPinLimiter,
} from "./middleware/security";
import { loginRouter, registerRouter } from "./routes/auth";
import sessionRoutes from "./routes/session";
import emailRoutes from "./routes/email";
import dataRoutes from "./routes/data";
import documentsRoutes from "./routes/documents";
import badgesRoutes from "./routes/badges";
import pendingRegistrationsRoutes from "./routes/pendingRegistrations";
import offlineVerifyRoutes from "./routes/offlineVerify";
import attendanceRoutes from "./routes/attendance";

export function createServer() {
  const app = createBaseApp();

  app.get("/api/ping", (_req, res) => {
    const ping = process.env.PING_MESSAGE ?? "ping";
    res.json({ message: ping });
  });

  app.use("/api/auth/login", loginIpLimiter, loginLimiter, loginRouter);
  app.use("/api/auth/register", sensitiveActionLimiter, registerRouter);
  app.use("/api/auth/send-verification-pin", sensitiveActionLimiter);
  app.use("/api/auth/verify-email-pin", sensitiveActionLimiter, verifyEmailPinLimiter);
  app.use("/api/auth", sessionRoutes);
  app.use("/api/auth", emailRoutes);

  app.use("/api/data", dataRoutes);
  app.use("/api/documents", documentsRoutes);
  app.use("/api/badges", badgesRoutes);
  app.use("/api/pending-registrations", pendingRegistrationsRoutes);
  app.use("/api/offline", offlineVerifyRoutes);
  app.use("/api/attendance", attendanceRoutes);

  // Toute route /api inconnue répond en JSON 404 (et non avec la SPA).
  app.use("/api", apiNotFound);
  app.use(errorHandler);

  return app;
}
