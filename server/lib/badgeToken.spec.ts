import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decryptBadgeToken, encryptBadgeToken, readBadgeKeys } from './badgeToken';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('badge tokens', () => {
  it('déchiffre un badge avec la clé active ou de rotation', () => {
    const active = randomBytes(32);
    const next = randomBytes(32);
    vi.stubEnv('BADGE_ENCRYPTION_KEY', active.toString('base64'));
    vi.stubEnv('BADGE_ENCRYPTION_KEY_NEXT', next.toString('base64'));

    expect(decryptBadgeToken(encryptBadgeToken('MEMBER_42', active), readBadgeKeys())).toBe('MEMBER_42');
    expect(decryptBadgeToken(encryptBadgeToken('MEMBER_43', next), readBadgeKeys())).toBe('MEMBER_43');
  });

  it('refuse un préfixe, une clé ou un identifiant invalides', () => {
    const key = randomBytes(32);
    const wrongKey = randomBytes(32);
    const token = encryptBadgeToken('MEMBER_42', key);

    expect(decryptBadgeToken(`B1${token.slice(2)}`, [key])).toBeNull();
    expect(decryptBadgeToken(token, [wrongKey])).toBeNull();
    expect(decryptBadgeToken(encryptBadgeToken('bad/member', key), [key])).toBeNull();
    expect(decryptBadgeToken('A1.invalid', [key])).toBeNull();
  });

  it('ignore les clés absentes, mal formées et dupliquées', () => {
    const key = randomBytes(32);
    vi.stubEnv('BADGE_ENCRYPTION_KEY', key.toString('base64'));
    vi.stubEnv('BADGE_ENCRYPTION_KEY_NEXT', key.toString('base64'));

    expect(readBadgeKeys()).toHaveLength(1);
    vi.stubEnv('BADGE_ENCRYPTION_KEY_NEXT', 'invalid');
    expect(readBadgeKeys()).toHaveLength(1);
  });
});
