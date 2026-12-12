import { assertCachedReleaseUsable, assertStudentAvailable } from './releaseAvailability.js';
/**
 * Enhanced reservation → cloud commit → consume (ADR-008 / RG-011 / SEC-002).
 * Validation does not consume. Standard paths do not use this protocol.
 * No live actuation / SMS. Synthetic only.
 */
import { randomUUID } from 'node:crypto';
import {
  decideCommit,
  decideReserve,
  transitionAuthorization,
  type ProtocolGrantState,
} from '@rideguard/domain';
import type { ActorContext } from '../auth/actor.js';
import type { DbClient } from '../db/types.js';
import { lockStudentRelease, assertNoReleaseElsewhereToday } from './studentDateRelease.js';
import { ApiError } from '../util/errors.js';
import { sha256 } from '../util/hash.js';
import { insertRawAuditEvent } from '../util/rawAudit.js';
import { guardianEligibility } from './guardianService.js';
import { lazyExpireDelegation } from './delegationService.js';
import { assertVisitNotDisassociated } from './visitService.js';
import { assertVisitStateNotTerminal, refuseTerminalVisitInScope } from './terminalVisit.js';

/** P2-042/P2-059c: DATE as YYYY-MM-DD (pg Date vs sqlite string). Same rules as planDateOnly. */
function schoolDateOnly(value: unknown): string {
  if (value instanceof Date) {
    const utcMidnight =
      value.getUTCHours() === 0 && value.getUTCMinutes() === 0 && value.getUTCSeconds() === 0;
    const y = utcMidnight ? value.getUTCFullYear() : value.getFullYear();
    const m = (utcMidnight ? value.getUTCMonth() : value.getMonth()) + 1;
    const d = utcMidnight ? value.getUTCDate() : value.getDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return String(value ?? '').slice(0, 10);
}

const DEFAULT_RESERVATION_TTL_MS = 30_000;

/**
 * P2-088 round 5 (QA P2-088q): timestamps in responses are ISO 8601 (toISOString) on every driver.
 * pg / PGlite return TIMESTAMPTZ as Date (String(Date) is the locale "Fri Oct 16 …" form); sql.js
 * returns the stored ISO text.
 */
function isoTs(value: unknown): string {
  const d = value instanceof Date ? value : new Date(String(value));
  return d.toISOString();
}

type DelegationRow = {
  id: string;
  tenant_id: string;
  school_id: string;
  student_id: string;
  creator_user_id: string;
  school_date: string;
  authorization_revision: number;
  state: string;
  consumption_release_commit_id: string | null;
  version: number;
  window_start: string;
  window_end: string;
};

type ReservationRow = {
  id: string;
  tenant_id: string;
  school_id: string;
  session_id: string;
  delegation_id: string;
  student_id: string;
  visit_id: string | null;
  authorization_revision: number;
  edge_epoch: number;
  idempotency_key: string;
  expires_at: string;
  invalidated_at?: unknown;
  release_commit_id: string | null;
  visit_party_id?: string | null;
};

function httpStatusForCode(code: string): number {
  if (code === 'WRONG_SCOPE' || code === 'ROLE_DENIED') return 403;
  if (code === 'GRANT_UNKNOWN' || code === 'RESERVATION_UNKNOWN' || code === 'QR_UNKNOWN')
    return 404;
  return 409;
}

function throwDecision(code: string, message: string): never {
  throw new ApiError(httpStatusForCode(code), code, message);
}

async function loadDelegation(
  db: DbClient,
  actor: ActorContext,
  delegationId: string,
): Promise<DelegationRow> {
  // NF-19: refuse a non-UUID path id with the existing 404 before the uuid column read (pg/PGlite 500).
  if (typeof delegationId !== 'string' || !UUID_RE.test(delegationId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Delegation not found');
  }
  const row = await db.get<DelegationRow>(
    `SELECT * FROM delegation WHERE id = ? AND school_id = ?`,
    [delegationId, actor.schoolId],
  );
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Delegation not found');
  return lazyExpireDelegation(db, row as Parameters<typeof lazyExpireDelegation>[1]);
}

async function loadSessionMode(
  db: DbClient,
  actor: ActorContext,
  sessionId: string,
): Promise<{ mode: string; school_id: string; school_date: string }> {
  if (typeof sessionId !== 'string' || !UUID_RE.test(sessionId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Session not found');
  }
  const session = await db.get<{ mode: string; school_id: string; status: string; school_date: unknown }>(
    `SELECT mode, school_id, status, school_date FROM dismissal_session WHERE id = ? AND school_id = ?`,
    [sessionId, actor.schoolId],
  );
  if (!session) throw new ApiError(404, 'NOT_FOUND', 'Session not found');
  return {
    mode: String(session.mode),
    school_id: String(session.school_id),
    school_date: schoolDateOnly(session.school_date),
  };
}

function visitMismatch(message: string): never {
  throw new ApiError(409, 'VISIT_MISMATCH', message);
}

/** P2-059a (b): visit_student row + dismissal named visit if set. */
export async function assertVisitStudentLink(
  db: DbClient,
  schoolId: string,
  sessionId: string,
  visitId: string,
  studentId: string,
): Promise<void> {
  // P2-131a6 NF-33: a stale visit_student on a terminal visit never authorizes; the visit row's
  // state decides (INV-TERMINAL-VISIT-NO-AUTH), checked before the link itself.
  const linkVisit = await db.get<{ state: string }>(
    `SELECT state FROM vehicle_visit WHERE id = ? AND school_id = ?`,
    [visitId, schoolId],
  );
  if (linkVisit) assertVisitStateNotTerminal(linkVisit.state);
  const linked = await db.get<{ visit_id: string }>(
    `SELECT visit_id FROM visit_student WHERE visit_id = ? AND student_id = ?`,
    [visitId, studentId],
  );
  if (!linked) {
    visitMismatch('Visit is not linked to the delegation student');
  }
  const dismissal = await db.get<{ visit_id: string | null }>(
    `SELECT visit_id FROM student_dismissal
     WHERE session_id = ? AND student_id = ? AND school_id = ?`,
    [sessionId, studentId, schoolId],
  );
  if (
    dismissal &&
    dismissal.visit_id != null &&
    String(dismissal.visit_id) !== '' &&
    String(dismissal.visit_id) !== visitId
  ) {
    visitMismatch('Student dismissal is associated with a different visit');
  }
}

/** P2-059c: delegation.school_date must equal session.school_date. */
function assertDelegationDate(delegationSchoolDate: unknown, sessionSchoolDate: string): void {
  const dDate = schoolDateOnly(delegationSchoolDate);
  if (dDate !== sessionSchoolDate) {
    throw new ApiError(
      409,
      'DELEGATION_DATE_MISMATCH',
      `Delegation school_date ${dDate} does not match session school_date ${sessionSchoolDate}`,
    );
  }
}

/** P2-088: the recorded visit_party row, resolved to an eligible party (fail closed → VISIT_MISMATCH). */
export type RecordedParty =
  | { kind: 'guardian'; visitPartyId: string; guardianUserId: string }
  | { kind: 'delegate'; visitPartyId: string; delegationId: string };

/**
 * P2-088 (P2-087 invariant 2 / NF-1): the party for reserve/commit is ALWAYS the recorded visit_party
 * row for (visit, student) — never client-chosen. Guardian row: guardianEligibility === 'eligible'.
 * Delegate row: delegation active, same school/student, creator eligible (P2-082). Anything else →
 * 409 VISIT_MISMATCH (D5: reuse; generic, no restriction detail).
 */
export async function resolveRecordedParty(
  db: DbClient,
  schoolId: string,
  visitId: string,
  studentId: string,
): Promise<RecordedParty> {
  // P2-131a6 NF-33: a stale visit_party on a terminal visit is never the recorded party.
  const partyVisit = await db.get<{ state: string }>(
    `SELECT state FROM vehicle_visit WHERE id = ? AND school_id = ?`,
    [visitId, schoolId],
  );
  if (partyVisit) assertVisitStateNotTerminal(partyVisit.state);
  const party = await db.get<{ id: string; guardian_user_id: string | null; delegation_id: string | null }>(
    `SELECT id, guardian_user_id, delegation_id FROM visit_party
     WHERE school_id = ? AND visit_id = ? AND student_id = ?`,
    [schoolId, visitId, studentId],
  );
  if (!party) visitMismatch('No arriving party recorded for this visit and student');
  const now = new Date();
  if (party.guardian_user_id) {
    const g = String(party.guardian_user_id);
    if ((await guardianEligibility(db, schoolId, g, studentId, now)) === 'eligible') {
      return { kind: 'guardian', visitPartyId: String(party.id), guardianUserId: g };
    }
    visitMismatch('Visit arriving party is not a guardian or active delegate for the student');
  }
  if (party.delegation_id) {
    const d = await db.get<{ student_id: string; school_id: string; state: string; creator_user_id: string }>(
      `SELECT student_id, school_id, state, creator_user_id FROM delegation WHERE id = ?`,
      [String(party.delegation_id)],
    );
    if (
      d &&
      String(d.school_id) === schoolId &&
      String(d.student_id) === studentId &&
      String(d.state) === 'active' &&
      (await guardianEligibility(db, schoolId, String(d.creator_user_id), studentId, now)) === 'eligible'
    ) {
      return { kind: 'delegate', visitPartyId: String(party.id), delegationId: String(party.delegation_id) };
    }
  }
  visitMismatch('Visit arriving party is not a guardian or active delegate for the student');
}

/**
 * P2-088 (D4 / NF-1): on the delegation routes the delegation being reserved/consumed must BE the
 * recorded visit_party delegate (i.e. it was QR-validated onto this visit). A guardian-arrival row, or
 * another delegation's row, no longer lets staff spend this grant → 409 VISIT_MISMATCH (D5).
 */
async function assertRecordedDelegate(
  db: DbClient,
  schoolId: string,
  visitId: string,
  studentId: string,
  delegationId: string,
): Promise<RecordedParty> {
  const party = await resolveRecordedParty(db, schoolId, visitId, studentId);
  if (party.kind !== 'delegate' || party.delegationId !== delegationId) {
    visitMismatch('Delegation is not the recorded arriving party for this visit and student');
  }
  return party;
}

/** P2-088: visit scope checks shared by both reserve/commit routes (before the party check). */
async function assertVisitScope(
  db: DbClient,
  actor: ActorContext,
  args: { visitId: string; sessionId: string; studentId: string },
): Promise<void> {
  const visit = await db.get<{ id: string; session_id: string; state: string }>(
    `SELECT id, session_id, state FROM vehicle_visit WHERE id = ? AND school_id = ?`,
    [args.visitId, actor.schoolId],
  );
  if (!visit) throw new ApiError(404, 'NOT_FOUND', 'Visit not found');
  if (String(visit.session_id) !== args.sessionId) {
    throw new ApiError(409, 'VISIT_SESSION_MISMATCH', 'Visit does not belong to session');
  }
  // P2-131a6 NF-33 (INV-TERMINAL-VISIT-NO-AUTH): after NOT_FOUND / VISIT_SESSION_MISMATCH, before
  // VISIT_DISASSOCIATED / VISIT_MISMATCH and any student-level check. Also re-run in the write tx.
  assertVisitStateNotTerminal(visit.state);
}

/**
 * P2-059a/c visit binding for reserve and commit. Order after VISIT_REQUIRED / student match:
 * visit NOT_FOUND, VISIT_SESSION_MISMATCH, DELEGATION_DATE_MISMATCH, VISIT_DISASSOCIATED,
 * VISIT_MISMATCH (a/b then c). P2-088 (D4): (c) now requires the recorded party to be THIS delegation.
 */
async function assertEnhancedVisitBinding(
  db: DbClient,
  actor: ActorContext,
  args: {
    visitId: string;
    sessionId: string;
    studentId: string;
    delegationId: string;
    delegationSchoolDate: unknown;
    sessionSchoolDate: string;
  },
): Promise<RecordedParty> {
  await assertVisitScope(db, actor, args);
  assertDelegationDate(args.delegationSchoolDate, args.sessionSchoolDate);
  await assertVisitNotDisassociated(db, actor.schoolId, args.visitId);
  await assertVisitStudentLink(db, actor.schoolId, args.sessionId, args.visitId, args.studentId);
  return assertRecordedDelegate(db, actor.schoolId, args.visitId, args.studentId, args.delegationId);
}

/** P2-101 NF-9(c): same role set and preference order as QR_VALIDATE_ROLES / guardian arrival. */
const QR_PARTY_ROLE_PREFERENCE = ['pickup_staff', 'enhanced_verifier'] as const;
function qrPartyRole(actor: ActorContext): string {
  const have = new Set(actor.roles.map(String));
  return QR_PARTY_ROLE_PREFERENCE.find((r) => have.has(r)) ?? 'enhanced_verifier';
}

type QrPartyRow = {
  id: string;
  guardian_user_id: string | null;
  delegation_id: string | null;
  actor_id: string;
  actor_role: string | null;
  source: string | null;
};

function visitPartyConflict(): never {
  // Same frozen code/message as guardian arrival (P2-077). No party identifiers echoed.
  throw new ApiError(409, 'VISIT_PARTY_CONFLICT', 'A different party is already recorded for this student on this visit');
}

/**
 * P2-101 NF-9: serialize writers of one (visit, student) party. pg: row lock on the visit_party row
 * (no-op UPDATE, same idiom as the reservation lock); sql.js / PGlite: transactions are serialized.
 */
export async function lockVisitParty(db: DbClient, visitId: string, studentId: string): Promise<void> {
  await db.run(
    `UPDATE visit_party SET recorded_at = recorded_at WHERE visit_id = ? AND student_id = ?`,
    [visitId, studentId],
  );
}

/**
 * P2-059c: persist delegate arriving party on successful QR validate (c2 only).
 * P2-116b / decisions 1 and 16: one transaction with a row lock + INSERT ON CONFLICT.
 * Same delegation revalidation remains idempotent. Any different party is a frozen 409 conflict,
 * even without a live reservation. Dead delegate -> guardian recovery is explicit and audited only.
 */
async function recordDelegateVisitParty(
  db: DbClient,
  actor: ActorContext,
  visitId: string,
  studentId: string,
  delegationId: string,
  sessionId: string,
): Promise<void> {
  const role = qrPartyRole(actor);
  const attempt = async (): Promise<void> => {
    await db.transaction(async () => {
      await lockVisitParty(db, visitId, studentId);
      const now = new Date().toISOString();
      const newId = randomUUID();
      const ins = await db.run(
        `INSERT INTO visit_party
          (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id, actor_role, source)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, 'qr_validate')
         ON CONFLICT (visit_id, student_id) DO NOTHING`,
        [newId, actor.tenantId, actor.schoolId, visitId, studentId, delegationId, now, actor.actorId, role],
      );
      const after = { visitId, studentId, guardianUserId: null, delegationId, actorId: actor.actorId, actorRole: role, source: 'qr_validate' };
      if (ins.changes === 1) {
        await auditVisitParty(db, actor, 'visit_party.qr_validate_record', newId, role, null, after, sessionId, now);
        return;
      }
      // Row exists. If it did not exist at the first lock (a concurrent first writer committed while
      // our INSERT waited), lock it now so the read below is the latest committed state (pg READ
      // COMMITTED: each statement takes a fresh snapshot after the lock is granted).
      await lockVisitParty(db, visitId, studentId);
      const row = await db.get<QrPartyRow>(
        `SELECT id, guardian_user_id, delegation_id, actor_id, actor_role, source
         FROM visit_party WHERE visit_id = ? AND student_id = ?`,
        [visitId, studentId],
      );
      if (!row) throw new Error('visit_party row vanished after ON CONFLICT');
      if (row.guardian_user_id == null && String(row.delegation_id) === delegationId) {
        return; // same delegation re-validated: idempotent, nothing written
      }
      // Chandra decision 1 (2026-11-07): every second party is refused, even when unbound.
      // Dead delegate -> guardian recovery is only via the explicit, audited takeover endpoint.
      visitPartyConflict();
    });
  };
  try {
    await attempt();
  } catch (err) {
    // pg: two first writers raced past ON CONFLICT on different snapshots — retry once, now locked.
    if (isUniqueViolation(err)) {
      await attempt();
      return;
    }
    throw err;
  }
}

async function auditVisitParty(
  db: DbClient,
  actor: ActorContext,
  action: 'visit_party.qr_validate_record' | 'visit_party.qr_validate_replace',
  visitPartyId: string,
  role: string,
  before: Record<string, unknown> | null,
  after: Record<string, unknown>,
  sessionId: string,
  at: string,
): Promise<void> {
  await insertRawAuditEvent(db, {
    tenantId: actor.tenantId,
    schoolId: actor.schoolId,
    actorId: actor.actorId,
    action,
    entityType: 'visit_party',
    entityId: visitPartyId,
    reason: `actor_role=${role}`,
    stateVersion: 1,
    beforeState: before,
    afterState: after,
    sessionId,
    recordedAt: at,
  });
}

async function activeEdgeEpoch(db: DbClient, schoolId: string): Promise<number> {
  const row = await db.get<{ epoch: number }>(
    `SELECT epoch FROM edge_controller_epoch WHERE school_id = ?`,
    [schoolId],
  );
  return row ? Number(row.epoch) : 1;
}

/**
 * P2-112b (OBS-7): every validate WRONG_SCOPE refusal carries one neutral message (the existing
 * "Visit not found in school scope") so a verifier cannot tell which scope or binding rule failed;
 * no delegation, student or visit identifiers are echoed.
 */
function validateWrongScope() {
  return {
    valid: false,
    reasonCode: 'WRONG_SCOPE',
    message: 'Visit not found in school scope',
    delegationId: null,
    studentId: null,
    state: null,
    authorizationRevision: null,
    consumed: false,
  };
}

/** Refusal codes of the reserve-side binding asserts that validate turns into a neutral WRONG_SCOPE. */
const VALIDATE_BINDING_CODES = new Set(['VISIT_MISMATCH', 'VISIT_DISASSOCIATED', 'DELEGATION_DATE_MISMATCH']);

/**
 * P2-112b: the reserve/commit visit binding, as a read-only predicate for validate. Calls the same
 * asserts reserve uses (unchanged): visit_student + session dismissal bound to this visit, no recorded
 * disassociation, delegation.school_date == session.school_date. A missing session fails closed.
 */
async function validateVisitBindingOk(
  db: DbClient,
  schoolId: string,
  visit: { id: string; session_id: string },
  grant: DelegationRow,
): Promise<boolean> {
  const visitId = String(visit.id);
  const sessionId = String(visit.session_id);
  try {
    await assertVisitStudentLink(db, schoolId, sessionId, visitId, String(grant.student_id));
    await assertVisitNotDisassociated(db, schoolId, visitId);
    const session = await db.get<{ school_date: unknown }>(
      `SELECT school_date FROM dismissal_session WHERE id = ? AND school_id = ?`,
      [sessionId, schoolId],
    );
    if (!session) return false;
    assertDelegationDate(grant.school_date, schoolDateOnly(session.school_date));
    return true;
  } catch (e) {
    if (e instanceof ApiError && VALIDATE_BINDING_CODES.has(e.code)) return false;
    throw e;
  }
}

/** Staff scan: validate opaque QR. Does NOT consume. */
export async function validateQrPresentation(
  db: DbClient,
  actor: ActorContext,
  body: { opaqueToken: string; visitId: string },
  readOnlyReplay = false,
) {
  if (!body.opaqueToken || !body.visitId) {
    throw new ApiError(422, 'VALIDATION', 'opaqueToken and visitId required');
  }
  // P2-112b: ValidateQrRequest.visitId is `format: uuid`. Reject anything else here, before any DB read, with
  // the contracted 422 VALIDATION ErrorBody (no idempotency record: the route stores only 200s). On Postgres a
  // non-UUID literal against the uuid column was a SQL error (500). Same isUuid as reserve/commit; input not echoed.
  // P2-112c (option b): only the canonical lower-case form is accepted. vehicle_visit.id is `uuid` on pg/PGlite
  // (input case-folded) but TEXT on sql.js (byte compare), so an upper/mixed-case visitId answered differently per
  // driver. Refuse it here, same 422 as any other bad format; the shared /i isUuid is unchanged for other ids.
  if (!isCanonicalLowerUuid(body.visitId)) {
    throw new ApiError(422, 'VALIDATION', 'visitId must be a uuid');
  }

  const visit = await db.get<{ id: string; school_id: string; session_id: string; state: string }>(
    `SELECT id, school_id, session_id, state FROM vehicle_visit WHERE id = ? AND school_id = ?`,
    [body.visitId, actor.schoolId],
  );
  if (!visit) return validateWrongScope();
  // P2-131a6 NF-33: a terminal visit is a hard 409 INVALID_TRANSITION ErrorBody (not 200 WRONG_SCOPE),
  // before any token / grant / student check; nothing is written (the route stores only 200s).
  assertVisitStateNotTerminal(visit.state);

  const tokenHash = sha256(body.opaqueToken);
  const presentation = await db.get<{
    id: string;
    delegation_id: string;
    expires_at: string;
  }>(`SELECT id, delegation_id, expires_at FROM qr_presentation WHERE nonce_hash = ?`, [
    tokenHash,
  ]);

  if (!presentation) {
    return {
      valid: false,
      reasonCode: 'QR_UNKNOWN',
      message: 'Unknown presentation token',
      delegationId: null,
      studentId: null,
      state: null,
      authorizationRevision: null,
      consumed: false,
    };
  }

  const grantRaw = await db.get<DelegationRow>(
    `SELECT * FROM delegation WHERE id = ?`,
    [presentation.delegation_id],
  );
  // Grant missing or in another school (check 5): neutral WRONG_SCOPE, nothing echoed.
  if (!grantRaw || String(grantRaw.school_id) !== actor.schoolId) return validateWrongScope();

  // P2-111 + P2-112b (Security P2-111s NF-17, OBS-8): the pass must be bound to THIS visit by the same
  // rules reserve/commit apply (assertVisitStudentLink incl. the session dismissal binding,
  // assertVisitNotDisassociated, assertDelegationDate). Read-only, before the expiry and grant-state
  // refusals and before lazy expiry, so a pass on the wrong visit writes nothing, is never consumed and
  // never echoes delegationId/studentId. Refusal: neutral WRONG_SCOPE (OBS-7).
  if (!(await validateVisitBindingOk(db, actor.schoolId, visit, grantRaw))) return validateWrongScope();

  if (new Date(String(presentation.expires_at)).getTime() < Date.now()) {
    return {
      valid: false,
      reasonCode: 'QR_EXPIRED',
      message: 'Presentation expired',
      delegationId: String(presentation.delegation_id),
      studentId: null,
      state: null,
      authorizationRevision: null,
      consumed: false,
    };
  }

  // Replays revalidate every use point without lazy-expiry or party writes.
  const grant = readOnlyReplay
    ? {...grantRaw,state:grantRaw.state==='active' && new Date(String(grantRaw.window_end)).getTime()<Date.now()?'expired':grantRaw.state}
    : await lazyExpireDelegation(db,grantRaw as Parameters<typeof lazyExpireDelegation>[1]);

  if (String(grant.state) === 'revoked') {
    return {
      valid: false,
      reasonCode: 'GRANT_REVOKED',
      message: 'Grant revoked',
      delegationId: String(grant.id),
      studentId: String(grant.student_id),
      state: String(grant.state),
      authorizationRevision: Number(grant.authorization_revision),
      consumed: false,
    };
  }
  if (String(grant.state) === 'expired') {
    return {
      valid: false,
      reasonCode: 'GRANT_EXPIRED',
      message: 'Grant expired',
      delegationId: String(grant.id),
      studentId: String(grant.student_id),
      state: String(grant.state),
      authorizationRevision: Number(grant.authorization_revision),
      consumed: false,
    };
  }
  if (String(grant.state) === 'consumed') {
    return {
      valid: false,
      reasonCode: 'ALREADY_CONSUMED',
      message: 'Grant already consumed',
      delegationId: String(grant.id),
      studentId: String(grant.student_id),
      state: String(grant.state),
      authorizationRevision: Number(grant.authorization_revision),
      consumed: true,
    };
  }
  if (String(grant.state) !== 'active') {
    return {
      valid: false,
      reasonCode: 'GRANT_NOT_ACTIVE',
      message: `Grant state is ${grant.state}`,
      delegationId: String(grant.id),
      studentId: String(grant.student_id),
      state: String(grant.state),
      authorizationRevision: Number(grant.authorization_revision),
      consumed: false,
    };
  }

  // P2-086 (R-3): creator must still pass the shared guardianEligibility helper. Neutral reason so
  // the restriction is not revealed; no visit_party write; delegation row untouched.
  if (
    (await guardianEligibility(
      db,
      actor.schoolId,
      String(grant.creator_user_id),
      String(grant.student_id),
      new Date(),
    )) !== 'eligible'
  ) {
    return {
      valid: false,
      reasonCode: 'GRANT_NOT_ACTIVE',
      message: 'Grant is not currently valid',
      delegationId: String(grant.id),
      studentId: String(grant.student_id),
      state: String(grant.state),
      authorizationRevision: Number(grant.authorization_revision),
      consumed: false,
    };
  }

  // Re-read to prove validate did not mutate
  const after = await db.get<{ state: string; consumption_release_commit_id: string | null }>(
    `SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`,
    [grant.id],
  );

  // Q-A3 fail-closed: an unavailable student cannot be validated; nothing is written.
  await assertStudentAvailable(db, actor.schoolId, String(visit.session_id), String(grant.student_id));

  // P2-059c: successful validate records the delegate as arriving party (c2). No consume.
  if(readOnlyReplay){
    const party=await db.get<{delegation_id:string|null;guardian_user_id:string|null}>(`SELECT delegation_id,guardian_user_id FROM visit_party WHERE school_id=? AND visit_id=? AND student_id=?`,[actor.schoolId,body.visitId,String(grant.student_id)]);
    if(!party || party.guardian_user_id || String(party.delegation_id)!==String(grant.id))return validateWrongScope();
  }else{
  await recordDelegateVisitParty(
    db,
    actor,
    String(visit.id),
    String(grant.student_id),
    String(grant.id),
    String(visit.session_id),
  );
  }

  return {
    valid: true,
    reasonCode: null,
    message: 'Presentation valid; not consumed',
    delegationId: String(grant.id),
    studentId: String(grant.student_id),
    state: String(after?.state ?? grant.state),
    authorizationRevision: Number(grant.authorization_revision),
    consumed: Boolean(after?.consumption_release_commit_id),
    visitId: String(visit.id),
    sessionId: String(visit.session_id),
  };
}

/** Edge obtains short-lived reservation (not consumption). */
export async function reserveRelease(
  db: DbClient,
  actor: ActorContext,
  delegationId: string,
  body: {
    studentId: string;
    sessionId: string;
    authorizationRevision: number;
    edgeEpoch: number;
    visitId?: string | null;
    ttlMs?: number;
  },
  idempotencyKey: string,
) {
  // NF-19: existing 404 NOT_FOUND, before any uuid-column read of delegation_id (pg/PGlite 500).
  if (typeof delegationId !== 'string' || !UUID_RE.test(delegationId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Delegation not found');
  }
  // P2-131a6 NF-33: once the delegation is found for this student and the body visit is in this
  // school/session (Enhanced), a terminal visit refuses before any student-level check.
  if (typeof body.visitId === 'string' && UUID_RE.test(body.visitId)) {
    const g = await db.get<{ student_id: string }>(
      `SELECT student_id FROM delegation WHERE id = ? AND school_id = ?`,
      [delegationId.toLowerCase(), actor.schoolId],
    );
    if (g && typeof body.studentId === 'string' && String(g.student_id) === body.studentId.toLowerCase()) {
      await refuseTerminalVisitInScope(db, actor.schoolId, body.visitId, { sessionId: body.sessionId, requireEnhanced: true });
    }
  }
  await assertStudentAvailable(db, actor.schoolId, body.sessionId, body.studentId);
  // NF-19: do not bind a non-UUID studentId/visitId on a uuid column (pg/PGlite 22P02).
  // Missing or malformed studentId still reaches the existing 409 STUDENT_MISMATCH after the
  // visitId required check, matching sql.js. Malformed visitId uses the existing 404 NOT_FOUND.
  const studentIdOk = typeof body.studentId === 'string' && UUID_RE.test(body.studentId);
  // P2-088 round 4 (NF-5 on the delegation route): stored key scoped to (actor, student, visit), same
  // as the party-neutral route; lookup also matches delegation, student and visit.
  const scopedKey = `p2088d:${actor.actorId}:${String(body.studentId)}:${String(body.visitId ?? '')}:${idempotencyKey}`;
  const findExisting = () => {
    if (!studentIdOk) return Promise.resolve(undefined);
    return db.get<ReservationRow>(
      `SELECT * FROM release_reservation
       WHERE school_id = ? AND idempotency_key = ? AND delegation_id = ? AND student_id = ?`,
      [actor.schoolId, scopedKey, delegationId, String(body.studentId)],
    );
  };
  const replayOf = (existing: ReservationRow) => ({
    reservationId: String(existing.id),
    delegationId: String(existing.delegation_id),
    studentId: String(existing.student_id),
    visitId: existing.visit_id ? String(existing.visit_id) : null,
    sessionId: String(existing.session_id),
    authorizationRevision: Number(existing.authorization_revision),
    edgeEpoch: Number(existing.edge_epoch),
    expiresAt: isoTs(existing.expires_at),
    releaseCommitId: existing.release_commit_id
      ? String(existing.release_commit_id)
      : null,
    replay: true,
  });
  const existing = await findExisting();
  if (existing?.invalidated_at != null) throwDecision('RESERVATION_EXPIRED','Release permission was invalidated by return to class');
  if (existing) {await assertCachedReleaseUsable(db,actor.schoolId,{reservationId:existing.id});return replayOf(existing);}

  // P2-059a: visitId required (null or missing → 422 VISIT_REQUIRED).
  if (body.visitId == null || body.visitId === '') {
    throw new ApiError(422, 'VISIT_REQUIRED', 'visitId is required for Enhanced reserve-release');
  }
  const visitId = String(body.visitId);
  if (!UUID_RE.test(visitId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Visit not found');
  }

  const grant = await loadDelegation(db, actor, delegationId);
  if (!studentIdOk || String(grant.student_id) !== body.studentId) {
    throw new ApiError(409, 'STUDENT_MISMATCH', 'studentId does not match delegation');
  }

  const session = await loadSessionMode(db, actor, body.sessionId);
  const epoch = await activeEdgeEpoch(db, actor.schoolId);

  // P2-059a/c: visit binding + date + family match (fail-closed). Re-checked in the tx.
  await assertEnhancedVisitBinding(db, actor, {
    visitId,
    sessionId: body.sessionId,
    studentId: body.studentId,
    delegationId,
    delegationSchoolDate: grant.school_date,
    sessionSchoolDate: session.school_date,
  });

  const decision = decideReserve({
    grantState: grant.state as ProtocolGrantState,
    grantSchoolId: String(grant.school_id),
    grantSessionSchoolOk: session.school_id === actor.schoolId,
    grantAuthorizationRevision: Number(grant.authorization_revision),
    requestSchoolId: actor.schoolId,
    requestAuthorizationRevision: Number(body.authorizationRevision),
    edgeEpoch: Number(body.edgeEpoch),
    activeEdgeEpoch: epoch,
    sessionMode: session.mode,
  });
  if (!decision.ok) throwDecision(decision.code, decision.message);

  const ttl = body.ttlMs != null && body.ttlMs >= 0 ? body.ttlMs : DEFAULT_RESERVATION_TTL_MS;
  const expiresAt = new Date(Date.now() + ttl).toISOString();
  const reservationId = randomUUID();

  // P2-059a/c: re-check visit binding inside the write transaction; rejection writes nothing.
  try {
  await db.transaction(async () => {
    // NF-20: advisory student lock first, then the visit-party row lock (same global order as return-to-class).
    await lockStudentRelease(db, actor.schoolId, body.studentId);
    await lockVisitParty(db, visitId, body.studentId);
    await assertVisitScope(db, actor, { visitId, sessionId: body.sessionId, studentId: body.studentId });
    await assertStudentAvailable(db,actor.schoolId,body.sessionId,body.studentId);
    const party = await assertEnhancedVisitBinding(db, actor, {
      visitId,
      sessionId: body.sessionId,
      studentId: body.studentId,
      delegationId,
      delegationSchoolDate: grant.school_date,
      sessionSchoolDate: session.school_date,
    });
    await db.run(
      `INSERT INTO release_reservation
        (id, tenant_id, school_id, session_id, delegation_id, student_id, visit_id, visit_party_id,
         authorization_revision, edge_epoch, idempotency_key, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        reservationId,
        actor.tenantId,
        actor.schoolId,
        body.sessionId,
        delegationId,
        body.studentId,
        visitId,
        party.visitPartyId,
        Number(body.authorizationRevision),
        Number(body.edgeEpoch),
        scopedKey,
        expiresAt,
      ],
    );
    // P2-123j / P2-120f AU-2: delegation-route release.reserve, same helper as the
    // party-neutral route, with route:'delegation'. Replays (existing/unique race) write nothing.
    await auditRelease(db, actor, 'release.reserve', reservationId, body.sessionId, {
      reservationId,
      partyType: 'delegate',
      visitPartyId: party.visitPartyId,
      studentId: String(grant.student_id),
      visitId,
      delegationId,
      route: 'delegation',
    }, 1);
  });
  } catch (err) {
    // P2-088 NF-8: concurrent same-actor/same-key reserve — the loser replays the winner's row.
    if (isUniqueViolation(err)) {
      const won = await findExisting();
      if (won) {await assertCachedReleaseUsable(db,actor.schoolId,{reservationId:won.id});return replayOf(won);}
    }
    throw err;
  }

  return {
    reservationId,
    delegationId,
    studentId: body.studentId,
    visitId,
    sessionId: body.sessionId,
    authorizationRevision: Number(body.authorizationRevision),
    edgeEpoch: Number(body.edgeEpoch),
    expiresAt,
    releaseCommitId: null,
    replay: false,
  };
}

/**
 * Cloud commit: linearization point. Serializes consume against revoke.
 * Idempotent on idempotency key — lost ack returns same releaseCommitId.
 */
export async function commitConsumption(
  db: DbClient,
  actor: ActorContext,
  delegationId: string,
  body: { reservationId: string },
  idempotencyKey: string,
) {
  // P2-115b OBS-13: CommitConsumptionRequest.reservationId is `format: uuid`. Refuse anything but the canonical
  // lower-case form here, before any DB read (P2-112b/112c pattern): 422 VALIDATION, nothing written, no
  // idempotency record (the route stores only 200s). On pg/PGlite a non-UUID literal against the uuid column was a
  // SQL error (500); sql.js answered 404. Input not echoed.
  if (!isCanonicalLowerUuid((body as { reservationId?: unknown } | null | undefined)?.reservationId)) {
    throw new ApiError(422, 'VALIDATION', 'reservationId must be a uuid');
  }
  if (typeof delegationId !== 'string' || !UUID_RE.test(delegationId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Delegation not found');
  }
  return await db.transaction(async () => {
    // Protocol-level idempotency: prior commit for this key
    const priorRes = await db.get<ReservationRow>(
      `SELECT * FROM release_reservation
       WHERE school_id = ? AND idempotency_key = ? AND release_commit_id IS NOT NULL`,
      [actor.schoolId, idempotencyKey],
    );
    // P2-101 NF-11: a key-only match is not a replay. The prior commit must belong to THIS route's
    // delegation and the requested reservation; otherwise 409 IDEMPOTENCY_KEY_REUSE, nothing written,
    // no foreign identifiers echoed.
    if (
      priorRes?.release_commit_id &&
      (priorRes.delegation_id == null ||
        String(priorRes.delegation_id) !== delegationId ||
        String(priorRes.id) !== String(body.reservationId))
    ) {
      throw new ApiError(409, 'IDEMPOTENCY_KEY_REUSE', 'Idempotency-Key was already used for a different request');
    }
    if (priorRes?.release_commit_id && priorRes.delegation_id) {
      await assertCachedReleaseUsable(db,actor.schoolId,{reservationId:priorRes.id});
      const g = await loadDelegation(db, actor, String(priorRes.delegation_id));
      return {
        releaseCommitId: String(priorRes.release_commit_id),
        reservationId: String(priorRes.id),
        delegationId: String(priorRes.delegation_id),
        studentId: String(priorRes.student_id),
        authorizationRevision: Number(priorRes.authorization_revision),
        delegationState: String(g.state),
        replay: true,
        staffAlertRecommended: false,
      };
    }

    // P2-088 NF-4 / NF-20: advisory per-student lock FIRST (same order as return-to-class), then the
    // reservation row lock (portable no-op UPDATE). A pre-read of student_id is unlocked; the row
    // lock still serializes commit vs commit, and the advisory lock serializes with return-to-class.
    if (isUuid(body.reservationId)) {
      const preD = await db.get<{ student_id: string }>(
        `SELECT student_id FROM release_reservation WHERE id = ? AND school_id = ?`,
        [body.reservationId, actor.schoolId],
      );
      if (preD) await lockStudentRelease(db, actor.schoolId, String(preD.student_id));
      await db.run(`UPDATE release_reservation SET expires_at = expires_at WHERE id = ? AND school_id = ?`, [body.reservationId, actor.schoolId]);
    }
    const reservation = await db.get<ReservationRow>(
      `SELECT * FROM release_reservation WHERE id = ? AND school_id = ?`,
      [body.reservationId, actor.schoolId],
    );
    // P2-115b: serialize every release write for this student (advisory lock on pg; no-op on the single-connection
    // stores) BEFORE the grant / visit / party reads. A concurrent loser (other reservation, other session) then
    // reads the winner's committed state and gets 409 ALREADY_CONSUMED, not a later party-check code (OBS-12).
    if (reservation?.invalidated_at != null) throwDecision('RESERVATION_EXPIRED','Release permission was invalidated by return to class');
    // P2-131a6 NF-33: the reservation's visit is found; a terminal visit refuses before student-level checks.
    if (reservation && reservation.visit_id && String(reservation.delegation_id).toLowerCase() === String(delegationId).toLowerCase()) {
      await refuseTerminalVisitInScope(db, actor.schoolId, String(reservation.visit_id), { sessionId: String(reservation.session_id) });
    }
    if (reservation) { await lockStudentRelease(db, actor.schoolId, String(reservation.student_id)); await assertStudentAvailable(db,actor.schoolId,String(reservation.session_id),String(reservation.student_id)); }

    const grantRaw = reservation
      ? await db.get<DelegationRow>(`SELECT * FROM delegation WHERE id = ? AND school_id = ?`, [
          reservation.delegation_id,
          actor.schoolId,
        ])
      : null;
    const grant = grantRaw
      ? await lazyExpireDelegation(db, grantRaw as Parameters<typeof lazyExpireDelegation>[1])
      : null;

    if (reservation && String(reservation.delegation_id) !== delegationId) {
      throw new ApiError(409, 'DELEGATION_MISMATCH', 'Reservation does not belong to delegation');
    }

    const session = reservation
      ? await loadSessionMode(db, actor, String(reservation.session_id))
      : { mode: 'ENHANCED_SECURITY', school_id: actor.schoolId };

    const expired =
      reservation != null &&
      new Date(isoTs(reservation.expires_at)).getTime() < Date.now();

    const decision = decideCommit({
      reservationFound: Boolean(reservation),
      reservationSchoolId: reservation ? String(reservation.school_id) : null,
      reservationExpired: expired,
      reservationAlreadyCommitted: Boolean(reservation?.release_commit_id),
      existingCommitForIdempotency: false,
      grantState: (grant?.state as ProtocolGrantState) ?? null,
      grantAuthorizationRevision: grant ? Number(grant.authorization_revision) : null,
      reservationAuthorizationRevision: reservation
        ? Number(reservation.authorization_revision)
        : null,
      requestSchoolId: actor.schoolId,
      sessionMode: session.mode,
    });

    if (!decision.ok) throwDecision(decision.code, decision.message);
    if (!reservation || !grant) {
      throwDecision('RESERVATION_UNKNOWN', 'Unknown reservation');
    }

    // P2-059a: reservation with no visit → 409 RESERVATION_VISIT_MISSING (lock untouched).
    if (reservation.visit_id == null || String(reservation.visit_id) === '') {
      throw new ApiError(
        409,
        'RESERVATION_VISIT_MISSING',
        'Reservation has no visit; cannot commit Enhanced consumption',
      );
    }
    const commitVisitId = String(reservation.visit_id);
    const commitSessionId = String(reservation.session_id);
    const commitStudentId = String(reservation.student_id);
    // session already loaded above for protocol; reload date for the date check.
    const sessionForBind = await loadSessionMode(db, actor, commitSessionId);

    // P2-059a/c: re-check disassociation, student link, family match, and date inside the tx.
    // Rejection writes nothing (no consume, no releaseCommitId, reservation/grant unchanged).
    await assertEnhancedVisitBinding(db, actor, {
      visitId: commitVisitId,
      sessionId: commitSessionId,
      studentId: commitStudentId,
      delegationId,
      delegationSchoolDate: grant.school_date,
      sessionSchoolDate: sessionForBind.school_date,
    });
    // P2-088: one committed consumption per (session, student, visit) — any party type.
    await assertNoCommitForVisitStudent(db, actor.schoolId, commitSessionId, commitStudentId, commitVisitId);
    // P2-115b: at most one release per student per school date (any session); lock taken above.
    await assertNoReleaseElsewhereToday(db, 'commit', actor.schoolId, commitSessionId, commitStudentId);

    const sm = transitionAuthorization(grant.state as 'active', 'consume', {
      tenantId: actor.tenantId,
      schoolId: actor.schoolId,
      sessionId: String(reservation.session_id),
      actorId: actor.actorId,
      expectedVersion: Number(grant.version),
      currentVersion: Number(grant.version),
      idempotencyKey,
      mode: 'ENHANCED_SECURITY',
    });
    if (!sm.ok) throwDecision(sm.code, sm.message);

    const releaseCommitId = randomUUID();

    const updated = await db.run(
      `UPDATE delegation
       SET state = 'consumed',
           consumption_release_commit_id = ?,
           version = ?
       WHERE id = ? AND version = ? AND state = 'active'`,
      [releaseCommitId, sm.version, grant.id, grant.version],
    );
    void updated;

    // Confirm CAS: if another writer won, fail closed
    const after = await db.get<DelegationRow>(`SELECT * FROM delegation WHERE id = ?`, [grant.id]);
    if (
      !after ||
      String(after.state) !== 'consumed' ||
      String(after.consumption_release_commit_id) !== releaseCommitId
    ) {
      // Revoke or competing commit won
      if (after && String(after.state) === 'revoked') {
        throwDecision('GRANT_REVOKED', 'Revocation won before commit');
      }
      if (after && String(after.state) === 'consumed') {
        throwDecision('ALREADY_CONSUMED', 'Grant already consumed');
      }
      throw new ApiError(409, 'VERSION_CONFLICT', 'Delegation changed during commit');
    }

    try {
      // P2-088 NF-4 (same guard as the party-neutral commit).
      const guarded = await db.run(
        `UPDATE release_reservation SET release_commit_id = ? WHERE id = ? AND release_commit_id IS NULL`,
        [releaseCommitId, reservation.id],
      );
      if (Number(guarded.changes) !== 1) throwDecision('ALREADY_CONSUMED', 'Reservation already committed');
    } catch (err) {
      // P2-088: lost the (session, student, visit) commit race → whole tx rolls back (grant not consumed).
      if (isUniqueViolation(err)) throwDecision('ALREADY_CONSUMED', 'A release is already committed for this visit and student');
      throw err;
    }

    // P2-123j / P2-120f AU-2: delegation-route release.commit after the guarded
    // reservation UPDATE. Replays and lost races write nothing (already returned or threw).
    await auditRelease(db, actor, 'release.commit', String(reservation.id), commitSessionId, {
      reservationId: String(reservation.id),
      releaseCommitId,
      partyType: 'delegate',
      visitPartyId: reservation.visit_party_id ? String(reservation.visit_party_id) : null,
      studentId: commitStudentId,
      visitId: commitVisitId,
      delegationId,
      delegationVersion: Number(after.version),
      route: 'delegation',
    }, 2);

    return {
      releaseCommitId,
      reservationId: String(reservation.id),
      delegationId: String(grant.id),
      studentId: String(grant.student_id),
      authorizationRevision: Number(grant.authorization_revision),
      delegationState: 'consumed',
      replay: false,
      staffAlertRecommended: false,
    };
  });
}

// ----------------------------------------------------------------------------------------------
// P2-088 — party-neutral Enhanced reserve/commit (P2-087 D1-D9 as recommended; R-A routes, S-A schema)
// ----------------------------------------------------------------------------------------------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** P2-112c: canonical lower-case UUID only (validate's visitId). */
const CANONICAL_LOWER_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function isCanonicalLowerUuid(v: unknown): v is string {
  return typeof v === 'string' && CANONICAL_LOWER_UUID_RE.test(v);
}
function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_RE.test(v);
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  return e?.code === '23505' || /UNIQUE constraint failed/i.test(String(e?.message ?? ''));
}

/** P2-088 (invariant 3): one committed consumption per (session, student, visit), any party type. */
async function assertNoCommitForVisitStudent(
  db: DbClient,
  schoolId: string,
  sessionId: string,
  studentId: string,
  visitId: string,
): Promise<void> {
  const hit = await db.get<{ id: string }>(
    `SELECT id FROM release_reservation
     WHERE school_id = ? AND session_id = ? AND student_id = ? AND visit_id = ? AND release_commit_id IS NOT NULL
     LIMIT 1`,
    [schoolId, sessionId, studentId, visitId],
  );
  if (hit) throwDecision('ALREADY_CONSUMED', 'A release is already committed for this visit and student');
}

/** P2-088 (§8, D8 = audit only, no outbox): success audit rows. No restriction detail, no guardian id echoed to clients. */
async function auditRelease(
  db: DbClient,
  actor: ActorContext,
  action: 'release.reserve' | 'release.commit',
  reservationId: string,
  sessionId: string,
  after: Record<string, unknown>,
  stateVersion: number,
): Promise<void> {
  // P2-088 NF-7: state_version is the reservation row's lifecycle version AFTER the write
  // (release_reservation has no version column: 1 = reserved row inserted, 2 = commit written by the
  // guarded UPDATE). Delegate commits also carry the delegation's new version in after_state.
  await insertRawAuditEvent(db, {
    tenantId: actor.tenantId,
    schoolId: actor.schoolId,
    actorId: actor.actorId,
    action,
    entityType: 'release_reservation',
    entityId: reservationId,
    reason: `actor_role=${actor.roles.join(',')}`,
    stateVersion,
    afterState: after,
    sessionId,
  });
}

type PartyReservationRow = ReservationRow & {
  delegation_id: string | null;
  guardian_user_id: string | null;
  visit_party_id: string | null;
};

function partyTypeOf(r: { delegation_id: string | null }): 'guardian' | 'delegate' {
  return r.delegation_id ? 'delegate' : 'guardian';
}

/** D7: partyType only — guardianUserId is never echoed. */
function visitReserveResponse(r: PartyReservationRow, replay: boolean) {
  return {
    reservationId: String(r.id),
    partyType: partyTypeOf(r),
    delegationId: r.delegation_id ? String(r.delegation_id) : null,
    studentId: String(r.student_id),
    visitId: r.visit_id ? String(r.visit_id) : null,
    sessionId: String(r.session_id),
    edgeEpoch: Number(r.edge_epoch),
    expiresAt: isoTs(r.expires_at),
    releaseCommitId: r.release_commit_id ? String(r.release_commit_id) : null,
    replay,
  };
}

function validationError(message: string): never {
  throw new ApiError(422, 'VALIDATION', message);
}

/**
 * P2-088 / D2 (R-A): POST /v1/visits/{visitId}/students/{studentId}/reserve-release.
 * Party comes from the recorded visit_party row (guardian or delegate), never from the client.
 * Order: VALIDATION, session NOT_FOUND, MODE_NOT_ENHANCED, STALE_EPOCH, visit NOT_FOUND,
 * VISIT_SESSION_MISMATCH, VISIT_DISASSOCIATED, VISIT_MISMATCH (link a/b, then recorded party c),
 * delegate only: DELEGATION_DATE_MISMATCH / grant decision, then ALREADY_CONSUMED. All re-checked in
 * the write tx; any refusal writes nothing.
 */
export async function reserveVisitRelease(
  db: DbClient,
  actor: ActorContext,
  visitId: string,
  studentId: string,
  body: { sessionId?: unknown; authorizationRevision?: unknown; edgeEpoch?: unknown } | null | undefined,
  idempotencyKey: string,
) {
  const b = (body ?? {}) as Record<string, unknown>;
  const allowed = new Set(['sessionId', 'authorizationRevision', 'edgeEpoch']);
  for (const k of Object.keys(b)) if (!allowed.has(k)) validationError(`Unknown field: ${k}`);
  if (!isUuid(b.sessionId)) validationError('sessionId must be a uuid');
  if (!Number.isInteger(b.edgeEpoch)) validationError('edgeEpoch must be an integer');
  if (b.authorizationRevision != null && !Number.isInteger(b.authorizationRevision)) {
    validationError('authorizationRevision must be an integer');
  }
  const sessionId = b.sessionId as string;
  // P2-131a6 NF-33: visit found in this school/session (Enhanced) and terminal -> 409 INVALID_TRANSITION
  // before STUDENT_UNAVAILABLE / VISIT_MISMATCH / ALREADY_CONSUMED. Re-checked in the write tx (check()).
  await refuseTerminalVisitInScope(db, actor.schoolId, visitId, { sessionId, requireEnhanced: true });
  await assertStudentAvailable(db,actor.schoolId,sessionId,studentId);
  const edgeEpoch = Number(b.edgeEpoch);
  const requestRevision = b.authorizationRevision == null ? null : Number(b.authorizationRevision);
  if (!isUuid(visitId)) throw new ApiError(404, 'NOT_FOUND', 'Visit not found');
  if (!isUuid(studentId)) visitMismatch('Visit is not linked to the student');
  // P2-123l C11: canonicalize path UUIDs so the audit row records the server id, not client case.
  visitId = visitId.toLowerCase();
  studentId = studentId.toLowerCase();

  // P2-088 NF-5: the stored key is scoped to (actor, student, visit) so the same Idempotency-Key from
  // another actor, or for another student/visit, never replays someone else's reservation. The column
  // keeps its UNIQUE (school_id, idempotency_key); the namespaced value cannot collide with raw keys
  // written by the delegation route.
  const scopedKey = `p2088:${actor.actorId}:${studentId}:${visitId}:${idempotencyKey}`;
  const existing = await db.get<PartyReservationRow>(
    `SELECT * FROM release_reservation
     WHERE school_id = ? AND idempotency_key = ? AND student_id = ? AND visit_id = ?`,
    [actor.schoolId, scopedKey, studentId, visitId],
  );
  if (existing?.invalidated_at != null) throwDecision('RESERVATION_EXPIRED','Release permission was invalidated by return to class');
  if (existing) {await assertCachedReleaseUsable(db,actor.schoolId,{reservationId:existing.id});return visitReserveResponse(existing, true);}

  const session = await loadSessionMode(db, actor, sessionId);
  if (session.mode !== 'ENHANCED_SECURITY') {
    throwDecision('MODE_NOT_ENHANCED', 'Reservation/commit protocol is Enhanced-only');
  }
  const epoch = await activeEdgeEpoch(db, actor.schoolId);
  if (edgeEpoch !== epoch) throwDecision('STALE_EPOCH', 'Edge epoch mismatch');

  /** Full check; returns the party and (delegate) grant revision to store. */
  const check = async (): Promise<{ party: RecordedParty; revision: number }> => {
    await assertVisitScope(db, actor, { visitId, sessionId, studentId });
    await assertStudentAvailable(db,actor.schoolId,sessionId,studentId);
    await assertVisitNotDisassociated(db, actor.schoolId, visitId);
    await assertVisitStudentLink(db, actor.schoolId, sessionId, visitId, studentId);
    const party = await resolveRecordedParty(db, actor.schoolId, visitId, studentId);
    let revision: number;
    if (party.kind === 'delegate') {
      const grant = await loadDelegation(db, actor, party.delegationId);
      assertDelegationDate(grant.school_date, session.school_date);
      const decision = decideReserve({
        grantState: grant.state as ProtocolGrantState,
        grantSchoolId: String(grant.school_id),
        grantSessionSchoolOk: session.school_id === actor.schoolId,
        grantAuthorizationRevision: Number(grant.authorization_revision),
        requestSchoolId: actor.schoolId,
        requestAuthorizationRevision: requestRevision ?? Number(grant.authorization_revision),
        edgeEpoch,
        activeEdgeEpoch: epoch,
        sessionMode: session.mode,
      });
      if (!decision.ok) throwDecision(decision.code, decision.message);
      revision = Number(grant.authorization_revision);
    } else {
      // P2-088 (Architect Q-B): guardian rows have no grant revision; always store 0 and ignore the
      // request value. E (confirmed): the date check above runs only for a delegate party, after
      // VISIT_MISMATCH (party resolution).
      revision = 0;
    }
    await assertNoCommitForVisitStudent(db, actor.schoolId, sessionId, studentId, visitId);
    return { party, revision };
  };

  await check();
  const ttl = DEFAULT_RESERVATION_TTL_MS;
  const expiresAt = new Date(Date.now() + ttl).toISOString();
  const reservationId = randomUUID();

  try {
  await db.transaction(async () => {
    // NF-20: advisory student lock first, then the visit-party row lock (same global order as return-to-class).
    await lockStudentRelease(db, actor.schoolId, studentId);
    await lockVisitParty(db, visitId, studentId);
    const { party, revision } = await check();
    const link = await db.get<{ student_id: string; visit_id: string }>(
      `SELECT student_id, visit_id FROM visit_student WHERE visit_id = ? AND student_id = ?`,
      [visitId, studentId],
    );
    if (link) {
      studentId = String(link.student_id);
      visitId = String(link.visit_id);
    }
    await db.run(
      `INSERT INTO release_reservation
        (id, tenant_id, school_id, session_id, delegation_id, guardian_user_id, visit_party_id, student_id, visit_id,
         authorization_revision, edge_epoch, idempotency_key, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        reservationId,
        actor.tenantId,
        actor.schoolId,
        sessionId,
        party.kind === 'delegate' ? party.delegationId : null,
        party.kind === 'guardian' ? party.guardianUserId : null,
        party.visitPartyId,
        studentId,
        visitId,
        revision,
        edgeEpoch,
        scopedKey,
        expiresAt,
      ],
    );
    await auditRelease(db, actor, 'release.reserve', reservationId, sessionId, {
      reservationId,
      partyType: party.kind,
      visitPartyId: party.visitPartyId,
      studentId,
      visitId,
    }, 1);
  });
  } catch (err) {
    // P2-088 NF-8: concurrent same-actor/same-key reserve — the loser replays the winner's row.
    if (isUniqueViolation(err)) {
      const won = await db.get<PartyReservationRow>(
        `SELECT * FROM release_reservation WHERE school_id = ? AND idempotency_key = ? AND student_id = ? AND visit_id = ?`,
        [actor.schoolId, scopedKey, studentId, visitId],
      );
      if (won) {await assertCachedReleaseUsable(db,actor.schoolId,{reservationId:won.id});return visitReserveResponse(won, true);}
    }
    throw err;
  }

  const row = await db.get<PartyReservationRow>(`SELECT * FROM release_reservation WHERE id = ?`, [reservationId]);
  return visitReserveResponse(row!, false);
}

/**
 * P2-088 / D2 (R-A): POST /v1/release-reservations/{reservationId}/commit-consumption.
 * In one tx: reservation (404 RESERVATION_UNKNOWN), mode, expiry, already committed, visit binding,
 * recorded party still the reservation's party (id AND identity — QR overwrite updates the row in
 * place) and still eligible, one commit per (session, student, visit). Delegate party: grant consumed
 * with the same CAS as the delegation route. Guardian party: no grant; the consumption IS the
 * reservation's release_commit_id (S-A). Any refusal writes nothing.
 */
export async function commitReservation(
  db: DbClient,
  actor: ActorContext,
  reservationId: string,
  body: unknown,
  idempotencyKey: string,
) {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b !== 'object' || Array.isArray(b)) validationError('Body must be an object');
  for (const k of Object.keys(b)) validationError(`Unknown field: ${k}`);
  if (!isUuid(reservationId)) throwDecision('RESERVATION_UNKNOWN', 'Unknown reservation');
  void idempotencyKey;

  try {
    return await db.transaction(async () => {
      // P2-088 NF-4 / NF-20: advisory per-student lock FIRST (same order as return-to-class), then the
      // reservation row lock. A concurrent loser waits, then reads the winner's commit and fails with
      // 409 ALREADY_CONSUMED instead of a later party-check code.
      const preLock = await db.get<{ student_id: string }>(
        `SELECT student_id FROM release_reservation WHERE id = ? AND school_id = ?`,
        [reservationId, actor.schoolId],
      );
      if (preLock) await lockStudentRelease(db, actor.schoolId, String(preLock.student_id));
      await db.run(`UPDATE release_reservation SET expires_at = expires_at WHERE id = ? AND school_id = ?`, [reservationId, actor.schoolId]);
      const r = await db.get<PartyReservationRow>(
        `SELECT * FROM release_reservation WHERE id = ? AND school_id = ?`,
        [reservationId, actor.schoolId],
      );
      if (!r) throwDecision('RESERVATION_UNKNOWN', 'Unknown reservation');
      if (r.invalidated_at != null) throwDecision('RESERVATION_EXPIRED','Release permission was invalidated by return to class');
      // P2-131a6 NF-33: the reservation's visit is found; a terminal visit refuses before STUDENT_UNAVAILABLE,
      // expiry and ALREADY_CONSUMED. Same tx as the write; assertVisitScope re-checks below.
      if (r.visit_id != null && String(r.visit_id) !== '') {
        await refuseTerminalVisitInScope(db, actor.schoolId, String(r.visit_id), { sessionId: String(r.session_id) });
      }
      // P2-115b: per-student release lock before any further read (see commitConsumption).
      await lockStudentRelease(db, actor.schoolId, String(r.student_id));
      await assertStudentAvailable(db,actor.schoolId,String(r.session_id),String(r.student_id));
      const session = await loadSessionMode(db, actor, String(r.session_id));
      if (session.mode !== 'ENHANCED_SECURITY') {
        throwDecision('MODE_NOT_ENHANCED', 'Reservation/commit protocol is Enhanced-only');
      }
      if (new Date(isoTs(r.expires_at)).getTime() < Date.now()) {
        throwDecision('RESERVATION_EXPIRED', 'Reservation expired');
      }
      if (r.release_commit_id) throwDecision('ALREADY_CONSUMED', 'Reservation already committed');
      if (r.visit_id == null || String(r.visit_id) === '') {
        throw new ApiError(409, 'RESERVATION_VISIT_MISSING', 'Reservation has no visit; cannot commit Enhanced consumption');
      }
      const visitId = String(r.visit_id);
      const sessionId = String(r.session_id);
      const studentId = String(r.student_id);

      await assertVisitScope(db, actor, { visitId, sessionId, studentId });
      await assertVisitNotDisassociated(db, actor.schoolId, visitId);
      await assertVisitStudentLink(db, actor.schoolId, sessionId, visitId, studentId);
      const party = await resolveRecordedParty(db, actor.schoolId, visitId, studentId);
      const sameParty =
        (r.visit_party_id == null || String(r.visit_party_id) === party.visitPartyId) &&
        (party.kind === 'delegate'
          ? r.delegation_id != null && String(r.delegation_id) === party.delegationId
          : r.guardian_user_id != null && String(r.guardian_user_id) === party.guardianUserId);
      if (!sameParty) visitMismatch('Recorded arriving party changed since the reservation');
      await assertNoCommitForVisitStudent(db, actor.schoolId, sessionId, studentId, visitId);
      // P2-115b: at most one release per student per school date (any session); lock taken above.
      await assertNoReleaseElsewhereToday(db, 'commit', actor.schoolId, sessionId, studentId);

      const releaseCommitId = randomUUID();
      let delegationState: 'consumed' | null = null;
      let delegationVersion: number | null = null;
      if (party.kind === 'delegate') {
        const grant = await loadDelegation(db, actor, party.delegationId);
        assertDelegationDate(grant.school_date, session.school_date);
        const decision = decideCommit({
          reservationFound: true,
          reservationSchoolId: String(r.school_id),
          reservationExpired: false,
          reservationAlreadyCommitted: false,
          existingCommitForIdempotency: false,
          grantState: grant.state as ProtocolGrantState,
          grantAuthorizationRevision: Number(grant.authorization_revision),
          reservationAuthorizationRevision: Number(r.authorization_revision),
          requestSchoolId: actor.schoolId,
          sessionMode: session.mode,
        });
        if (!decision.ok) throwDecision(decision.code, decision.message);
        const sm = transitionAuthorization(grant.state as 'active', 'consume', {
          tenantId: actor.tenantId,
          schoolId: actor.schoolId,
          sessionId,
          actorId: actor.actorId,
          expectedVersion: Number(grant.version),
          currentVersion: Number(grant.version),
          idempotencyKey,
          mode: 'ENHANCED_SECURITY',
        });
        if (!sm.ok) throwDecision(sm.code, sm.message);
        const res = await db.run(
          `UPDATE delegation SET state = 'consumed', consumption_release_commit_id = ?, version = ?
           WHERE id = ? AND version = ? AND state = 'active'`,
          [releaseCommitId, sm.version, grant.id, grant.version],
        );
        void res;
        const after = await db.get<DelegationRow>(`SELECT * FROM delegation WHERE id = ?`, [grant.id]);
        if (!after || String(after.state) !== 'consumed' || String(after.consumption_release_commit_id) !== releaseCommitId) {
          if (after && String(after.state) === 'revoked') throwDecision('GRANT_REVOKED', 'Revocation won before commit');
          if (after && String(after.state) === 'consumed') throwDecision('ALREADY_CONSUMED', 'Grant already consumed');
          throw new ApiError(409, 'VERSION_CONFLICT', 'Delegation changed during commit');
        }
        delegationState = 'consumed';
        delegationVersion = Number(after.version);
      }

      // P2-088 NF-4: guarded write — only the first commit of this reservation sets release_commit_id.
      // On pg the concurrent loser blocks on the row, re-evaluates `release_commit_id IS NULL` after the
      // winner commits, updates 0 rows and fails closed with 409 ALREADY_CONSUMED (contract d795e9f lists
      // ALREADY_CONSUMED for commit, not STALE_VERSION); the throw rolls back the whole tx (no audit row,
      // no consumption).
      const guarded = await db.run(
        `UPDATE release_reservation SET release_commit_id = ? WHERE id = ? AND release_commit_id IS NULL`,
        [releaseCommitId, r.id],
      );
      if (Number(guarded.changes) !== 1) throwDecision('ALREADY_CONSUMED', 'Reservation already committed');
      await auditRelease(db, actor, 'release.commit', String(r.id), sessionId, {
        reservationId: String(r.id),
        releaseCommitId,
        partyType: party.kind,
        visitPartyId: party.visitPartyId,
        studentId,
        visitId,
        delegationVersion: delegationVersion,
      }, 2);
      return {
        releaseCommitId,
        reservationId: String(r.id),
        partyType: party.kind,
        delegationId: party.kind === 'delegate' ? party.delegationId : null,
        studentId,
        visitId,
        delegationState,
        replay: false,
        staffAlertRecommended: false,
      };
    });
  } catch (err) {
    if (isUniqueViolation(err)) throwDecision('ALREADY_CONSUMED', 'A release is already committed for this visit and student');
    throw err;
  }
}
