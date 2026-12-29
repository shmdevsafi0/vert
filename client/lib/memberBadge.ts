import { API_BASE_URL } from './apiConfig';
import { getAuthHeaders } from './api';

export interface ParsedMemberBadge {
  valid: boolean;
  generatedId?: string;
}

export function isBadgeVerificationConfigured(): boolean {
  return import.meta.env.VITE_BADGE_VERIFICATION_ENABLED === 'true';
}

export async function parseMemberBadge(raw: string): Promise<ParsedMemberBadge> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/attendance/verify-badge`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        ...(await getAuthHeaders()),
      },
      body: JSON.stringify({ badge_token: raw }),
    });
    const result = await response.json().catch(() => null);
    const generatedId = result?.data?.generatedId;
    if (!response.ok || result?.valid !== true || typeof generatedId !== 'string') {
      return { valid: false };
    }
    return { valid: true, generatedId };
  } catch {
    return { valid: false };
  }
}
