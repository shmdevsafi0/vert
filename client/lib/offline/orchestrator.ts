import { downloadReportsForOffline, getReportsLastSyncedAt } from "./reportsCache";
import { downloadMembersForOffline, getMembersLastSyncedAt } from "./membersCache";
import { flushScanQueue } from "./scanQueue";

const REFRESH_IF_OLDER_THAN_MS = 60 * 60 * 1000; // 1 heure

export interface InitialSyncResult {
  reports: { count: number; error: string | null };
}

export async function runInitialSync(): Promise<InitialSyncResult> {
  const [reports] = await Promise.all([
    downloadReportsForOffline(),
    downloadMembersForOffline(),
    flushScanQueue(),
  ]);
  return { reports };
}

export interface ReconnectSyncResult {
  reportsRefreshed: boolean;
}

export async function runReconnectSync(): Promise<ReconnectSyncResult> {
  const [lastSynced, lastMembersSynced] = await Promise.all([
    getReportsLastSyncedAt(),
    getMembersLastSyncedAt(),
  ]);
  const reportsStale = !lastSynced || Date.now() - lastSynced.getTime() > REFRESH_IF_OLDER_THAN_MS;
  const membersStale = !lastMembersSynced || Date.now() - lastMembersSynced.getTime() > REFRESH_IF_OLDER_THAN_MS;
  const [reportsResult] = await Promise.all([
    reportsStale ? downloadReportsForOffline() : Promise.resolve(null),
    membersStale ? downloadMembersForOffline() : Promise.resolve(null),
    flushScanQueue(),
  ]);
  return { reportsRefreshed: !!reportsResult && !reportsResult.error };
}
