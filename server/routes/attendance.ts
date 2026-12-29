import { Router } from 'express';
import { z } from 'zod';
import { decryptBadgeToken, readBadgeKeys } from '../lib/badgeToken';
import { getServerSupabase } from '../lib/supabase';
import { requireAuth } from '../middleware/requireAuth';
import { noStore } from '../middleware/security';

const router = Router();
router.use(requireAuth, noStore);

const badgeSchema = z.object({ badge_token: z.string().trim().min(1).max(512) }).strict();
const scanSchema = z.object({
  client_op_id: z.string().uuid(),
  badge_token: z.string().trim().min(1).max(512),
  scanned_at: z.string().datetime({ offset: true }),
  chef_id: z.string().trim().min(1).max(200),
}).strict();
const syncSchema = z.object({
  device_id: z.string().trim().min(1).max(200),
  scans: z.array(scanSchema).min(1).max(50),
}).strict();
const MAX_SCAN_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_FUTURE_SCAN_MS = 5 * 60 * 1000;

router.post('/verify-badge', async (req, res) => {
  const body = badgeSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ valid: false, data: null });

  const keys = readBadgeKeys();
  if (!keys.length) return res.status(503).json({ error: 'Chiffrement des badges non configuré', data: null });
  const generatedId = decryptBadgeToken(body.data.badge_token, keys);
  if (!generatedId) return res.json({ valid: false, data: null });

  try {
    const { data: member, error } = await getServerSupabase()
      .from('users_kachaf')
      .select('generated_id')
      .eq('generated_id', generatedId)
      .maybeSingle();
    if (error) throw error;
    if (!member) return res.json({ valid: false, data: null });
    return res.json({ valid: true, data: { generatedId: member.generated_id } });
  } catch (error) {
    console.error('Badge verification error:', error instanceof Error ? error.message : 'unknown');
    return res.status(500).json({ error: 'Impossible de vérifier le badge', data: null });
  }
});

router.post('/scans/sync', async (req, res) => {
  const body = syncSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Liste de scans invalide', data: null });

  const keys = readBadgeKeys();
  if (!keys.length) return res.status(503).json({ error: 'Chiffrement des badges non configuré', data: null });

  try {
    const supabase = getServerSupabase();
    const results: Array<{ client_op_id: string; outcome: 'accepted' | 'duplicate' | 'rejected' | 'error' }> = [];

    for (const scan of body.data.scans) {
      const scannedAt = Date.parse(scan.scanned_at);
      if (
        scan.chef_id !== req.user_id ||
        scannedAt < Date.now() - MAX_SCAN_AGE_MS ||
        scannedAt > Date.now() + MAX_FUTURE_SCAN_MS
      ) {
        results.push({ client_op_id: scan.client_op_id, outcome: 'rejected' });
        continue;
      }

      try {
        const generatedId = decryptBadgeToken(scan.badge_token, keys);
        if (!generatedId) {
          results.push({ client_op_id: scan.client_op_id, outcome: 'rejected' });
          continue;
        }

        const { data: member, error: memberError } = await supabase
          .from('users_kachaf')
          .select('id')
          .eq('generated_id', generatedId)
          .maybeSingle();
        if (memberError) throw memberError;
        if (!member) {
          results.push({ client_op_id: scan.client_op_id, outcome: 'rejected' });
          continue;
        }

        const { data, error } = await supabase.rpc('record_attendance_scan', {
          p_client_op_id: scan.client_op_id,
          p_member_id: String(member.id),
          p_scanned_at: scan.scanned_at,
          p_scanned_by_chef_id: req.user_id,
          p_device_id: body.data.device_id,
        });
        if (error) throw error;
        const outcome = data === 'accepted' || data === 'duplicate' ? data : 'error';
        results.push({ client_op_id: scan.client_op_id, outcome });
      } catch (error) {
        console.error('Attendance scan sync error:', error instanceof Error ? error.message : 'unknown');
        results.push({ client_op_id: scan.client_op_id, outcome: 'error' });
      }
    }

    return res.json({ results });
  } catch (error) {
    console.error('Attendance scan sync failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(500).json({ error: 'Impossible de synchroniser les présences', data: null });
  }
});

export default router;
