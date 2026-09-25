/**
 * Test helper: mint signed synthetic Bearer headers (default AUTH_MODE).
 * TASK-P2-018 / SEC-003 — do not send raw app_user.id under signed-synthetic.
 */
import { mintSyntheticToken } from '../../src/auth/syntheticToken.js';

export function authHeaders(
  actorId: string,
  schoolId: string,
  idem?: string,
  extra?: Record<string, string>,
): Record<string, string> {
  const token = mintSyntheticToken(actorId);
  const h: Record<string, string> = {
    authorization: `Bearer ${token}`,
    'x-school-id': schoolId,
    'content-type': 'application/json',
    ...extra,
  };
  if (idem) h['idempotency-key'] = idem;
  return h;
}

/** Mint only (for custom header assembly). */
export function mintTestToken(actorId: string, opts?: { ttlSec?: number; aud?: string; secret?: string; nowSec?: number }): string {
  return mintSyntheticToken(actorId, opts);
}
