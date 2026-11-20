/**
 * P2-123j / P2-120f AU-1/AU-2 + P2-123k-b C10: success audit_event rows in the
 * same transaction as the state change. No refusal rows, no retention/purge,
 * no new columns. Forbidden payload keys (Architect catalogs, exact spellings
 * plus casing / snake_case / camelCase variants) are rejected at insert time,
 * including nested objects and arrays, so a leaked key rolls the mutation back.
 */
import { randomUUID } from 'node:crypto';
import type { DbClient } from '../db/types.js';

/** Exact spellings from packages/contracts/audit/audit-events.p2-120g.json (same as p2-120f). */
export const FORBIDDEN_AUDIT_PAYLOAD_KEYS = [
  'claimToken',
  'acceptToken',
  'opaqueToken',
  'tokenHash',
  'token_hash',
  'accept_token_hash',
  'delegateName',
  'delegate_name',
  'delegateContact',
  'delegate_contact',
  'guardianUserId',
  'guardian_user_id',
  'note',
  'permissions',
  'plate',
  'custodyDetail',
  'email',
  'phone',
  'address',
  'nonceHash',
  'nonce_hash',
  'qrPayload',
  'claimId',
  'claim_id',
  'acceptTokenHash',
  'delegateDisplayName',
] as const;

const normalize = (k: string) => k.replace(/[^a-z0-9]/gi, '').toLowerCase();
const FORBIDDEN_NORMALIZED = new Set(FORBIDDEN_AUDIT_PAYLOAD_KEYS.map(normalize));

export class ForbiddenAuditPayloadError extends Error {
  readonly key: string;
  constructor(key: string) {
    super('Audit payload contains a forbidden key');
    this.name = 'ForbiddenAuditPayloadError';
    this.key = key;
  }
}

/** Walk before_state / after_state (and any nested object or array). Throws if a denylist key is present. */
export function assertNoForbiddenAuditPayload(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) assertNoForbiddenAuditPayload(item);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_NORMALIZED.has(normalize(k))) {
        throw new ForbiddenAuditPayloadError(k);
      }
      assertNoForbiddenAuditPayload(v);
    }
  }
}

export async function insertSuccessAuditEvent(
  db: DbClient,
  input: {
    tenantId: string;
    schoolId: string;
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    reason: string | null;
    stateVersion: number;
    beforeState: Record<string, unknown> | null;
    afterState: Record<string, unknown> | null;
    sessionId?: string | null;
    recordedAt?: string;
  },
): Promise<void> {
  assertNoForbiddenAuditPayload(input.beforeState);
  assertNoForbiddenAuditPayload(input.afterState);
  await db.run(
    `INSERT INTO audit_event
      (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, reason, outcome, state_version,
       before_state, after_state, session_id, recorded_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'success', ?, ?, ?, ?, ?)`,
    [
      randomUUID(),
      input.tenantId,
      input.schoolId,
      input.actorId,
      input.action,
      input.entityType,
      input.entityId,
      input.reason,
      input.stateVersion,
      input.beforeState == null ? null : JSON.stringify(input.beforeState),
      input.afterState == null ? null : JSON.stringify(input.afterState),
      input.sessionId ?? null,
      input.recordedAt ?? new Date().toISOString(),
    ],
  );
}
