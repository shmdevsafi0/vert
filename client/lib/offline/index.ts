/**
 * Public surface of the offline module. Pages/components should
 * import from here rather than reaching into individual files.
 */

export { hasAnyOfflineAccess } from "./accessMode";

export {
  downloadReportsForOffline,
  getCachedReports,
  getReportsLastSyncedAt,
  type CachedReport,
} from "./reportsCache";

export { runInitialSync, runReconnectSync } from "./orchestrator";
export type { InitialSyncResult, ReconnectSyncResult } from "./orchestrator";
