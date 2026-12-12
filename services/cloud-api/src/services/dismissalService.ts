import {recordedPickupEligible} from './rf5Eligibility.js';
import {pickupPersonId} from './pickupPersonBinding.js';
import { beginIdempotent, createIdempotentInTx } from './idempotency.js';
import { assertStudentAvailable } from './releaseAvailability.js';
import { assertVisitStateNotTerminal, refuseTerminalVisitInScope } from './terminalVisit.js';
import { v4 as uuidv4 } from 'uuid';
import {
  transitionStudentDismissal,
  type OperatingMode,
  type StudentDismissalState,
  type TransitionContext,
} from '@rideguard/domain';
import type { DbClient } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { ApiError } from '../util/errors.js';
import { assertRequestTextMaxLength } from '../util/textLimits.js';
import { requireRole } from '../auth/actor.js';
import { LIVE_SESSION_READ_ROLES } from '../auth/roles.js';
import { getSessionScoped, hasStaffRole, assertSessionAcceptsLiveWrites } from './sessionService.js';
import { assertVisitNotDisassociated, getVisitScoped } from './visitService.js';
import { guardianEligibility } from './guardianService.js';
import { lockStudentRelease, assertNoReleaseElsewhereToday } from './studentDateRelease.js';
import { insertSuccessAuditEvent } from '../util/auditEvent.js';
import { schoolDateOnly } from '../util/dbTime.js';
import { insertRawAuditEvent, insertRawOutboxEvent, snapshotReturnToClassBefore } from '../util/rawAudit.js';
import {
  assertAssignedClassroomForStaging,
  resolveClassroomReadScope,
} from './classroomAssignmentService.js';
import {
  DISPOSITION_AUDIT_REASONS,
  METHOD_MISMATCH_CODE,
  METHOD_MISMATCH_MESSAGE,
  VEHICLE_OR_RELEASE_FIELD_KEYS,
  dispositionRecordRole,
  isDispositionSourceState,
  readRecordReasonCode,
  readRevertReasonCode,
  requiresAssignedClassroom,
} from '../policy/p2-131-disposition-policy.js';

export interface DismissalRow {
  id: string;
  tenant_id: string;
  school_id: string;
  session_id: string;
  student_id: string;
  visit_id: string | null;
  state: string;
  release_commit_id: string | null;
  version: number;
  /** P2-042 (0013): named staff for a held student. */
  held_responsible_staff_id?: string | null;
  /** P2-050b (0015): 'held' | 'retained'; null when the detail was never recorded. */
  hold_disposition?: string | null;
  hold_reason?: string | null;
  retain_safe_disposition?: string | null;
  retain_responsible_staff_id?: string | null;
  /** P2-131b (0020): bus | walker only when state is dismissed_other_method. */
  other_method?: string | null;
}

const nullableText = (v: unknown): string | null => (v == null ? null : String(v));

/**
 * P2-050b: hold/retain detail for the P2-050c DismissalRow contract. Served only when the
 * stored disposition matches the row's current state (held ⇔ held, retained ⇔
 * dismissed_other_method). Any other row, and any held/retained row recorded before 0015
 * (hold_disposition NULL), carries none of the four fields. Never derived from audit text.
 */
function holdDetail(
  row: DismissalRow,
):
  | { disposition: 'held'; reason: string | null; responsibleStaffId: string | null }
  | {
      disposition: 'retained';
      reason: string | null;
      safeDisposition: string | null;
      responsibleStaffId: string | null;
    }
  | Record<string, never> {
  const disposition = row.hold_disposition == null ? null : String(row.hold_disposition);
  if (disposition === 'held' && row.state === 'held') {
    return {
      disposition: 'held',
      reason: nullableText(row.hold_reason),
      responsibleStaffId: nullableText(row.held_responsible_staff_id),
    };
  }
  if (disposition === 'retained' && row.state === 'dismissed_other_method') {
    return {
      disposition: 'retained',
      reason: nullableText(row.hold_reason),
      safeDisposition: nullableText(row.retain_safe_disposition),
      responsibleStaffId: nullableText(row.retain_responsible_staff_id),
    };
  }
  return {};
}

/**
 * P2-058 (D-4): canonical 8-4-4-4-12 hex uuid text. Checked before any query that compares a
 * client id with a uuid column, so PG/PGlite never attempt the uuid cast (500) and every driver
 * returns the same 422. Hex-only (not RFC version/variant strict) so it accepts every id the uuid
 * column can hold in canonical form.
 */
const UUID_TEXT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Hold's responsible-staff rule (P2-042 A2), shared by hold and retain (P2-050b defect fix):
 * an active membership at this school and tenant that carries a staff role.
 * P2-058 (D-3): the user's app_user row must not be deactivated either (same exclusion P2-050e
 * applies to owners and reviewers).
 */
async function findResponsibleStaffMember(
  db: DbClient,
  actor: ActorContext,
  staffId: string,
): Promise<{ roles_json: unknown } | undefined> {
  return await db.get<{ roles_json: unknown }>(
    `SELECT m.roles_json AS roles_json FROM membership m
     JOIN app_user u ON u.id = m.user_id
     WHERE m.user_id = ? AND m.school_id = ? AND m.tenant_id = ?
       AND m.deactivated_at IS NULL AND u.deactivated_at IS NULL`,
    [staffId, actor.schoolId, actor.tenantId],
  );
}

function responsibleStaffInvalid(): ApiError {
  return new ApiError(
    422,
    'RESPONSIBLE_STAFF_INVALID',
    'responsibleStaffId must be active staff at this school',
  );
}

/**
 * P2-050d: the one responsible-staff check for hold and retain. No active membership at this
 * school/tenant (inactive, other school, unknown) or no staff role → 422 RESPONSIBLE_STAFF_INVALID.
 * P2-058: also a deactivated app_user (D-3) and a non-uuid id (D-4, before the query).
 * Read-only; callers run it before the transaction and again inside it, before any write.
 */
async function assertResponsibleStaff(
  db: DbClient,
  actor: ActorContext,
  staffId: string,
): Promise<void> {
  if (!UUID_TEXT_RE.test(staffId)) {
    throw responsibleStaffInvalid();
  }
  const member = await findResponsibleStaffMember(db, actor, staffId);
  if (!member || !hasStaffRole(member.roles_json)) {
    throw responsibleStaffInvalid();
  }
}

async function insertDismissalAudit(
  db: DbClient,
  actor: ActorContext,
  action: 'hold_dismissal' | 'retain_dismissal',
  dismissalId: string,
  reason: string | null,
  stateVersion: number,
): Promise<void> {
  await insertRawAuditEvent(db, {
    tenantId: actor.tenantId,
    schoolId: actor.schoolId,
    actorId: actor.actorId,
    action,
    entityType: 'student_dismissal',
    entityId: dismissalId,
    reason,
    stateVersion,
  });
}

export type DismissalDto = Awaited<ReturnType<typeof toDto>>;

/** P2-058: the hold/retain detail fields of a DTO built from the written row (see holdDetail). */
type WrittenDetail = DismissalDto & {
  disposition?: 'held' | 'retained';
  reason?: string | null;
  safeDisposition?: string | null;
  responsibleStaffId?: string | null;
};

async function toDto(db: DbClient, row: DismissalRow) {
  const student = await db.get<{ classroom_id: string | null }>(
    `SELECT classroom_id FROM student WHERE id = ? AND school_id = ?`,
    [row.student_id, row.school_id],
  );
  const classroomId = String(student?.classroom_id ?? '').trim();
  return {
    dismissalId: row.id,
    sessionId: row.session_id,
    schoolId: row.school_id,
    studentId: row.student_id,
    visitId: row.visit_id,
    state: row.state,
    releaseCommitId: row.release_commit_id,
    version: Number(row.version),
    /** Existing student.classroom_id. Null when unset — not an assignment. */
    classroomId: classroomId || null,
    ...holdDetail(row),
    otherMethod:
      row.state === 'dismissed_other_method' && (row.other_method === 'bus' || row.other_method === 'walker')
        ? row.other_method
        : null,
  };
}

function buildCtx(
  actor: ActorContext,
  sessionId: string,
  mode: OperatingMode,
  version: number,
  expectedVersion: number,
  idempotencyKey: string,
  extra: Partial<TransitionContext>,
): TransitionContext  {
  return {
    tenantId: actor.tenantId,
    schoolId: actor.schoolId,
    sessionId,
    actorId: actor.actorId,
    expectedVersion,
    currentVersion: version,
    idempotencyKey,
    mode,
    ...extra,
  };
}

