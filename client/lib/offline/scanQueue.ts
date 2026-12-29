import { idbDelete, idbGetAll, idbPut, STORES } from './db';
import { getOrCreateDeviceId } from './deviceTrust';
import { getCurrentChef } from '../authService';
import { getAuthHeaders } from '../api';
import { API_BASE_URL } from '../apiConfig';

export interface QueuedScan {
  client_op_id: string;
  badge_token: string;
  scanned_at: string;
  chef_id: string;
  queued_at: string;
  attempt_count: number;
}

export interface ScanFlushSummary {
  attempted: number;
  accepted: number;
  duplicates: number;
  rejected: number;
  errors: number;
  networkFailure: boolean;
}

interface ScanSyncResponse {
  results: Array<{ client_op_id: string; outcome: 'accepted' | 'duplicate' | 'rejected' | 'error' }>;
}

const MAX_SYNC_BATCH = 50;

function newClientOpId(): string {
  return crypto.randomUUID();
}

export async function getScanQueueLength(): Promise<number> {
  const chef = await getCurrentChef();
  if (!chef) return 0;
  const chefId = String(chef.id);
  return (await idbGetAll<QueuedScan>(STORES.scanQueue)).filter((scan) => scan.chef_id === chefId).length;
}

export async function queueScan(badgeToken: string, scannedAt: string): Promise<void> {
  const chef = await getCurrentChef();
  if (!chef) throw new Error('Session chef introuvable');

  await idbPut<QueuedScan>(STORES.scanQueue, {
    client_op_id: newClientOpId(),
    badge_token: badgeToken,
    scanned_at: scannedAt,
    chef_id: String(chef.id),
    queued_at: new Date().toISOString(),
    attempt_count: 0,
  });
}

const EMPTY_SUMMARY: ScanFlushSummary = {
  attempted: 0,
  accepted: 0,
  duplicates: 0,
  rejected: 0,
  errors: 0,
  networkFailure: false,
};

export async function flushScanQueue(): Promise<ScanFlushSummary> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ...EMPTY_SUMMARY, networkFailure: true };
  }

  const chef = await getCurrentChef();
  if (!chef) return EMPTY_SUMMARY;
  const chefId = String(chef.id);
  const deviceId = await getOrCreateDeviceId();
  const total: ScanFlushSummary = { ...EMPTY_SUMMARY };

  while (true) {
    const queued = (await idbGetAll<QueuedScan>(STORES.scanQueue)).filter((scan) => scan.chef_id === chefId);
    if (!queued.length) return total;

    const batch = [...queued]
      .sort((a, b) => new Date(a.scanned_at).getTime() - new Date(b.scanned_at).getTime())
      .slice(0, MAX_SYNC_BATCH);

    let response: Response;
    try {
      response = await fetch(`${API_BASE_URL}/api/attendance/scans/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(await getAuthHeaders()),
        },
        body: JSON.stringify({
          device_id: deviceId,
          scans: batch.map(({ client_op_id, badge_token, scanned_at, chef_id }) => ({
            client_op_id,
            badge_token,
            scanned_at,
            chef_id,
          })),
        }),
      });
    } catch {
      await Promise.all(batch.map((scan) => idbPut(STORES.scanQueue, { ...scan, attempt_count: scan.attempt_count + 1 })));
      return { ...total, attempted: total.attempted + batch.length, networkFailure: true };
    }

    if (!response.ok) {
      await Promise.all(batch.map((scan) => idbPut(STORES.scanQueue, { ...scan, attempt_count: scan.attempt_count + 1 })));
      const body = await response.json().catch(() => null);
      throw new Error(body?.error || 'Impossible de synchroniser les présences');
    }

    const body = await response.json().catch(() => null) as ScanSyncResponse | null;
    if (!body || !Array.isArray(body.results)) {
      await Promise.all(batch.map((scan) => idbPut(STORES.scanQueue, { ...scan, attempt_count: scan.attempt_count + 1 })));
      throw new Error('Réponse invalide du serveur de présence');
    }

    total.attempted += batch.length;
    const outcomeById = new Map(body.results.map((result) => [result.client_op_id, result.outcome]));

    for (const scan of batch) {
      const outcome = outcomeById.get(scan.client_op_id);
      if (outcome === 'accepted') {
        total.accepted += 1;
        await idbDelete(STORES.scanQueue, scan.client_op_id);
      } else if (outcome === 'duplicate') {
        total.duplicates += 1;
        await idbDelete(STORES.scanQueue, scan.client_op_id);
      } else if (outcome === 'rejected') {
        total.rejected += 1;
        await idbDelete(STORES.scanQueue, scan.client_op_id);
      } else {
        total.errors += 1;
        await idbPut(STORES.scanQueue, { ...scan, attempt_count: scan.attempt_count + 1 });
      }
    }

    if (total.rejected > 0 || total.errors > 0) {
      throw new Error('Un ou plusieurs passages ont été refusés ou restent en attente.');
    }
  }
}
