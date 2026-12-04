/**
 * P2-123l / P2-125s5 R-RAW-1 and R-RAW-2: raw SQL audit_event and outbox_event writers
 * share one core denylist (Architect 26-key catalog minus guardianUserId, guardian_user_id,
 * permissions). AU-1/2/3 keep the full 26 in insertSuccessAuditEvent. Rejection writes
 * nothing (throw before INSERT) and does not echo the secret value.
 */
import { randomUUID } from 'node:crypto';
import type { DbClient, DbParam } from '../db/types.js';
import { FORBIDDEN_AUDIT_PAYLOAD_KEYS } from './auditEvent.js';

const CORE_EXEMPT = new Set(['guardianUserId', 'guardian_user_id', 'permissions']);

/** 26 catalog keys minus the id-reference / permissions keys that raw snapshots may legally carry. */
export const CORE_FORBIDDEN_AUDIT_PAYLOAD_KEYS = FORBIDDEN_AUDIT_PAYLOAD_KEYS.filter((k) => !CORE_EXEMPT.has(k));

const normalize = (k: string) => k.replace(/[^a-z0-9]/gi, '').toLowerCase();
const CORE_FORBIDDEN_NORMALIZED = new Set(CORE_FORBIDDEN_AUDIT_PAYLOAD_KEYS.map(normalize));

export class ForbiddenCoreAuditPayloadError extends Error {
  readonly key: string;
  constructor(key: string) {
    super('Audit payload contains a forbidden key');
    this.name = 'ForbiddenCoreAuditPayloadError';
    this.key = key;
  }
}

/** Walk before_state / after_state / payload (and any nested object or array). */
export function assertNoCoreForbiddenAuditPayload(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) assertNoCoreForbiddenAuditPayload(item);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (CORE_FORBIDDEN_NORMALIZED.has(normalize(k))) {
        throw new ForbiddenCoreAuditPayloadError(k);
      }
      assertNoCoreForbiddenAuditPayload(v);
    }
  }
}

/** Explicit allowlist for return-to-class before_state (NF-27). */
export const RETURN_TO_CLASS_BEFORE_KEYS = [
  'id',
  'session_id',
  'student_id',
  'visit_id',
  'state',
  'version',
  'release_commit_id',
] as const;

export function snapshotReturnToClassBefore(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of RETURN_TO_CLASS_BEFORE_KEYS) out[k] = row[k] ?? null;
  return out;
}

/**
 * R-RAW-2 fixture: top-level keys allowed in each raw emitter's before_state / after_state / payload.
 * A new key must be added here deliberately (schema drift should fail CI).
 */
export const RAW_AUDIT_EMITTER_ALLOWED_KEYS: Record<string, readonly string[]> = {
  'dismissal_return_to_class.before_state': RETURN_TO_CLASS_BEFORE_KEYS,
  'dismissal_return_to_class.after_state': ['state', 'releaseCommitId', 'responsibleStaffId', 'invalidatedVerificationIds'],
  'hold_dismissal.before_state': [],
  'hold_dismissal.after_state': [],
  'retain_dismissal.before_state': [],
  'retain_dismissal.after_state': [],
  'visit_disassociate_observation.after_state': ['from', 'to'],
  'guardian_arrival_confirm.after_state': ['visitId', 'studentId', 'guardianUserId', 'actorRole', 'source'],
  'visit_party.guardian_takeover.before_state': [
    'id', 'visit_id', 'student_id', 'guardian_user_id', 'delegation_id', 'recorded_at', 'actor_id', 'actor_role', 'source',
  ],
  'visit_party.guardian_takeover.after_state': [
    'id', 'visit_id', 'student_id', 'guardian_user_id', 'delegation_id', 'recorded_at', 'actor_id', 'actor_role', 'source',
  ],
  'visit_party.qr_validate_record.after_state': [
    'visitId', 'studentId', 'guardianUserId', 'delegationId', 'actorId', 'actorRole', 'source',
  ],
  'visit_party.qr_validate_replace.after_state': [
    'visitId', 'studentId', 'guardianUserId', 'delegationId', 'actorId', 'actorRole', 'source',
  ],
  'release.reserve.after_state': ['reservationId', 'partyType', 'visitPartyId', 'studentId', 'visitId', 'delegationId', 'route'],
  'release.commit.after_state': ['reservationId', 'partyType', 'visitPartyId', 'studentId', 'visitId', 'delegationId', 'route', 'releaseCommitId', 'delegationVersion'],
  'driver_verification.recorded.before_state': [],
  'driver_verification.recorded.after_state': [],
  'hold_batch.before_state': [],
  'hold_batch.after_state': [],
  'create_session.before_state': [],
  'create_session.after_state': [],
  'session_close.before_state': [],
  'session_close.after_state': [],
  'session_reopen.before_state': [],
  'session_reopen.after_state': [],
  'session.started.before_state': ['status', 'version'],
  'session.started.after_state': [
    'status', 'version', 'schoolDate', 'mode', 'policyRevision', 'actorRole', 'rosterRowsProvisioned',
  ],
  'dismissal.marked_absent.before_state': ['state', 'version'],
  'dismissal.marked_absent.after_state': ['state', 'version', 'studentId', 'visitId', 'actorRole', 'staffReasonCode'],
  'dismissal.dismissed_other_method.before_state': ['state', 'version'],
  'dismissal.dismissed_other_method.after_state': ['state', 'version', 'studentId', 'otherMethod', 'actorRole', 'staffReasonCode'],
  'visit.exited.before_state': ['state', 'version'],
  'visit.exited.after_state': ['state', 'version', 'batchId', 'physicalExitConfirmed', 'actorRole'],
  'batch.clearing_started.before_state': ['state', 'version'],
  'batch.clearing_started.after_state': ['state', 'version', 'actorRole'],
  'batch.closed.before_state': ['state', 'version'],
  'batch.closed.after_state': ['state', 'version', 'visitCount', 'physicalExitConfirmed', 'actorRole'],
  'visit.cancelled.before_state': ['state', 'version'],
  'visit.cancelled.after_state': ['state', 'version', 'batchId', 'reasonCode', 'studentCount', 'unboundDismissalCount', 'actorRole'],
  'batch.discarded.before_state': ['state', 'version'],
  'batch.discarded.after_state': ['state', 'version', 'visitCount', 'actorRole'],
  'dismissal.disposition_reverted.before_state': ['state', 'version'],
  'dismissal.disposition_reverted.after_state': ['state', 'version', 'reasonCode', 'visitId', 'visitBindingKept', 'actorRole'],
  'assign_role.after_state': ['from', 'to'],
  'exception_resolve.after_state': ['status'],
  'exception_resolution_proposal.after_state': ['status'],
  'exception_secondary_approval.after_state': ['status'],
  'exception_owner_assign.after_state': ['ownerUserId'],
  'pickup-plan-change.cancelled.payload': [
    'changeRequestId', 'studentId', 'schoolId', 'tenantId', 'planDate', 'schoolTimezone',
    'actorId', 'actorRole', 'requestedByUserId', 'fromMethod', 'toMethod',
    'previousDisposition', 'disposition', 'planUnchanged', 'planId', 'planVersion',
    'reason', 'cancelReason', 'cancelledAt', 'expectedVersion', 'version',
  ],
};