export async function getDismissalScoped(
  db: DbClient,
  actor: ActorContext,
  dismissalId: string,
): Promise<DismissalRow>  {
  // NF-19: existing 404 DISMISSAL_NOT_FOUND, before the uuid column read (pg/PGlite 500).
  if (!UUID_TEXT_RE.test(dismissalId)) {
    throw new ApiError(404, 'DISMISSAL_NOT_FOUND', 'Dismissal not found in school scope');
  }
  const row = await db.get<DismissalRow>(
    `SELECT * FROM student_dismissal WHERE id = ? AND school_id = ? AND tenant_id = ?`,
    [dismissalId, actor.schoolId, actor.tenantId],
  );
  if (!row) {
    throw new ApiError(404, 'DISMISSAL_NOT_FOUND', 'Dismissal not found in school scope');
  }
  return row;
}

async function applyTransition(
  db: DbClient,
  actor: ActorContext,
  dismissalId: string,
  command:
    | 'request_staging'
    | 'acknowledge_staging'
    | 'mark_ready'
    | 'authorize_release'
    | 'confirm_handoff'
    | 'hold'
    | 'dismiss_other',
  expectedVersion: number,
  idempotencyKey: string,
  extra: Partial<TransitionContext> = {},
  afterOk?: (row: DismissalRow, nextVersion: number) => void | Promise<void>,
  /** P2-048b: read-only guard re-run inside the write transaction, before any write. */
  guardInTx?: (row: DismissalRow) => Promise<void>,
): Promise<DismissalDto> {
  const row = await getDismissalScoped(db, actor, dismissalId);
  const session = await getSessionScoped(db, actor, String(row.session_id));
  const mode = session.mode as OperatingMode;

  const result = transitionStudentDismissal(
    row.state as StudentDismissalState,
    command,
    buildCtx(
      actor,
      String(row.session_id),
      mode,
      Number(row.version),
      expectedVersion,
      idempotencyKey,
      {
        associatedWithVisit: Boolean(row.visit_id),
        ...extra,
      },
    ),
  );

  if (!result.ok) {
    const status =
      result.code === 'VERSION_CONFLICT'
        ? 409
        : result.code === 'NOT_ASSOCIATED' // P2-086a: stored-state conflict → 409
          ? 409
          : result.code === 'DRIVER_VERIFICATION_REQUIRED' ||
            result.code === 'AUTHORIZATION_INVALID' ||
            result.code === 'RELEASE_HOLD' ||
            result.code === 'NOT_READY' ||
            result.code === 'NOT_AUTHORIZED'
          ? 403
          : 409;
    throw new ApiError(status, result.code, result.message);
  }

  return await db.transaction(async () => {
    const inTx = await getDismissalScoped(db, actor, dismissalId);
    if (guardInTx) await guardInTx(inTx);
    // P2-058 (D-1): compare-and-swap on the pre-checked state and version. Another write that
    // committed between the pre-check and this transaction (handoff, a racing hold/retain) leaves
    // 0 rows; that is a 409 and the throw rolls back the whole transaction, so afterOk (detail
    // write, audit) never runs and the route records no idempotency success.
    const { changes } = await db.run(
      `UPDATE student_dismissal SET state = ?, version = ?
       WHERE id = ? AND school_id = ? AND version = ? AND state = ?`,
      [result.to, result.version, dismissalId, actor.schoolId, expectedVersion, String(row.state)],
    );
    if (changes !== 1) {
      throw dismissalRaceConflict(
        actor,
        await getDismissalScoped(db, actor, dismissalId),
        String(row.state),
        command,
        expectedVersion,
        mode,
        idempotencyKey,
      );
    }
    if (afterOk) await afterOk(inTx, result.version);
    // P2-058: the response is the row this transaction wrote (re-read inside it), never a
    // value forced by the caller.
    return toDto(db, await getDismissalScoped(db, actor, dismissalId));
  });
}

/**
 * P2-058 (D-1): why a guarded dismissal UPDATE wrote 0 rows, decided on the row as re-read
 * inside the same transaction. The state moved to one the domain refuses this command from
 * (INVALID_TRANSITION for hold/retain; NOT_READY/NOT_AUTHORIZED-type refusals for handoff) →
 * 409 INVALID_TRANSITION; otherwise the version moved (same state, or a state that still allows
 * the command) → 409 STALE_VERSION.
 */
function dismissalRaceConflict(
  actor: ActorContext,
  now: DismissalRow,
  preCheckedState: string,
  command: Parameters<typeof transitionStudentDismissal>[1],
  expectedVersion: number,
  mode: OperatingMode,
  idempotencyKey: string,
): ApiError {
  if (String(now.state) !== preCheckedState) {
    const fromNow = transitionStudentDismissal(
      now.state as StudentDismissalState,
      command,
      buildCtx(
        actor,
        String(now.session_id),
        mode,
        Number(now.version),
        Number(now.version),
        idempotencyKey,
        { associatedWithVisit: Boolean(now.visit_id), otherMethod: now.other_method ?? null },
      ),
    );
    if (!fromNow.ok) {
      return new ApiError(
        409,
        'INVALID_TRANSITION',
        `StudentDismissal moved to '${now.state}' before this '${command}' was written`,
      );
    }
  }
  return new ApiError(
    409,
    'STALE_VERSION',
    `expectedVersion ${expectedVersion} does not match version ${Number(now.version)}`,
  );
}

export async function requestStaging(
  db: DbClient,
  actor: ActorContext,
  dismissalId: string,
  expectedVersion: number,
  idempotencyKey: string,
) {
  return await applyTransition(db, actor, dismissalId, 'request_staging', expectedVersion, idempotencyKey);
}

export async function acknowledgeStaging(
  db: DbClient,
  actor: ActorContext,
  dismissalId: string,
  expectedVersion: number,
  idempotencyKey: string,
) {
  const row = await getDismissalScoped(db, actor, dismissalId);
  await assertAssignedClassroomForStaging(db, actor, String(row.student_id));
  return await applyTransition(
    db,
    actor,
    dismissalId,
    'acknowledge_staging',
    expectedVersion,
    idempotencyKey,
  );
}

export async function markReady(
  db: DbClient,
  actor: ActorContext,
  dismissalId: string,
  expectedVersion: number,
  idempotencyKey: string,
) {
  const row = await getDismissalScoped(db, actor, dismissalId);
  await assertAssignedClassroomForStaging(db, actor, String(row.student_id));
  return await applyTransition(db, actor, dismissalId, 'mark_ready', expectedVersion, idempotencyKey);
}

/**
 * P2-086 (R-2, contract P2-086a): real association check (replaces the forced associatedWithVisit=true).
 * Associated only when the visit is in the dismissal's own session and school, carries the student
 * (visit_student), and the dismissal is unbound or bound to this same visit.
 */
async function isAssociatedWithVisit(
  db: DbClient,
  schoolId: string,
  row: { visit_id?: unknown; student_id: unknown; session_id: unknown },
  visitId: string,
): Promise<boolean> {
  if (row.visit_id && String(row.visit_id) !== visitId) return false;
  const hit = await db.get<{ visit_id: string }>(
    `SELECT vs.visit_id FROM visit_student vs
     JOIN vehicle_visit v ON v.id = vs.visit_id
     WHERE vs.visit_id = ? AND vs.student_id = ? AND v.session_id = ? AND v.school_id = ?`,
    [visitId, String(row.student_id), String(row.session_id), schoolId],
  );
  return Boolean(hit);
}

function notAssociated(): never {
  throw new ApiError(409, 'NOT_ASSOCIATED', 'Student is not associated with the active visit');
}
function authorizationInvalid(): never {
  throw new ApiError(403, 'AUTHORIZATION_INVALID', 'No committed release authorization for this dismissal and visit');
}

/**
 * P2-086 (R-1, contract P2-086a): Enhanced handoff requires committed consumption for THIS dismissal:
 * release_reservation with release_commit_id set for the dismissal's session + student and this visit,
 * its delegation consumed by that same commit (same student), and the commit not bound to another
 * dismissal. A commit for a sibling/other student or for another visit never matches. If delegationId
 * is given it must be the consumed delegation. Returns the commit id (reused as the dismissal's
 * releaseCommitId), or null.
 */
