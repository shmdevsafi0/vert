import { createNetlifyHandler } from "../../server/lib/netlifyFunction";
import badgesRoutes from "../../server/routes/badges";
import pendingRegistrationsRoutes from "../../server/routes/pendingRegistrations";

export const handler = createNetlifyHandler((app) => {
  app.use("/api/badges", badgesRoutes);
  app.use("/api/pending-registrations", pendingRegistrationsRoutes);
});
