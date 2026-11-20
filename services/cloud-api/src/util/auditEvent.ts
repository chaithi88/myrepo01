/**
 * P2-123j / P2-120f AU-1/AU-2: success audit_event rows in the same transaction
 * as the state change. No refusal rows, no retention/purge, no new columns.
 */
import { randomUUID } from 'node:crypto';
import type { DbClient } from '../db/types.js';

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