async function findCommittedConsumption(
  db: DbClient,
  schoolId: string,
  row: { id: unknown; student_id: unknown; session_id: unknown },
  visitId: string,
  delegationId: string | null | undefined,
): Promise<CommittedConsumption | null> {
  // P2-088: either party type (P2-087 §5). Delegate rows: delegation consumed by THIS commit (P2-086).
  // Guardian rows (S-A): no grant; the reservation's release_commit_id is the consumption.
  const rows = await db.all<{ release_commit_id: string; delegation_id: string | null; guardian_user_id: string | null; creator_user_id: string | null; visit_party_id: string | null; authorization_revision: number }>(
    `SELECT r.release_commit_id, r.delegation_id, r.guardian_user_id, d.creator_user_id, r.visit_party_id, r.authorization_revision
     FROM release_reservation r
     LEFT JOIN delegation d ON d.id = r.delegation_id
     WHERE r.school_id = ? AND r.session_id = ? AND r.student_id = ? AND r.visit_id = ?
       AND r.release_commit_id IS NOT NULL
       AND (
         (r.delegation_id IS NOT NULL AND r.guardian_user_id IS NULL
          AND d.school_id = r.school_id AND d.student_id = r.student_id
          AND d.state = 'consumed' AND d.consumption_release_commit_id = r.release_commit_id)
         OR (r.delegation_id IS NULL AND r.guardian_user_id IS NOT NULL)
       )
     ORDER BY r.created_at, r.id`,
    [schoolId, String(row.session_id), String(row.student_id), visitId],
  );
  const now = new Date();
  for (const r of rows) {
    if (delegationId && String(r.delegation_id ?? '') !== delegationId) continue;
    // P2-088 D3 (NF-2): re-run guardianEligibility for the committed party (guardian, or delegation
    // creator) at handoff. Not eligible → no match → 403 AUTHORIZATION_INVALID. D9: the committed
    // reservation is left as is (no auto-void).
    const partyUser = r.guardian_user_id ? String(r.guardian_user_id) : String(r.creator_user_id ?? '');
    if (!partyUser) continue;
    if ((await guardianEligibility(db, schoolId, partyUser, String(row.student_id), now)) !== 'eligible') continue;
    const commitId = String(r.release_commit_id);
    const other = await db.get<{ id: string }>(
      `SELECT id FROM student_dismissal WHERE release_commit_id = ? AND id <> ?`,
      [commitId, String(row.id)],
    );
    if (!other) {
      return {
        commitId,
        visitPartyId: r.visit_party_id == null ? null : String(r.visit_party_id),
        delegationId: r.delegation_id == null ? null : String(r.delegation_id),
        guardianUserId: r.guardian_user_id == null ? null : String(r.guardian_user_id),
        authorizationRevision: Number(r.authorization_revision),
      };
    }
  }
  return null;
}

/** P2-101 NF-10: the committed consumption a handoff is evaluated against. */
type CommittedConsumption = {
  commitId: string;
  visitPartyId: string | null;
  delegationId: string | null;
  guardianUserId: string | null;
  authorizationRevision: number;
};

function tsMs(value: unknown): number {
  const d = value instanceof Date ? value : new Date(String(value));
  return d.getTime();
}

/**
 * P2-101 NF-10 (spec 03:41 "changed driver, vehicle, or authorization invalidates the old verification
 * context"; INV-04): with a committed consumption, only a driver verification bound to THAT committed
 * party counts — recorded on this visit, at/after the committed party was recorded on the visit (the
 * current visit_party row must name the committed party), and for a delegate party under the committed
 * reservation's authorization revision (guardian path: no grant revision, Q-B). Without a committed
 * consumption the visit-level check is unchanged (the handoff then fails AUTHORIZATION_INVALID in the
 * same order as before). P2-123b/NF-14 also matches person_ref to the server-recorded guardian
 * or actual delegate grant; a creator guardian can never stand in for a delegate.
 */
async function boundDriverVerification(
  db: DbClient,
  row: { id: unknown; student_id: unknown },
  visitId: string,
  verificationId: string | null | undefined,
  commit: CommittedConsumption | null,
): Promise<boolean> {
  // NF-19: a malformed verificationId is treated as no bound verification (existing
  // 403 DRIVER_VERIFICATION_REQUIRED), not a uuid-column 500 on pg/PGlite.
  const vers = verificationId
    ? (typeof verificationId === 'string' && UUID_TEXT_RE.test(verificationId)
        ? await db.all<{ id: string; person_ref:string; authorization_revision: number; recorded_at: unknown }>(
            `SELECT id, person_ref, authorization_revision, recorded_at FROM driver_verification WHERE id = ? AND visit_id = ?`,
            [verificationId, visitId],
          )
        : [])
    : await db.all<{ id: string; person_ref:string; authorization_revision: number; recorded_at: unknown }>(
        `SELECT id, person_ref, authorization_revision, recorded_at FROM driver_verification WHERE visit_id = ?`,
        [visitId],
      );
  // Explicit per-dismissal invalidation avoids millisecond timestamp ties reviving old evidence.
  // Audit history is immutable and written atomically with the return; other children are not invalidated.
  const returns=await db.all<{after_state:unknown}>(`SELECT after_state FROM audit_event WHERE entity_type = 'student_dismissal' AND entity_id = ? AND action = 'dismissal_return_to_class'`,[String(row.id)]);
  const invalidated=new Set<string>();
  for(const audit of returns){
    try { const state=(typeof audit.after_state==='string'?JSON.parse(audit.after_state):audit.after_state) as {invalidatedVerificationIds?:unknown}|null;
      if(Array.isArray(state?.invalidatedVerificationIds)) for(const id of state.invalidatedVerificationIds) invalidated.add(String(id));
    } catch { return false; }
  }
  const usable=vers.filter(v=>!invalidated.has(String(v.id)));
  if (usable.length === 0) return false;

  const party = await db.get<{ id: string; guardian_user_id: string | null; delegation_id: string | null; recorded_at: unknown }>(
    `SELECT id, guardian_user_id, delegation_id, recorded_at FROM visit_party WHERE visit_id = ? AND student_id = ?`,
    [visitId, String(row.student_id)],
  );
  const personId=pickupPersonId(party ?? null);
  if(personId==null) return false;
  let partySince: number | null = null;
  if (party) {
    const names = !commit ? true : commit.guardianUserId
      ? String(party.guardian_user_id ?? '') === commit.guardianUserId
      : String(party.delegation_id ?? '') === String(commit.delegationId ?? '');
    if (!names) return false;
    if (commit?.visitPartyId && String(party.id) !== commit.visitPartyId) return false;
    partySince = tsMs(party.recorded_at);
  } else if (commit?.guardianUserId || commit?.visitPartyId) {
    return false; // guardian commits and bound commits always have their recorded party
  }
  return usable.some((v) => {
    if (String(v.person_ref) !== personId) return false;
    if (partySince != null && !(tsMs(v.recorded_at) >= partySince)) return false;
    if (commit?.delegationId && Number(v.authorization_revision) !== commit.authorizationRevision) return false;
    return true;
  });
}