function walkState(value: unknown): void {
  if (typeof value === 'string') {
    const s = value.trim();
    if ((s.startsWith('{') && s.endsWith('}')) || (s.startsWith('[') && s.endsWith(']'))) {
      try {
        walkState(JSON.parse(s));
      } catch (err) {
        if (err instanceof ForbiddenCoreAuditPayloadError) throw err;
      }
    }
    return;
  }
  assertNoCoreForbiddenAuditPayload(value);
}

/** Preserve pre-existing encoding: raw strings stay raw; objects/arrays are JSON. */
function encodeState(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

export async function insertRawAuditEvent(
  db: DbClient,
  input: {
    id?: string;
    tenantId: string;
    schoolId: string;
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    reason?: string | null;
    stateVersion: number;
    beforeState?: unknown;
    afterState?: unknown;
    sessionId?: string | null;
    recordedAt?: string;
    outcome?: string;
  },
): Promise<void> {
  walkState(input.beforeState ?? null);
  walkState(input.afterState ?? null);
  const cols = [
    'id',
    'tenant_id',
    'school_id',
    'actor_id',
    'action',
    'entity_type',
    'entity_id',
    'reason',
    'outcome',
    'state_version',
    'before_state',
    'after_state',
    'session_id',
  ];
  const vals: DbParam[] = [
    input.id ?? randomUUID(),
    input.tenantId,
    input.schoolId,
    input.actorId,
    input.action,
    input.entityType,
    input.entityId,
    input.reason ?? null,
    input.outcome ?? 'success',
    input.stateVersion,
    encodeState(input.beforeState),
    encodeState(input.afterState),
    input.sessionId ?? null,
  ];
  if (input.recordedAt !== undefined) {
    cols.push('recorded_at');
    vals.push(input.recordedAt);
  }
  const placeholders = cols.map(() => '?').join(', ');
  await db.run(`INSERT INTO audit_event (${cols.join(', ')}) VALUES (${placeholders})`, vals);
}

export async function insertRawOutboxEvent(
  db: DbClient,
  input: {
    eventId: string;
    tenantId: string;
    schoolId: string;
    sessionId: string | null;
    aggregateId: string;
    aggregateVersion: number;
    eventType: string;
    payload: Record<string, unknown>;
  },
): Promise<void> {
  assertNoCoreForbiddenAuditPayload(input.payload);
  const payloadJson = JSON.stringify(input.payload);
  if (db.driver === 'sqljs') {
    await db.run(
      `INSERT INTO outbox_event
        (id, event_id, tenant_id, school_id, session_id, aggregate_id, aggregate_version, event_type, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.eventId,
        input.eventId,
        input.tenantId,
        input.schoolId,
        input.sessionId,
        input.aggregateId,
        input.aggregateVersion,
        input.eventType,
        payloadJson,
      ],
    );
    return;
  }
  await db.run(
    `INSERT INTO outbox_event
      (id, event_id, tenant_id, school_id, session_id, aggregate_id, aggregate_version, event_type, payload)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.eventId,
      input.eventId,
      input.tenantId,
      input.schoolId,
      input.sessionId,
      input.aggregateId,
      input.aggregateVersion,
      input.eventType,
      payloadJson,
    ],
  );
}
