import { API_BASE_URL } from '../apiConfig';
import { apiRequest } from '../api';
import { idbDelete, idbGet, idbGetAll, idbPut, idbReplaceAll, STORES } from './db';

export interface CachedMember {
  id: string;
  generated_id: string | null;
  first_name: string | null;
  last_name: string | null;
  gender: string | null;
}

const LAST_MEMBERS_SYNC_KEY = 'members_last_synced_at';

export async function downloadMembersForOffline(): Promise<{ count: number; error: string | null }> {
  try {
    const result = await apiRequest<{ data: CachedMember[] }>(`${API_BASE_URL}/api/badges/members`);
    const members = (result.data ?? []).map((member) => ({
      id: member.id,
      generated_id: member.generated_id,
      first_name: member.first_name,
      last_name: member.last_name,
      gender: member.gender,
    }));
    await idbReplaceAll(STORES.members, members);
    await idbPut(STORES.meta, {
      key: LAST_MEMBERS_SYNC_KEY,
      value: new Date().toISOString(),
    });
    return { count: members.length, error: null };
  } catch (error) {
    return {
      count: 0,
      error: error instanceof Error ? error.message : 'Erreur inconnue',
    };
  }
}

export async function getCachedMembers(): Promise<CachedMember[]> {
  const cached = await idbGetAll<CachedMember>(STORES.members);
  if (typeof navigator === 'undefined' || !navigator.onLine) return cached;

  const lastSynced = await getMembersLastSyncedAt();
  const isStale = !lastSynced || Date.now() - lastSynced.getTime() > 60 * 60 * 1000;
  if (cached.length && !isStale) return cached;

  const download = await downloadMembersForOffline();
  return download.error ? cached : idbGetAll<CachedMember>(STORES.members);
}

export async function clearCachedMembers(): Promise<void> {
  await idbReplaceAll(STORES.members, []);
  await idbDelete(STORES.meta, LAST_MEMBERS_SYNC_KEY);
}

export async function getMembersLastSyncedAt(): Promise<Date | null> {
  const meta = await idbGet<{ key: string; value: string }>(STORES.meta, LAST_MEMBERS_SYNC_KEY);
  if (!meta?.value) return null;
  const date = new Date(meta.value);
  return Number.isNaN(date.getTime()) ? null : date;
}