export async function authorizeRelease(
  db: DbClient,
  actor: ActorContext,
  dismissalId: string,
  body: {
    expectedVersion: number;
    visitId: string;
    verificationId?: string | null;
    delegationId?: string | null;
  },
  idempotencyKey: string,
) {
  // Order (P2-086a): scope/role, NOT_FOUND, NOT_ASSOCIATED 409, VISIT_DISASSOCIATED 409, 403s, version.
  const row = await getDismissalScoped(db, actor, dismissalId);
  // P2-131a6 NF-33 / P2-131a8 (INV-TERMINAL-VISIT-NO-AUTH, every mode): the body visit is found in this
  // school and session and is terminal -> 409 INVALID_TRANSITION before STUDENT_UNAVAILABLE / NOT_ASSOCIATED. Silent
  // otherwise, so the existing order is unchanged. Re-checked in the write tx.
  await refuseTerminalVisitInScope(db, actor.schoolId, body.visitId, { sessionId: String(row.session_id) });
  await assertStudentAvailable(db,actor.schoolId,String(row.session_id),String(row.student_id));
  const visit = await getVisitScoped(db, actor, body.visitId);
  const canonicalVisitId = String(visit.id);

  // P2-086 (R-2): replaces VISIT_MISMATCH at handoff; no forced association.
  const associatedWithVisit = await isAssociatedWithVisit(db, actor.schoolId, row, body.visitId);
  if (!associatedWithVisit) notAssociated();
  // P2-048b: a disassociated visit cannot be handed off. Fail fast here; re-checked in the tx.
  await assertVisitNotDisassociated(db, actor.schoolId, body.visitId);

  const session = await getSessionScoped(db, actor, String(row.session_id));
  const mode = session.mode as OperatingMode;

  let driverVerified = false;
  let authorizationValid = mode === 'STANDARD' && await recordedPickupEligible(db,actor.schoolId,body.visitId,String(row.student_id));
  // C1: ready-party authorization guards precede version, as in Enhanced; held/not-ready keeps its transition refusal.
  if(mode === 'STANDARD' && row.state === 'ready_for_pickup' && !authorizationValid)authorizationInvalid();
  let enhancedCommitId: string | null = null;

  if (mode === 'ENHANCED_SECURITY') {
    const auth = await db.get<{ id: string }>(
      `SELECT id FROM authorized_driver
       WHERE student_id = ? AND school_id = ? AND status = 'active' LIMIT 1`,
      [row.student_id, actor.schoolId],
    );
    // P2-086 (R-1): committed consumption for this dismissal/student/visit (spec 05:17, 18:23, ADR-008).
    const commit = await findCommittedConsumption(db, actor.schoolId, row, body.visitId, body.delegationId);
    enhancedCommitId = commit?.commitId ?? null;
    // P2-101 NF-10: the verification must be bound to the committed party context.
    driverVerified = await boundDriverVerification(db, row, body.visitId, body.verificationId, commit);
    authorizationValid = Boolean(auth) && enhancedCommitId != null;
    // Order unchanged (P2-086a / P2-097b): DRIVER_VERIFICATION_REQUIRED before AUTHORIZATION_INVALID.
    if (!driverVerified) {
      throw new ApiError(403, 'DRIVER_VERIFICATION_REQUIRED', 'Enhanced Security requires driver verification');
    }
    if (!authorizationValid) authorizationInvalid();
  }

  const releaseCommitId = enhancedCommitId ?? uuidv4();

  return await applyTransition(
    db,
    actor,
    dismissalId,
    'authorize_release',
    body.expectedVersion,
    idempotencyKey,
    {
      associatedWithVisit, // P2-086 (R-2): real check result; re-proven in guardInTx
      driverVerified,
      authorizationValid,
    },
    async (current, nextVersion) => {
      const detail = await db.run(
        `UPDATE student_dismissal SET visit_id = ?, release_commit_id = ? WHERE id = ?`,
        [canonicalVisitId, releaseCommitId, current.id],
      );
      if (Number(detail.changes) !== 1) {
        throw new ApiError(409, 'STALE_VERSION', 'Dismissal detail could not be written');
      }
      const after = await getDismissalScoped(db, actor, String(current.id));
      const sess = await getSessionScoped(db, actor, String(after.session_id));
      await insertSuccessAuditEvent(db, {
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'dismissal.release_authorized',
        entityType: 'student_dismissal',
        entityId: String(current.id),
        reason: 'handoff_authorized',
        stateVersion: nextVersion,
        sessionId: String(after.session_id),
        beforeState: { state: String(current.state), version: Number(current.version) },
        afterState: {
          state: String(after.state),
          version: Number(after.version),
          studentId: String(after.student_id),
          visitId: String(after.visit_id),
          releaseCommitId: String(after.release_commit_id),
          mode: sess.mode,
          actorRole: String(actor.roles[0] ?? ''),
        },
      });
    },
    async (inTx) => {
      // P2-115b: serialize this student's release writes before any guard read.
      await lockStudentRelease(db, actor.schoolId, String(inTx.student_id));
      // P2-131a8: every mode.
      {
        const v = await db.get<{ state: string }>(`SELECT state FROM vehicle_visit WHERE id = ? AND school_id = ?`, [canonicalVisitId, actor.schoolId]);
        if (v) assertVisitStateNotTerminal(v.state);
      }
      await assertStudentAvailable(db,actor.schoolId,String(inTx.session_id),String(inTx.student_id));
      if (!(await isAssociatedWithVisit(db, actor.schoolId, inTx, body.visitId))) notAssociated();
      await assertVisitNotDisassociated(db, actor.schoolId, body.visitId);
      if(mode === 'STANDARD' && !await recordedPickupEligible(db,actor.schoolId,body.visitId,String(inTx.student_id))) authorizationInvalid();
      if (mode === 'ENHANCED_SECURITY') {
        const c = await findCommittedConsumption(db, actor.schoolId, inTx, body.visitId, body.delegationId);
        // P2-101 NF-10: re-prove the bound verification in the write transaction (same order).
        if (!(await boundDriverVerification(db, inTx, body.visitId, body.verificationId, c))) {
          throw new ApiError(403, 'DRIVER_VERIFICATION_REQUIRED', 'Enhanced Security requires driver verification');
        }
        if (c == null || c.commitId !== releaseCommitId) authorizationInvalid();
      }
      // P2-115b: no second release for this student on this school date in another session (any mode).
      await assertNoReleaseElsewhereToday(db, 'handoff', actor.schoolId, String(inTx.session_id), String(inTx.student_id));
    },
  );
}

export async function confirmPhysicalHandoff(
  db: DbClient,
  actor: ActorContext,
  dismissalId: string,
  body: { expectedVersion: number; releaseCommitId: string },
  idempotencyKey: string,
) {
  const row = await getDismissalScoped(db, actor, dismissalId);
  // P2-131a6 NF-33 / P2-131a8 / P2-131a10 §17.3 (every mode): the visit the row is bound to is found and
  // terminal -> 409 INVALID_TRANSITION before STUDENT_UNAVAILABLE, whether or not releaseCommitId matches and
  // whether or not the row has a commit. Silent otherwise (existing order). Re-checked in tx.
  if (row.visit_id) {
    await refuseTerminalVisitInScope(db, actor.schoolId, String(row.visit_id), { sessionId: String(row.session_id) });
  }
  await assertStudentAvailable(db,actor.schoolId,String(row.session_id),String(row.student_id));
  if (!row.release_commit_id || String(row.release_commit_id) !== body.releaseCommitId) {
    throw new ApiError(
      409,
      'RELEASE_COMMIT_MISMATCH',
      'releaseCommitId does not match authorized release',
    );
  }

  // P2-059a: reject a disassociated visit; writes nothing (no auto-hold).
  const visitId = row.visit_id == null ? null : String(row.visit_id);
  if (visitId) {
    await assertVisitNotDisassociated(db, actor.schoolId, visitId);
  }

  return await applyTransition(
    db,
    actor,
    dismissalId,
    'confirm_handoff',
    body.expectedVersion,
    idempotencyKey,
    { associatedWithVisit: Boolean(row.visit_id) },
    async (current, nextVersion) => {
      const after = await getDismissalScoped(db, actor, String(current.id));
      const sess = await getSessionScoped(db, actor, String(after.session_id));
      await insertSuccessAuditEvent(db, {
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'dismissal.physical_handoff_confirmed',
        entityType: 'student_dismissal',
        entityId: String(current.id),
        reason: 'physical_handoff_confirmed',
        stateVersion: nextVersion,
        sessionId: String(after.session_id),
        beforeState: { state: String(current.state), version: Number(current.version) },
        afterState: {
          state: String(after.state),
          version: Number(after.version),
          studentId: String(after.student_id),
          visitId: after.visit_id == null ? null : String(after.visit_id),
          releaseCommitId: String(after.release_commit_id),
          mode: sess.mode,
          actorRole: String(actor.roles[0] ?? ''),
        },
      });
    },
    async (inTx) => {
      const vid = inTx.visit_id == null ? null : String(inTx.visit_id);
      if (vid) await assertVisitNotDisassociated(db, actor.schoolId, vid);
      // P2-115b: confirm-physical writes handed_over; refuse a second handed_over for this student and date.
      await lockStudentRelease(db, actor.schoolId, String(inTx.student_id));
      if (vid) await refuseTerminalVisitInScope(db, actor.schoolId, vid, { sessionId: String(inTx.session_id) });
      await assertStudentAvailable(db,actor.schoolId,String(inTx.session_id),String(inTx.student_id));
      await assertNoReleaseElsewhereToday(db, 'confirm', actor.schoolId, String(inTx.session_id), String(inTx.student_id));
      const session=await getSessionScoped(db,actor,String(inTx.session_id));
      if(!vid || !await recordedPickupEligible(db,actor.schoolId,vid,String(inTx.student_id),session.mode==='ENHANCED_SECURITY'))authorizationInvalid();
    },
  );
}

export async function listDismissals(
  db: DbClient,
  actor: ActorContext,
  sessionId: string,
  requestedClassroomId?: string | null,
) {
  // P2-058 (D-2): defense in depth, same live-read gate as the route, snapshot and SSE services.
  // This list carries hold/retain reason, responsible staff and safe disposition.
  requireRole(actor, LIVE_SESSION_READ_ROLES);
  await getSessionScoped(db, actor, sessionId);
  const scope = await resolveClassroomReadScope(db, actor, requestedClassroomId);
  if (scope.mode === 'none') return [];
  const params: (string | number | null)[] = [sessionId, actor.schoolId];
  let sql = `SELECT d.* FROM student_dismissal d
    JOIN student s ON s.id = d.student_id
    WHERE d.session_id = ? AND d.school_id = ?`;
  if (scope.mode === 'assigned') {
    sql += ` AND s.classroom_id = ?`;
    params.push(scope.classroomId);
  }
  const rows = await db.all<DismissalRow>(sql, params);
  return Promise.all(rows.map((row) => toDto(db, row)));
}

export async function holdDismissal(
  db: DbClient,
  actor: ActorContext,
  dismissalId: string,
  body: { expectedVersion: number; reason?: string; responsibleStaffId?: string },
  idempotencyKey: string,
) {
  // P2-042 A2: optional named responsible staff for the held student. Stored on the
  // dismissal row (held_responsible_staff_id) and checked again at session close.
  // Naming staff does not change who may hold, and does not release or collect.
  let responsibleStaffId: string | null = null;
  if (body.responsibleStaffId != null) {
    // P2-061b: a non-string id (number, object, array, boolean) is 422 RESPONSIBLE_STAFF_INVALID,
    // same as retain, before any read or write. An empty/blank string stays 422 VALIDATION.
    if (typeof body.responsibleStaffId !== 'string') {
      throw responsibleStaffInvalid();
    }
    if (!body.responsibleStaffId.trim()) {
      throw new ApiError(422, 'VALIDATION', 'responsibleStaffId must be a non-empty string');
    }
    const staffId = body.responsibleStaffId.trim();
    await assertResponsibleStaff(db, actor, staffId);
    responsibleStaffId = staffId;
  }
  // P2-061 (NEW-5): hold reason must be a string when present (was unchecked).
  if (body.reason != null && typeof body.reason !== 'string') {
    throw new ApiError(422, 'VALIDATION', 'reason must be a string');
  }
  if (body.reason != null && body.reason !== '') {
    assertRequestTextMaxLength(body.reason, 'reason');
  }
  const auditReason = body.reason ?? null;
  const dto: WrittenDetail = await applyTransition(
    db,
    actor,
    dismissalId,
    'hold',
    body.expectedVersion,
    idempotencyKey,
    {},
    // P2-050b: persist the hold detail in the same transaction as the state change. reason is
    // stored exactly as hold already accepts it (no new validation, no custody narrative).
    // A fresh hold clears any retain detail and any staff left from an earlier hold.
    // P2-050d: the audit row is written in this same transaction (after the state change, before
    // the detail write), so any failure rolls back state, version, detail and audit together.
    async (current, nextVersion) => {
      await insertDismissalAudit(db, actor, 'hold_dismissal', dismissalId, auditReason, nextVersion);
      await db.run(
        `UPDATE student_dismissal
           SET held_responsible_staff_id = ?, hold_disposition = 'held', hold_reason = ?,
               retain_safe_disposition = NULL, retain_responsible_staff_id = NULL
         WHERE id = ? AND school_id = ?`,
        [responsibleStaffId, auditReason, current.id, actor.schoolId],
      );
    },
    // P2-058 (D-3): re-check the named staff inside the transaction (deactivation in the window).
    responsibleStaffId == null
      ? undefined
      : async () => {
          await assertResponsibleStaff(db, actor, responsibleStaffId!);
        },
  );
  // P2-058 (D-1): every field comes from the row this transaction wrote (toDto/holdDetail, re-read
  // inside the transaction); nothing is forced from the request any more.
  return {
    ...dto,
    disposition: dto.disposition,
    reason: dto.reason,
    responsibleStaffId: dto.responsibleStaffId,
  };
}

/**
 * Retain: remove student from planned car pickup with an explicit safe disposition.
 * Uses domain dismiss_other → dismissed_other_method (not handed_over / collected).
 */
export async function retainDismissal(
  db: DbClient,
  actor: ActorContext,
  dismissalId: string,
  body: {
    expectedVersion: number;
    reason: string;
    responsibleStaffId: string;
    safeDisposition: string;
  },
  idempotencyKey: string,
) {
  // P2-061 (NEW-5 / D-4): type-check before any .trim(). A non-string responsibleStaffId
  // (number, object, array, boolean) is 422 RESPONSIBLE_STAFF_INVALID, a non-string reason or
  // safeDisposition is 422 VALIDATION; both before any read or write (was 500 INTERNAL).
  const b = body as unknown as Record<string, unknown>;
  if (b.responsibleStaffId != null && typeof b.responsibleStaffId !== 'string') {
    throw responsibleStaffInvalid();
  }
  if (b.reason != null && typeof b.reason !== 'string') {
    throw new ApiError(422, 'VALIDATION', 'reason must be a string');
  }
  if (b.safeDisposition != null && typeof b.safeDisposition !== 'string') {
    throw new ApiError(422, 'VALIDATION', 'safeDisposition must be a string');
  }
  if (!body.reason?.trim()) {
    throw new ApiError(400, 'REASON_REQUIRED', 'reason is required to retain a student');
  }
  if (!body.responsibleStaffId?.trim()) {
    throw new ApiError(
      400,
      'RESPONSIBLE_STAFF_REQUIRED',
      'responsibleStaffId is required to retain a student',
    );
  }
  if (!body.safeDisposition?.trim()) {
    throw new ApiError(
      400,
      'SAFE_DISPOSITION_REQUIRED',
      'safeDisposition is required to retain a student',
    );
  }
  assertRequestTextMaxLength(body.reason, 'reason');
  assertRequestTextMaxLength(body.safeDisposition, 'safeDisposition');

  // P2-050d: hold's exact responsible-staff check. Inactive, other-school, unknown or non-staff
  // → 422 RESPONSIBLE_STAFF_INVALID (was 403 CROSS_SCHOOL_DENIED for no active membership).
  // Checked before any write, against the same id retain stores.
  await assertResponsibleStaff(db, actor, body.responsibleStaffId);

  const auditReason = `${body.reason} | disposition=${body.safeDisposition} | staff=${body.responsibleStaffId}`;

  const dto: WrittenDetail = await applyTransition(
    db,
    actor,
    dismissalId,
    'dismiss_other',
    body.expectedVersion,
    idempotencyKey,
    {},
    // P2-050b: persist the retain detail in the same transaction as the state change, exactly
    // as retain already accepts it. held_responsible_staff_id is left as the hold recorded it.
    // P2-050d: the audit row is written in this same transaction, before the detail write.
    async (current, nextVersion) => {
      await insertDismissalAudit(db, actor, 'retain_dismissal', dismissalId, auditReason, nextVersion);
      await db.run(
        `UPDATE student_dismissal
           SET hold_disposition = 'retained', hold_reason = ?, retain_safe_disposition = ?,
               retain_responsible_staff_id = ?
         WHERE id = ? AND school_id = ?`,
        [body.reason, body.safeDisposition, body.responsibleStaffId, current.id, actor.schoolId],
      );
    },
    // P2-058 (D-3): re-check the responsible staff inside the transaction.
    async () => {
      await assertResponsibleStaff(db, actor, body.responsibleStaffId);
    },
  );
  // P2-058 (D-1): every field comes from the row this transaction wrote, not from the request.
  return {
    ...dto,
    disposition: dto.disposition,
    reason: dto.reason,
    responsibleStaffId: dto.responsibleStaffId,
    safeDisposition: dto.safeDisposition,
  };
}

/** Item15: invalidate electronic permission only; physical handoff is terminal forever. */
export async function returnToClass(db:DbClient,actor:ActorContext,dismissalId:string,raw:unknown,idempotencyKey:string){
 requireRole(actor,['classroom_staff','pickup_staff']);
 const b=raw as {expectedVersion?:number;reason?:string;responsibleStaffId?:string}|null;
 if(!b || typeof b!=='object' || Array.isArray(b) || Object.keys(b).some(k=>!['expectedVersion','reason','responsibleStaffId'].includes(k))) throw new ApiError(422,'VALIDATION','Invalid return-to-class body');
 if(!Number.isInteger(b.expectedVersion) || Number(b.expectedVersion)<1) throw new ApiError(422,'VALIDATION','expectedVersion must be a positive integer');
 if(typeof b.reason!=='string'||!b.reason.trim()) throw new ApiError(422,'REASON_REQUIRED','reason is required');
 assertRequestTextMaxLength(b.reason,'reason');
 if(typeof b.responsibleStaffId!=='string'||!b.responsibleStaffId.trim()) throw new ApiError(422,'RESPONSIBLE_STAFF_REQUIRED','responsibleStaffId is required');
 const pre=await getDismissalScoped(db,actor,dismissalId);
 const idem={actorId:actor.actorId,route:'POST /v1/dismissals/:dismissalId/return-to-class',target:dismissalId,key:idempotencyKey,requestBody:raw};
 const preflight=async()=>{
  await lockStudentRelease(db,actor.schoolId,String(pre.student_id));
  const row=await getDismissalScoped(db,actor,dismissalId);
  if(row.state==='handed_over') throw new ApiError(409,'HANDOFF_ALREADY_CONFIRMED','Physical handoff already recorded');
  if(!actor.roles.includes('pickup_staff')) await assertAssignedClassroomForStaging(db,actor,String(row.student_id));
  await assertResponsibleStaff(db,actor,b.responsibleStaffId!);
  return row;
 };
 const early=await beginIdempotent(db,idem);
 if(early){
  return db.transaction(async()=>{
   await preflight();
   return early.body;
  });
 }
 const done=await createIdempotentInTx(db,{...idem,status:200},async()=>{
  const row=await preflight();
  if(row.state!=='release_authorized') throw new ApiError(409,'INVALID_TRANSITION','Only electronic release authorization can be returned to class');
  const session=await getSessionScoped(db,actor,String(row.session_id));
  const tr=transitionStudentDismissal(row.state as StudentDismissalState,'return_to_classroom',buildCtx(actor,String(row.session_id),session.mode as OperatingMode,Number(row.version),Number(b.expectedVersion),idempotencyKey,{}));
  if(!tr.ok) throw new ApiError(409,tr.code,tr.message);
  const run=await db.run(`UPDATE student_dismissal SET state = ?, version = ?, release_commit_id = NULL WHERE id = ? AND school_id = ? AND version = ? AND state = 'release_authorized'`,[tr.to,tr.version,row.id,actor.schoolId,Number(b.expectedVersion)]);
  if(run.changes!==1) throw new ApiError(409,'STALE_VERSION','Dismissal changed before return to class');
  const now=new Date().toISOString();
  // Keep original commit permanently in the additive history columns; never change the grant's consumed history.
  await db.run(`UPDATE release_reservation SET invalidated_release_commit_id = release_commit_id, invalidated_at = ?, release_commit_id = NULL, expires_at = ? WHERE school_id = ? AND session_id = ? AND student_id = ? AND visit_id = ? AND invalidated_at IS NULL`,[now,now,actor.schoolId,row.session_id,row.student_id,row.visit_id]);
  await db.run(`UPDATE visit_party SET recorded_at = ? WHERE visit_id = ? AND student_id = ?`,[now,row.visit_id,row.student_id]);
  const invalidatedVerificationIds=(await db.all<{id:string}>(`SELECT id FROM driver_verification WHERE visit_id = ?`,[row.visit_id])).map(v=>String(v.id));
  await insertRawAuditEvent(db, {
    tenantId: actor.tenantId,
    schoolId: actor.schoolId,
    actorId: actor.actorId,
    action: 'dismissal_return_to_class',
    entityType: 'student_dismissal',
    entityId: String(row.id),
    reason: b.reason!,
    stateVersion: tr.version,
    beforeState: snapshotReturnToClassBefore(row as unknown as Record<string, unknown>),
    afterState: {
      state: tr.to,
      releaseCommitId: null,
      responsibleStaffId: b.responsibleStaffId,
      invalidatedVerificationIds,
    },
    sessionId: row.session_id,
    recordedAt: now,
  });
  return {dismissalId:String(row.id),state:tr.to,releasePermissionInvalidated:true,responsibleStaffId:b.responsibleStaffId,reason:b.reason};
 },(created)=>created);
 return done.body;
}

const DISPOSITION_EFFECT_FLAGS = {
  releasesStudent: false,
  clearsHolds: false,
  resolvesCases: false,
  grantsGuardianAuthority: false,
  writesSignalState: false,
} as const;

function asJsonObject(raw: unknown, label: string): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError(422, 'VALIDATION', `${label} body must be a JSON object`);
  }
  return raw as Record<string, unknown>;
}

function requirePositiveInt(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new ApiError(422, 'VALIDATION', `${field} must be a positive integer`);
  }
  return value;
}

function rejectUnknownAndVehicleKeys(body: Record<string, unknown>, allowed: Set<string>): void {
  for (const key of Object.keys(body)) {
    if (allowed.has(key)) continue;
    if ((VEHICLE_OR_RELEASE_FIELD_KEYS as readonly string[]).includes(key)) {
      throw new ApiError(422, 'VALIDATION', 'vehicle fields present');
    }
    throw new ApiError(422, 'VALIDATION', `Unexpected field ${key}`);
  }
}

async function assertLivePlanMatchesMethod(
  db: DbClient,
  actor: ActorContext,
  session: { school_date: unknown },
  studentId: string,
  method: 'bus' | 'walker',
  visitId: string | null,
): Promise<void> {
  if (visitId != null) {
    throw new ApiError(409, METHOD_MISMATCH_CODE, METHOD_MISMATCH_MESSAGE);
  }
  const plan = await db.get<{ method: string }>(
    `SELECT method FROM pickup_plan WHERE school_id = ? AND student_id = ? AND plan_date = ?`,
    [actor.schoolId, studentId, schoolDateOnly(session.school_date)],
  );
  if (!plan || String(plan.method) !== method) {
    throw new ApiError(409, METHOD_MISMATCH_CODE, METHOD_MISMATCH_MESSAGE);
  }
}

async function assertDispositionPreconditions(
  db: DbClient,
  actor: ActorContext,
  row: DismissalRow,
  expectedVersion: number,
  kind: 'absent' | 'bus' | 'walker',
): Promise<{ session: Awaited<ReturnType<typeof getSessionScoped>> }> {
  if (requiresAssignedClassroom(actor.roles)) {
    await assertAssignedClassroomForStaging(db, actor, String(row.student_id));
  }
  const session = await getSessionScoped(db, actor, String(row.session_id));
  assertSessionAcceptsLiveWrites(session);
  if (Number(row.version) !== expectedVersion) {
    throw new ApiError(
      409,
      'VERSION_CONFLICT',
      `expected version ${expectedVersion} but aggregate is at ${row.version}`,
    );
  }
  if (!isDispositionSourceState(String(row.state))) {
    throw new ApiError(
      409,
      'INVALID_TRANSITION',
      String(row.state) === 'held'
        ? 'Held students cannot be recorded absent, bus, or walker; retain is the only exit from held'
        : `Cannot record ${kind} from state ${row.state}`,
    );
  }
  if (kind !== 'absent') {
    await assertLivePlanMatchesMethod(db, actor, session, String(row.student_id), kind, row.visit_id ?? null);
  }
  return { session };
}

/**
 * P2-131b: classroom_staff records a student as absent (expected|staging_requested → absent).
 * Never a release; blocks car pickup via STUDENT_UNAVAILABLE. No reason field.
 */
export async function markAbsent(
  db: DbClient,
  actor: ActorContext,
  dismissalId: string,
  raw: unknown,
  idempotencyKey: string,
): Promise<DismissalDto> {
  dismissalId = canonicalUuidPathId(dismissalId); // P2-131a8 NF-30: canonical lower-case idempotency target
  const route = 'POST /v1/dismissals/:dismissalId/mark-absent';
  const idem = {
    actorId: actor.actorId,
    route,
    target: dismissalId,
    key: idempotencyKey,
    requestBody: raw,
  };
  const early = await beginIdempotent(db, idem);
  if (early) {
    if (requiresAssignedClassroom(actor.roles)) {
      await db.transaction(async () => {
        const row = await getDismissalScoped(db, actor, dismissalId);
        await assertAssignedClassroomForStaging(db, actor, String(row.student_id));
      });
    }
    return early.body as DismissalDto;
  }
  const body = asJsonObject(raw, 'mark-absent');
  rejectUnknownAndVehicleKeys(body, new Set(['expectedVersion', 'reasonCode']));
  const expectedVersion = requirePositiveInt(body.expectedVersion, 'expectedVersion');
  const staffReasonCode = readRecordReasonCode(body, actor.roles);
  const recordRole = dispositionRecordRole(actor.roles) ?? 'classroom_staff';
  const pre = await getDismissalScoped(db, actor, dismissalId);
  await assertDispositionPreconditions(db, actor, pre, expectedVersion, 'absent');
  const done = await createIdempotentInTx(
    db,
    { ...idem, status: 200 },
    async () => {
      await lockStudentRelease(db, actor.schoolId, String(pre.student_id));
      const row = await getDismissalScoped(db, actor, dismissalId);
      const { session } = await assertDispositionPreconditions(db, actor, row, expectedVersion, 'absent');
      const tr = transitionStudentDismissal(
        row.state as StudentDismissalState,
        'mark_absent',
        buildCtx(
          actor,
          String(row.session_id),
          session.mode as OperatingMode,
          Number(row.version),
          expectedVersion,
          idempotencyKey,
          {},
        ),
      );
      if (!tr.ok) throw new ApiError(409, tr.code, tr.message);
      const run = await db.run(
        `UPDATE student_dismissal SET state = ?, version = ?
         WHERE id = ? AND school_id = ? AND version = ? AND state = ?`,
        [tr.to, tr.version, row.id, actor.schoolId, expectedVersion, String(row.state)],
      );
      if (run.changes !== 1) {
        throw dismissalRaceConflict(
          actor,
          await getDismissalScoped(db, actor, dismissalId),
          String(row.state),
          'mark_absent',
          expectedVersion,
          session.mode as OperatingMode,
          idempotencyKey,
        );
      }
      const written = await getDismissalScoped(db, actor, dismissalId);
      const occurredAt = new Date().toISOString();
      const auditId = uuidv4();
      await insertRawAuditEvent(db, {
        id: auditId,
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'dismissal.marked_absent',
        entityType: 'student_dismissal',
        entityId: String(row.id),
        reason: DISPOSITION_AUDIT_REASONS.absent,
        stateVersion: tr.version,
        sessionId: String(row.session_id),
        recordedAt: occurredAt,
        beforeState: { state: String(row.state), version: Number(row.version) },
        afterState: {
          state: tr.to,
          version: tr.version,
          studentId: String(row.student_id),
          visitId: written.visit_id,
          actorRole: recordRole,
          ...(staffReasonCode ? { staffReasonCode } : {}),
        },
      });
      await insertRawOutboxEvent(db, {
        eventId: uuidv4(),
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        sessionId: String(row.session_id),
        aggregateId: String(row.id),
        aggregateVersion: tr.version,
        eventType: 'dismissal.marked_absent',
        payload: {
          sessionId: String(row.session_id),
          schoolId: actor.schoolId,
          tenantId: actor.tenantId,
          actorId: actor.actorId,
          actorRole: recordRole,
          auditId,
          expectedVersion,
          version: tr.version,
          occurredAt,
          dismissalId: String(row.id),
          studentId: String(row.student_id),
          visitId: written.visit_id,
          ...(staffReasonCode ? { staffReasonCode } : {}),
          fromState: String(row.state),
          toState: 'absent',
          reasonCode: DISPOSITION_AUDIT_REASONS.absent,
          ...DISPOSITION_EFFECT_FLAGS,
        },
      });
      return await toDto(db, written);
    },
    (created) => created,
  );
  return done.body as DismissalDto;
}

/**
 * P2-131b: classroom_staff records bus|walker (expected|staging_requested → dismissed_other_method).
 * Q3 fail-closed: 409 METHOD_MISMATCH when the live plan is missing or differs, or visit_id is set.
 */
export async function dismissOtherMethod(
  db: DbClient,
  actor: ActorContext,
  dismissalId: string,
  raw: unknown,
  idempotencyKey: string,
): Promise<DismissalDto> {
  dismissalId = canonicalUuidPathId(dismissalId); // P2-131a8 NF-30: canonical lower-case idempotency target
  const route = 'POST /v1/dismissals/:dismissalId/dismiss-other-method';
  const idem = {
    actorId: actor.actorId,
    route,
    target: dismissalId,
    key: idempotencyKey,
    requestBody: raw,
  };
  const early = await beginIdempotent(db, idem);
  if (early) {
    if (requiresAssignedClassroom(actor.roles)) {
      await db.transaction(async () => {
        const row = await getDismissalScoped(db, actor, dismissalId);
        await assertAssignedClassroomForStaging(db, actor, String(row.student_id));
      });
    }
    return early.body as DismissalDto;
  }
  const body = asJsonObject(raw, 'dismiss-other-method');
  rejectUnknownAndVehicleKeys(body, new Set(['expectedVersion', 'method', 'reasonCode']));
  const expectedVersion = requirePositiveInt(body.expectedVersion, 'expectedVersion');
  const staffReasonCode = readRecordReasonCode(body, actor.roles);
  const recordRole = dispositionRecordRole(actor.roles) ?? 'classroom_staff';
  if (body.method !== 'bus' && body.method !== 'walker') {
    throw new ApiError(422, 'VALIDATION', 'method must be bus or walker');
  }
  const method = body.method;
  const pre = await getDismissalScoped(db, actor, dismissalId);
  await assertDispositionPreconditions(db, actor, pre, expectedVersion, method);
  const done = await createIdempotentInTx(
    db,
    { ...idem, status: 200 },
    async () => {
      await lockStudentRelease(db, actor.schoolId, String(pre.student_id));
      const row = await getDismissalScoped(db, actor, dismissalId);
      const { session } = await assertDispositionPreconditions(db, actor, row, expectedVersion, method);
      const tr = transitionStudentDismissal(
        row.state as StudentDismissalState,
        'dismiss_other',
        buildCtx(
          actor,
          String(row.session_id),
          session.mode as OperatingMode,
          Number(row.version),
          expectedVersion,
          idempotencyKey,
          {},
        ),
      );
      if (!tr.ok) throw new ApiError(409, tr.code, tr.message);
      const run = await db.run(
        `UPDATE student_dismissal SET state = ?, other_method = ?, version = ?
         WHERE id = ? AND school_id = ? AND version = ? AND state = ? AND visit_id IS NULL`,
        [tr.to, method, tr.version, row.id, actor.schoolId, expectedVersion, String(row.state)],
      );
      if (run.changes !== 1) {
        const now = await getDismissalScoped(db, actor, dismissalId);
        if (now.visit_id != null) {
          throw new ApiError(409, METHOD_MISMATCH_CODE, METHOD_MISMATCH_MESSAGE);
        }
        throw dismissalRaceConflict(
          actor,
          now,
          String(row.state),
          'dismiss_other',
          expectedVersion,
          session.mode as OperatingMode,
          idempotencyKey,
        );
      }
      const written = await getDismissalScoped(db, actor, dismissalId);
      const occurredAt = new Date().toISOString();
      const auditId = uuidv4();
      const reason = method === 'bus' ? DISPOSITION_AUDIT_REASONS.bus : DISPOSITION_AUDIT_REASONS.walker;
      await insertRawAuditEvent(db, {
        id: auditId,
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'dismissal.dismissed_other_method',
        entityType: 'student_dismissal',
        entityId: String(row.id),
        reason,
        stateVersion: tr.version,
        sessionId: String(row.session_id),
        recordedAt: occurredAt,
        beforeState: { state: String(row.state), version: Number(row.version) },
        afterState: {
          state: tr.to,
          version: tr.version,
          studentId: String(row.student_id),
          otherMethod: method,
          actorRole: recordRole,
          ...(staffReasonCode ? { staffReasonCode } : {}),
        },
      });
      await insertRawOutboxEvent(db, {
        eventId: uuidv4(),
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        sessionId: String(row.session_id),
        aggregateId: String(row.id),
        aggregateVersion: tr.version,
        eventType: 'dismissal.dismissed_other_method',
        payload: {
          sessionId: String(row.session_id),
          schoolId: actor.schoolId,
          tenantId: actor.tenantId,
          actorId: actor.actorId,
          actorRole: recordRole,
          auditId,
          expectedVersion,
          version: tr.version,
          occurredAt,
          dismissalId: String(row.id),
          studentId: String(row.student_id),
          ...(staffReasonCode ? { staffReasonCode } : {}),
          fromState: String(row.state),
          toState: 'dismissed_other_method',
          otherMethod: method,
          reasonCode: reason,
          ...DISPOSITION_EFFECT_FLAGS,
        },
      });
      return await toDto(db, written);
    },
    (created) => created,
  );
  return done.body as DismissalDto;
}


const REVERT_BLOCKER_ORDER = [
  'student_held',
  'physical_handoff_recorded',
  'release_committed',
  'release_reservation_exists',
  'qr_presentation_validated',
  'visit_party_on_cancelled_visit',
  'already_released_on_date',
  'visit_binding_live',
] as const;

type RevertBlocker = { code: (typeof REVERT_BLOCKER_ORDER)[number]; studentId: string };

function sortRevertBlockers(blockers: RevertBlocker[]): RevertBlocker[] {
  const rank = new Map(REVERT_BLOCKER_ORDER.map((c, i) => [c, i]));
  return [...blockers].sort((a, b) => {
    const d = (rank.get(a.code) ?? 99) - (rank.get(b.code) ?? 99);
    if (d !== 0) return d;
    return a.studentId < b.studentId ? -1 : a.studentId > b.studentId ? 1 : 0;
  });
}

function throwRevertBlocked(blockers: RevertBlocker[]): never {
  const ordered = sortRevertBlockers(blockers);
  const onlyLive = ordered.every((b) => b.code === 'visit_binding_live');
  const message = onlyLive
    ? 'Disposition cannot be reverted while the student is still bound to a live visit'
    : 'Disposition cannot be reverted while a release exists for this student on this school date';
  throw new ApiError(409, 'INVALID_STATE', message, undefined, { blockers: ordered });
}

async function evaluateRevertBlockers(
  db: DbClient,
  actor: ActorContext,
  row: DismissalRow,
  schoolDate: string,
): Promise<RevertBlocker[]> {
  const studentId = String(row.student_id);
  const blockers: RevertBlocker[] = [];
  const dateDismissals = await db.all<{ state: string; release_commit_id: string | null }>(
    `SELECT d.state, d.release_commit_id FROM student_dismissal d
     JOIN dismissal_session s ON s.id = d.session_id
     WHERE d.school_id = ? AND d.student_id = ? AND s.school_date = ?`,
    [actor.schoolId, studentId, schoolDate],
  );
  if (dateDismissals.some((d) => String(d.state) === 'held')) {
    blockers.push({ code: 'student_held', studentId });
  }
  if (dateDismissals.some((d) => String(d.state) === 'handed_over')) {
    blockers.push({ code: 'physical_handoff_recorded', studentId });
  }

  const reservations = await db.all<{
    release_commit_id: string | null;
    invalidated_release_commit_id: string | null;
  }>(
    `SELECT r.release_commit_id, r.invalidated_release_commit_id
     FROM release_reservation r
     JOIN dismissal_session s ON s.id = r.session_id
     WHERE r.school_id = ? AND r.student_id = ? AND s.school_date = ?`,
    [actor.schoolId, studentId, schoolDate],
  );
  const hasCommit =
    dateDismissals.some((d) => d.release_commit_id != null) ||
    reservations.some((r) => r.release_commit_id != null || r.invalidated_release_commit_id != null);
  if (hasCommit) blockers.push({ code: 'release_committed', studentId });
  if (reservations.length > 0) blockers.push({ code: 'release_reservation_exists', studentId });

  const parties = await db.all<{ id: string; source: string | null }>(
    `SELECT p.id, p.source FROM visit_party p
     JOIN vehicle_visit v ON v.id = p.visit_id
     JOIN dismissal_session s ON s.id = v.session_id
     WHERE p.school_id = ? AND p.student_id = ? AND s.school_date = ?
       AND (p.source IS NULL OR p.source <> 'checkpoint_confirm')`,
    [actor.schoolId, studentId, schoolDate],
  );
  if (parties.length > 0) blockers.push({ code: 'qr_presentation_validated', studentId });

  // P2-131a6 NF-33: any visit_party (any source, incl. checkpoint_confirm / guardian_takeover) for this
  // student and school date on a CANCELLED visit blocks the revert. Additive to Q-A15 above.
  const cancelledParties = await db.all<{ id: string }>(
    `SELECT p.id FROM visit_party p
     JOIN vehicle_visit v ON v.id = p.visit_id
     JOIN dismissal_session s ON s.id = v.session_id
     WHERE p.school_id = ? AND p.student_id = ? AND s.school_date = ? AND v.state = 'cancelled'`,
    [actor.schoolId, studentId, schoolDate],
  );
  if (cancelledParties.length > 0) blockers.push({ code: 'visit_party_on_cancelled_visit', studentId });

  const alreadyReleased =
    dateDismissals.some((d) => {
      const st = String(d.state);
      return st === 'handed_over' || st === 'release_authorized' || d.release_commit_id != null;
    }) || reservations.some((r) => r.release_commit_id != null || r.invalidated_release_commit_id != null);
  if (alreadyReleased) blockers.push({ code: 'already_released_on_date', studentId });

  if (row.visit_id) {
    const visit = await db.get<{ state: string }>(
      `SELECT state FROM vehicle_visit WHERE id = ? AND school_id = ? AND tenant_id = ?`,
      [row.visit_id, actor.schoolId, actor.tenantId],
    );
    const state = visit ? String(visit.state) : '';
    if (!visit || (state !== 'cancelled' && state !== 'exited')) {
      blockers.push({ code: 'visit_binding_live', studentId });
    }
  }
  return sortRevertBlockers(blockers);
}

/**
 * P2-131a4b: school_admin reverts absent / bus / walker back to expected.
 * INV-REVERT-1: never writes hold_*, retain_*, held_responsible_staff_id,
 * invalidated_*, or release_commit_id; never re-binds a visit; never emits a signal.
 * Successful revert always clears visit_id and other_method.
 */
export async function revertDismissalDisposition(
  db: DbClient,
  actor: ActorContext,
  dismissalId: string,
  raw: unknown,
  idempotencyKey: string,
): Promise<DismissalDto> {
  dismissalId = canonicalUuidPathId(dismissalId); // P2-131a8 NF-30: canonical lower-case idempotency target
  const route = 'POST /v1/dismissals/:dismissalId/revert';
  const idem = {
    actorId: actor.actorId,
    route,
    target: dismissalId,
    key: idempotencyKey,
    requestBody: raw,
  };
  const early = await beginIdempotent(db, idem);
  if (early) return early.body as DismissalDto;
  const body = asJsonObject(raw, 'revert');
  rejectUnknownAndVehicleKeys(body, new Set(['expectedVersion', 'reasonCode']));
  const expectedVersion = requirePositiveInt(body.expectedVersion, 'expectedVersion');
  const reasonCode = readRevertReasonCode(body);

  const preflight = async () => {
    const row = await getDismissalScoped(db, actor, dismissalId);
    const session = await getSessionScoped(db, actor, String(row.session_id));
    assertSessionAcceptsLiveWrites(session);
    if (Number(row.version) !== expectedVersion) {
      throw new ApiError(
        409,
        'VERSION_CONFLICT',
        `expected version ${expectedVersion} but aggregate is at ${row.version}`,
      );
    }
    const tr = transitionStudentDismissal(
      row.state as StudentDismissalState,
      'revert_disposition',
      buildCtx(
        actor,
        String(row.session_id),
        session.mode as OperatingMode,
        Number(row.version),
        expectedVersion,
        idempotencyKey,
        { otherMethod: row.other_method ?? null },
      ),
    );
    if (!tr.ok) throw new ApiError(409, tr.code, tr.message);
    const blockers = await evaluateRevertBlockers(db, actor, row, schoolDateOnly(session.school_date));
    if (blockers.length > 0) throwRevertBlocked(blockers);
    return { row, session, tr };
  };

  await preflight();
  const done = await createIdempotentInTx(
    db,
    { ...idem, status: 200 },
    async () => {
      const pre = await getDismissalScoped(db, actor, dismissalId);
      await lockStudentRelease(db, actor.schoolId, String(pre.student_id));
      const { row, session, tr } = await preflight();
      const run = await db.run(
        `UPDATE student_dismissal
         SET state = ?, other_method = NULL, visit_id = NULL, version = ?
         WHERE id = ? AND school_id = ? AND version = ? AND state = ?`,
        [tr.to, tr.version, row.id, actor.schoolId, expectedVersion, String(row.state)],
      );
      if (run.changes !== 1) {
        throw dismissalRaceConflict(
          actor,
          await getDismissalScoped(db, actor, dismissalId),
          String(row.state),
          'revert_disposition',
          expectedVersion,
          session.mode as OperatingMode,
          idempotencyKey,
        );
      }
      const written = await getDismissalScoped(db, actor, dismissalId);
      const occurredAt = new Date().toISOString();
      const auditId = uuidv4();
      await insertRawAuditEvent(db, {
        id: auditId,
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'dismissal.disposition_reverted',
        entityType: 'student_dismissal',
        entityId: String(row.id),
        reason: reasonCode,
        stateVersion: tr.version,
        sessionId: String(row.session_id),
        recordedAt: occurredAt,
        beforeState: { state: String(row.state), version: Number(row.version) },
        afterState: {
          state: tr.to,
          version: tr.version,
          reasonCode,
          visitId: null,
          visitBindingKept: false,
          actorRole: 'school_admin',
        },
      });
      await insertRawOutboxEvent(db, {
        eventId: uuidv4(),
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        sessionId: String(row.session_id),
        aggregateId: String(row.id),
        aggregateVersion: tr.version,
        eventType: 'dismissal.disposition_reverted',
        payload: {
          sessionId: String(row.session_id),
          schoolId: actor.schoolId,
          tenantId: actor.tenantId,
          actorId: actor.actorId,
          actorRole: 'school_admin',
          auditId,
          expectedVersion,
          version: tr.version,
          occurredAt,
          dismissalId: String(row.id),
          studentId: String(row.student_id),
          visitId: null,
          fromState: String(row.state),
          toState: 'expected',
          reasonCode,
          visitBindingKept: false,
          otherMethod: null,
          releasesStudent: false,
          clearsHolds: false,
          resolvesCases: false,
          grantsGuardianAuthority: false,
          writesSignalState: false,
        },
      });
      return await toDto(db, written);
    },
    (created) => created,
  );
  return done.body as DismissalDto;
}

/** P2-131c3/c4 NF-30: lower-case a uuid-shaped path id; anything else is returned unchanged (existing 404s). Same rule as visitService/batchService. */
function canonicalUuidPathId(id: string): string {
  return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id.toLowerCase() : id;
}
