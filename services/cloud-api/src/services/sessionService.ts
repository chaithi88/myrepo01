import { v4 as uuidv4 } from 'uuid';
import type { OperatingMode } from '@rideguard/domain';
import type { DbClient } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { ApiError } from '../util/errors.js';
import { assertRequestTextMaxLength } from '../util/textLimits.js';
import { assertSchoolDate } from '../util/schoolDate.js';
import { schoolDateOnly } from '../util/dbTime.js';
import { insertSuccessAuditEvent } from '../util/auditEvent.js';

export interface SessionRow {
  id: string;
  tenant_id: string;
  school_id: string;
  school_date: string;
  mode: string;
  policy_revision: number;
  status: string;
  version: number;
}

function toSessionDto(row: SessionRow) {
  return {
    sessionId: row.id,
    schoolId: row.school_id,
    // P2-104 (QA O-3): contract `format: date` → YYYY-MM-DD on every driver (pg/PGlite DATE is a Date).
    schoolDate: schoolDateOnly(row.school_date),
    mode: row.mode,
    status: row.status,
    version: Number(row.version),
    policyRevision: Number(row.policy_revision),
  };
}

export async function listSessions(
  db: DbClient, actor: ActorContext) {
  const rows = await db.all<SessionRow>(
    `SELECT * FROM dismissal_session WHERE school_id = ? AND tenant_id = ? ORDER BY school_date DESC, created_at DESC`,
    [actor.schoolId, actor.tenantId],
  );
  return rows.map(toSessionDto);
}

export async function createSession(
  db: DbClient,
  actor: ActorContext,
  body: {
    schoolId: string;
    schoolDate: string;
    mode: OperatingMode;
    policyRevision: number;
  },
) {
  if (body.schoolId !== actor.schoolId) {
    throw new ApiError(403, 'CROSS_SCHOOL_DENIED', 'schoolId must match X-School-Id membership');
  }
  if (body.mode !== 'STANDARD' && body.mode !== 'ENHANCED_SECURITY') {
    throw new ApiError(400, 'INVALID_MODE', 'mode must be STANDARD or ENHANCED_SECURITY');
  }
  // P2-066: strict calendar date before the DB (pg would 500 on 2026-02-30).
  assertSchoolDate(body.schoolDate);

  const school = await db.get<{ id: string; policy_revision: number }>(
    `SELECT id, policy_revision FROM school WHERE id = ? AND tenant_id = ?`,
    [actor.schoolId, actor.tenantId],
  );
  if (!school) {
    throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in tenant');
  }

  const id = uuidv4();
  await db.transaction(async () => {
    await db.run(
      `INSERT INTO dismissal_session
        (id, tenant_id, school_id, school_date, mode, policy_revision, status, version)
       VALUES (?, ?, ?, ?, ?, ?, 'draft', 1)`,
      [id, actor.tenantId, actor.schoolId, body.schoolDate, body.mode, body.policyRevision],
    );
    // Default lane for M1 slice
    await db.run(`INSERT INTO lane (id, school_id, session_id, capacity) VALUES (?, ?, ?, ?)`, [
      'lane-1',
      actor.schoolId,
      id,
      6,
    ]);
    await db.run(
      `INSERT INTO audit_event
        (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, outcome, state_version)
       VALUES (?, ?, ?, ?, 'create_session', 'dismissal_session', ?, 'success', 1)`,
      [uuidv4(), actor.tenantId, actor.schoolId, actor.actorId, id],
    );
  });

  const row = (await db.get<SessionRow>(`SELECT * FROM dismissal_session WHERE id = ? AND school_id = ?`, [
    id,
    actor.schoolId,
  ]))!;
  return toSessionDto(row);
}

function sessionDateActive(): ApiError { return new ApiError(409,'SESSION_DATE_ACTIVE','An active session already exists for this school date'); }
function operationalDateViolation(e:unknown):boolean {
 const x=e as {code?:string;message?:string}; return String(x.message).includes('dismissal_session_one_operational_date') || /UNIQUE constraint failed: dismissal_session.school_id, dismissal_session.school_date/.test(String(x.message));
}
async function assertOperationalSlot(db:DbClient,row:SessionRow):Promise<void>{
 const other=await db.get<{id:string}>(`SELECT id FROM dismissal_session WHERE school_id = ? AND school_date = ? AND id <> ? AND status IN ('active','reopened')`,[row.school_id,row.school_date,row.id]);
 if(other) throw sessionDateActive();
}

export async function startSession(
  db: DbClient,
  actor: ActorContext,
  sessionId: string,
  expectedVersion: number,
) {
  const row = await db.get<SessionRow>(
    `SELECT * FROM dismissal_session WHERE id = ? AND school_id = ? AND tenant_id = ?`,
    [sessionId, actor.schoolId, actor.tenantId],
  );
  if (!row) {
    throw new ApiError(404, 'SESSION_NOT_FOUND', 'Session not found in school scope');
  }
  if (Number(row.version) !== expectedVersion) {
    throw new ApiError(
      409,
      'VERSION_CONFLICT',
      `expected version ${expectedVersion} but aggregate is at ${row.version}`,
    );
  }
  if (row.status !== 'draft' && row.status !== 'ready') {
    throw new ApiError(409, 'INVALID_STATE', `Cannot start session from status ${row.status}`);
  }

  await assertOperationalSlot(db,row);
  const closedDated = await db.get<{id:string}>(`SELECT id FROM dismissal_session WHERE school_id = ? AND school_date = ? AND id <> ? AND status = 'closed'`,[row.school_id,row.school_date,row.id]);
  if(closedDated) throw new ApiError(409,'INVALID_STATE','Reopen the existing dated session instead of starting a replacement');
  const nextVersion = Number(row.version) + 1;
  // P2-073 + AU-3: wrap the guarded start UPDATE, audit INSERT, and result re-read in one
  // transaction. changes !== 1 → existing 409 STALE_VERSION (or sessionDateActive on the date
  // unique violation). A failed audit rolls the start back.
  return await db.transaction(async () => {
    let startRun;
    try { startRun = await db.run(
      `UPDATE dismissal_session SET status = 'active', version = ?
       WHERE id = ? AND school_id = ? AND version = ? AND status IN ('draft', 'ready')`,
      [nextVersion, sessionId, actor.schoolId, expectedVersion],
    );
    } catch(e) { if(operationalDateViolation(e)) throw sessionDateActive(); throw e; }
    if (startRun.changes !== 1) {
      throw new ApiError(409, 'STALE_VERSION', 'Session version changed before start');
    }

    const updated = (await db.get<SessionRow>(`SELECT * FROM dismissal_session WHERE id = ?`, [sessionId]))!;
    await insertSuccessAuditEvent(db, {
      tenantId: actor.tenantId,
      schoolId: actor.schoolId,
      actorId: actor.actorId,
      action: 'session.started',
      entityType: 'dismissal_session',
      entityId: String(updated.id),
      reason: 'session_started',
      stateVersion: Number(updated.version),
      sessionId: String(updated.id),
      beforeState: { status: String(row.status), version: Number(row.version) },
      afterState: {
        status: String(updated.status),
        version: Number(updated.version),
        schoolDate: schoolDateOnly(updated.school_date),
        mode: updated.mode,
        policyRevision: Number(updated.policy_revision),
        actorRole: String(actor.roles[0] ?? ''),
      },
    });
    return toSessionDto(updated);
  });
}

const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getSessionScoped(
  db: DbClient, actor: ActorContext, sessionId: string): Promise<SessionRow>  {
  // NF-19: existing 404 SESSION_NOT_FOUND, before the uuid column read (pg/PGlite 500).
  if (!SESSION_ID_RE.test(sessionId)) {
    throw new ApiError(404, 'SESSION_NOT_FOUND', 'Session not found in school scope');
  }
  const row = await db.get<SessionRow>(
    `SELECT * FROM dismissal_session WHERE id = ? AND school_id = ? AND tenant_id = ?`,
    [sessionId, actor.schoolId, actor.tenantId],
  );
  if (!row) {
    throw new ApiError(404, 'SESSION_NOT_FOUND', 'Session not found in school scope');
  }
  return row;
}

const TERMINAL_DISPOSITIONS = new Set([
  'handed_over',
  'dismissed_other_method',
  'absent',
  'held',
]);
/** The contract's non-terminal dismissal states (DispositionIncompleteError.remainingStudents[].state). */
const NON_TERMINAL_DISPOSITIONS = new Set([
  'expected',
  'staging_requested',
  'staging_acknowledged',
  'ready_for_pickup',
  'release_authorized',
]);
const RECONCILED_VISIT_STATES = new Set(['exited', 'cancelled']);
const CLOSE_KEYS = new Set(['expectedVersion', 'reconciliationReportId', 'unresolvedCaseAcknowledgements']);
const REOPEN_KEYS = new Set(['expectedVersion', 'reason', 'reasonExplanation']);
const REOPEN_REASONS = new Set(['Closed before all dispositions were confirmed','Reconciliation found a late correction','Unresolved case needs an audited follow-up in session','Other']);
const ACK_KEYS = new Set(['caseId', 'reasonForRemainingOpen', 'nextFollowUp']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CUSTODY_TEXT_KEYS = new Set([
  'restrictionDetail',
  'custodyNarrative',
  'custodyText',
  'custodyDetail',
  'narrative',
]);
const FORBIDDEN_CLOSE_EFFECT_KEYS = new Set([
  'markCollected',
  'clearHold',
  'resolveCase',
  'handoffStatus',
  'authorizeExit',
  'confirmPhysicalHandoff',
  'grantGuardianAuthority',
]);

function asObject(body: unknown, label: string): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(422, 'VALIDATION', `${label} body must be a JSON object`);
  }
  return body as Record<string, unknown>;
}

function rejectCustodyAndEffects(body: Record<string, unknown>, allowed: Set<string>): void {
  for (const key of Object.keys(body)) {
    if (CUSTODY_TEXT_KEYS.has(key)) {
      throw new ApiError(422, 'RESTRICTION_DETAIL_FORBIDDEN', 'Clients must not send custody text');
    }
    if (FORBIDDEN_CLOSE_EFFECT_KEYS.has(key)) {
      throw new ApiError(
        422,
        'CLOSE_EFFECT_FORBIDDEN',
        'Close and reopen do not clear holds, resolve cases, or mark collected',
      );
    }
    if (!allowed.has(key)) {
      throw new ApiError(422, 'VALIDATION', `Unexpected field ${key}`);
    }
  }
}

function requireExpectedVersion(value: unknown): number {
  if (value === undefined || value === null) {
    // Same pattern as POST /v1/memberships (P2-034b): missing version is 409 VERSION_REQUIRED.
    throw new ApiError(409, 'VERSION_REQUIRED', 'expectedVersion is required');
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new ApiError(422, 'VALIDATION', 'expectedVersion must be an integer >= 1');
  }
  return value;
}

function requireSchoolAdmin(actor: ActorContext): void {
  if (!actor.roles.includes('school_admin')) {
    throw new ApiError(403, 'ROLE_DENIED', 'Only school_admin may close or reopen a session');
  }
}

interface DispositionRow {
  id: string;
  student_id: string;
  state: string;
  held_responsible_staff_id?: string | null;
}

interface VisitStateRow {
  id: string;
  state: string;
}

interface BatchStateRow {
  id: string;
  state: string;
}

interface OpenCaseRow {
  id: string;
  state: string;
  owner_user_id: string | null;
}

export interface UnresolvedCaseAcknowledgement {
  caseId: string;
  reasonForRemainingOpen: string;
  nextFollowUp: string;
}

export interface AcknowledgementRecord {
  caseId: string;
  acknowledgingActorId: string;
  acknowledgedAt: string;
  reasonForRemainingOpen: string;
  nextFollowUp: string;
  clearsHold: false;
  resolvesCase: false;
  marksCollected: false;
}

export interface ClosureReport {
  closureReportId: string;
  sessionId: string;
  schoolId: string;
  closedByActorId: string;
  closedAt: string;
  sessionVersionClosed: number;
  reconciliationReportId: string;
  studentDispositionCounts: Array<{ disposition: string; count: number }>;
  acknowledgements: AcknowledgementRecord[];
  immutable: true;
  unresolvedCasesRemainOpen: true;
  clearsHolds: false;
  marksCollected: false;
}

/**
 * Named responsible staff for a held student. Stored on student_dismissal by
 * POST /v1/dismissals/{id}/hold (responsibleStaffId). The person must still hold an
 * active staff membership at this school when the session closes.
 */
async function namedHoldStaff(
  db: DbClient,
  actor: ActorContext,
  staffId: string | null,
): Promise<string | null> {
  if (!staffId) return null;
  const member = await db.get<{ roles_json: unknown }>(
    `SELECT m.roles_json AS roles_json FROM membership m
     WHERE m.user_id = ? AND m.school_id = ? AND m.tenant_id = ? AND m.deactivated_at IS NULL`,
    [staffId, actor.schoolId, actor.tenantId],
  );
  if (!member) return null;
  return hasStaffRole(member.roles_json) ? staffId : null;
}

const STAFF_ROLE_SET = new Set([
  'school_admin',
  'rcc_operator',
  'classroom_staff',
  'pickup_staff',
  'enhanced_verifier',
  'exception_operator',
]);

export function hasStaffRole(raw: unknown): boolean {
  let roles: string[] = [];
  if (Array.isArray(raw)) roles = raw.map(String);
  else if (typeof raw === 'string') {
    const text = raw.trim();
    if (text.startsWith('[')) {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) roles = parsed.map(String);
      } catch {
        roles = [];
      }
    } else if (text.startsWith('{') && text.endsWith('}')) {
      roles = text.slice(1, -1).split(',').map((x) => x.replace(/^"|"$/g, '').trim());
    }
  }
  return roles.some((role) => STAFF_ROLE_SET.has(role));
}

function parseAcknowledgements(value: unknown): UnresolvedCaseAcknowledgement[] {
  if (!Array.isArray(value)) {
    throw new ApiError(422, 'VALIDATION', 'unresolvedCaseAcknowledgements must be an array');
  }
  const out: UnresolvedCaseAcknowledgement[] = [];
  for (const item of value) {
    const row = asObject(item, 'acknowledgement');
    rejectCustodyAndEffects(row, ACK_KEYS);
    const caseId = row.caseId;
    const reasonForRemainingOpen = row.reasonForRemainingOpen;
    const nextFollowUp = row.nextFollowUp;
    if (typeof caseId !== 'string' || !caseId) {
      throw new ApiError(422, 'VALIDATION', 'acknowledgement caseId is required');
    }
    if (typeof reasonForRemainingOpen !== 'string' || !reasonForRemainingOpen.trim()) {
      throw new ApiError(422, 'VALIDATION', 'acknowledgement reasonForRemainingOpen is required');
    }
    if (typeof nextFollowUp !== 'string' || !nextFollowUp.trim()) {
      throw new ApiError(422, 'VALIDATION', 'acknowledgement nextFollowUp is required');
    }
    // P2-065: same 500 code-point cap and counting as P2-059c (textLimits). Over → 422 VALIDATION,
    // never truncated; parsed before any read or write. Required-field rules above are unchanged.
    assertRequestTextMaxLength(reasonForRemainingOpen, 'acknowledgement reasonForRemainingOpen');
    assertRequestTextMaxLength(nextFollowUp, 'acknowledgement nextFollowUp');
    out.push({ caseId, reasonForRemainingOpen, nextFollowUp });
  }
  return out;
}

/**
 * Close a session. school_admin only (enforced here and on the route).
 * Contract: docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md (P2-041 on main).
 * reconciliationReportId is stored and is not proof of reconciliation.
 * Does not resolve cases, clear holds, mark collected, replay commands,
 * restore consumed authorizations, or change handoff status.
 *
 * P2-042d (A2 atomicity): every precondition read, write, post-write integrity check, and the
 * outbox insert run in ONE transaction. Any failure (including a 500 integrity failure) rolls
 * back the session status/version, closure report, and audit row.
 */
export async function closeSession(
  db: DbClient,
  actor: ActorContext,
  sessionId: string,
  raw: unknown,
) {
  return db.transaction(() => closeSessionInTransaction(db, actor, sessionId, raw));
}

/** PRD-009.2: one entry per non-terminal dismissal, ordered by lower-cased displayName (UTF-16 code units), then studentId. */
async function remainingStudentsFor(
  db: DbClient,
  actor: ActorContext,
  incomplete: DispositionRow[],
): Promise<Array<{ studentId: string; displayName: string; dismissalId: string; state: string }>> {
  const out: Array<{ studentId: string; displayName: string; dismissalId: string; state: string }> = [];
  for (const d of incomplete) {
    const student = await db.get<{ display_name: string }>(
      `SELECT display_name FROM student WHERE id = ? AND school_id = ? AND tenant_id = ?`,
      [d.student_id, actor.schoolId, actor.tenantId],
    );
    out.push({
      studentId: String(d.student_id),
      // Dismissal rows are already school+tenant scoped; a missing student row stays generic.
      displayName: student ? String(student.display_name) : 'Student',
      dismissalId: String(d.id),
      state: String(d.state),
    });
  }
  // Architect ruling R2 (P2-094): displayName.toLowerCase() compared by UTF-16 code units (plain < / >),
  // then studentId the same way. No localeCompare / Intl.Collator, so the order is locale-independent.
  const cu = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  out.sort((a, b) => cu(a.displayName.toLowerCase(), b.displayName.toLowerCase()) || cu(a.studentId, b.studentId));
  return out;
}

async function closeSessionInTransaction(
  db: DbClient,
  actor: ActorContext,
  sessionId: string,
  raw: unknown,
) {
  requireSchoolAdmin(actor);
  const body = asObject(raw, 'close');
  rejectCustodyAndEffects(body, CLOSE_KEYS);
  const expectedVersion = requireExpectedVersion(body.expectedVersion);
  if (typeof body.reconciliationReportId !== 'string' || !UUID_RE.test(body.reconciliationReportId)) {
    throw new ApiError(422, 'VALIDATION', 'reconciliationReportId must be a uuid');
  }
  const reconciliationReportId = body.reconciliationReportId;
  const acknowledgements = parseAcknowledgements(body.unresolvedCaseAcknowledgements);

  const row = await db.get<SessionRow>(
    `SELECT * FROM dismissal_session WHERE id = ? AND school_id = ? AND tenant_id = ?`,
    [sessionId, actor.schoolId, actor.tenantId],
  );
  if (!row) {
    throw new ApiError(404, 'SESSION_NOT_FOUND', 'Session not found in school scope');
  }
  if (Number(row.version) !== expectedVersion) {
    throw new ApiError(
      409,
      'STALE_VERSION',
      `expected version ${expectedVersion} but aggregate is at ${row.version}`,
    );
  }
  if (row.status === 'closed') {
    throw new ApiError(409, 'ALREADY_CLOSED', 'Session already closed');
  }
  if (
    row.status !== 'active' &&
    row.status !== 'ready' &&
    row.status !== 'draft' &&
    row.status !== 'reopened'
  ) {
    throw new ApiError(409, 'INVALID_STATE', `Cannot close session from status ${row.status}`);
  }

  const dismissals = await db.all<DispositionRow>(
    `SELECT id, student_id, state, held_responsible_staff_id FROM student_dismissal
     WHERE session_id = ? AND school_id = ? AND tenant_id = ?`,
    [sessionId, actor.schoolId, actor.tenantId],
  );
  const dispositionReport: Array<{
    dismissalId: string;
    studentId: string;
    state: string;
    responsibleStaffId: string | null;
  }> = [];
  // RG-016 PRD-009.2 (Architect frozen shape, Oct 25): collect EVERY non-terminal dismissal before
  // refusing, and name them in details. Actor school + tenant scope only; names only (no guardian,
  // contact, restriction or custody data); generic message. Refusal writes nothing (txn rolls back).
  // HELD_STAFF_REQUIRED is checked only after this completeness check.
  // Architect ruling R4 (P2-094): a state outside the 5 non-terminal + 4 terminal values is an internal
  // error, never filtered or relabelled. student_dismissal.state has no DB CHECK (schema.sql), so guard
  // here: plain Error → 500 INTERNAL (generic body) and the error is logged by the route error handler;
  // throwing inside the transaction means the session is not closed and nothing is written.
  const unknown = dismissals.filter(
    (d) => !TERMINAL_DISPOSITIONS.has(String(d.state)) && !NON_TERMINAL_DISPOSITIONS.has(String(d.state)),
  );
  if (unknown.length > 0) {
    throw new Error(
      `close refused: student_dismissal has unknown state(s) in session ${sessionId}: ` +
        unknown.map((d) => `${String(d.id)}=${JSON.stringify(String(d.state))}`).join(', '),
    );
  }
  const incomplete = dismissals.filter((d) => !TERMINAL_DISPOSITIONS.has(String(d.state)));
  if (incomplete.length > 0) {
    const remainingStudents = await remainingStudentsFor(db, actor, incomplete);
    throw new ApiError(
      409,
      'DISPOSITION_INCOMPLETE',
      'Session has students without a terminal disposition',
      undefined,
      { remainingCount: remainingStudents.length, remainingStudents },
    );
  }
  for (const dismissal of dismissals) {
    const state = String(dismissal.state);
    let responsibleStaffId: string | null = null;
    if (state === 'held') {
      responsibleStaffId = await namedHoldStaff(
        db,
        actor,
        dismissal.held_responsible_staff_id == null ? null : String(dismissal.held_responsible_staff_id),
      );
      if (!responsibleStaffId) {
        throw new ApiError(
          409,
          'HELD_STAFF_REQUIRED',
          `Held dismissal ${dismissal.id} needs named responsible staff`,
        );
      }
    }
    dispositionReport.push({
      dismissalId: String(dismissal.id),
      studentId: String(dismissal.student_id),
      state,
      responsibleStaffId,
    });
  }

  const visits = await db.all<VisitStateRow>(
    `SELECT id, state FROM vehicle_visit
     WHERE session_id = ? AND school_id = ? AND tenant_id = ?`,
    [sessionId, actor.schoolId, actor.tenantId],
  );
  for (const visit of visits) {
    if (!RECONCILED_VISIT_STATES.has(String(visit.state))) {
      throw new ApiError(
        409,
        'RECONCILIATION_INCOMPLETE',
        `Visit ${visit.id} is ${visit.state} and is not reconciled`,
      );
    }
  }
  const batches = await db.all<BatchStateRow>(
    `SELECT id, state FROM batch
     WHERE session_id = ? AND school_id = ? AND tenant_id = ?`,
    [sessionId, actor.schoolId, actor.tenantId],
  );
  for (const batch of batches) {
    if (String(batch.state) !== 'closed') {
      throw new ApiError(
        409,
        'RECONCILIATION_INCOMPLETE',
        `Batch ${batch.id} is ${batch.state} and is not reconciled`,
      );
    }
  }

  const cases = await db.all<OpenCaseRow>(
    `SELECT id, state, owner_user_id FROM exception_case
     WHERE session_id = ? AND school_id = ? AND tenant_id = ?`,
    [sessionId, actor.schoolId, actor.tenantId],
  );
  const unresolved = cases.filter((item) => String(item.state) !== 'resolved');
  for (const item of unresolved) {
    if (!item.owner_user_id) {
      throw new ApiError(
        409,
        'ACKNOWLEDGEMENT_INCOMPLETE',
        `Unresolved case ${item.id} needs a named owner`,
      );
    }
    const owner = await db.get<{ id: string }>(
      `SELECT u.id AS id FROM app_user u
       JOIN membership m ON m.user_id = u.id
       WHERE u.id = ? AND m.school_id = ? AND m.tenant_id = ? AND m.deactivated_at IS NULL`,
      [item.owner_user_id, actor.schoolId, actor.tenantId],
    );
    if (!owner) {
      throw new ApiError(
        409,
        'ACKNOWLEDGEMENT_INCOMPLETE',
        `Unresolved case ${item.id} owner is not active staff at this school`,
      );
    }
  }
  const ackByCase = new Map<string, UnresolvedCaseAcknowledgement>();
  for (const ack of acknowledgements) {
    if (ackByCase.has(ack.caseId)) {
      throw new ApiError(422, 'VALIDATION', `Duplicate acknowledgement for ${ack.caseId}`);
    }
    ackByCase.set(ack.caseId, ack);
  }
  if (ackByCase.size !== unresolved.length) {
    throw new ApiError(
      409,
      'ACKNOWLEDGEMENT_INCOMPLETE',
      'Each unresolved case needs one acknowledgement and resolved cases must not be acknowledged here',
    );
  }
  for (const item of unresolved) {
    const ack = ackByCase.get(String(item.id));
    if (!ack) {
      throw new ApiError(
        409,
        'ACKNOWLEDGEMENT_INCOMPLETE',
        `Unresolved case ${item.id} needs an acknowledgement`,
      );
    }
  }

  const nextVersion = Number(row.version) + 1;
  const closedAt = new Date().toISOString();
  const reportId = uuidv4();
  const counts = new Map<string, number>();
  for (const item of dispositionReport) {
    counts.set(item.state, (counts.get(item.state) ?? 0) + 1);
  }
  const acknowledgedAt = closedAt;
  const acknowledgementRecords: AcknowledgementRecord[] = acknowledgements.map((ack) => ({
    caseId: ack.caseId,
    acknowledgingActorId: actor.actorId,
    acknowledgedAt,
    reasonForRemainingOpen: ack.reasonForRemainingOpen,
    nextFollowUp: ack.nextFollowUp,
    clearsHold: false,
    resolvesCase: false,
    marksCollected: false,
  }));
  const closureReport: ClosureReport = {
    closureReportId: reportId,
    sessionId,
    schoolId: actor.schoolId,
    closedByActorId: actor.actorId,
    closedAt,
    sessionVersionClosed: nextVersion,
    reconciliationReportId,
    studentDispositionCounts: [...counts.entries()].map(([disposition, count]) => ({ disposition, count })),
    acknowledgements: acknowledgementRecords,
    immutable: true,
    unresolvedCasesRemainOpen: true,
    clearsHolds: false,
    marksCollected: false,
  };
  const auditId = uuidv4();

  const beforeStates = {
    dismissals: dismissals.map((item) => ({ id: String(item.id), state: String(item.state) })),
    cases: cases.map((item) => ({ id: String(item.id), state: String(item.state) })),
  };

  await db.transaction(async () => {
    // P2-073: row-count guard (P2-058/P2-061 D-1 pattern). A concurrent close/reopen that won the
    // version leaves 0 rows here; 409 STALE_VERSION and the throw rolls back the whole close (no
    // closure report, audit, outbox or idempotency record). Status guard added so a stale close can
    // never re-close a row another writer moved.
    const closeRun = await db.run(
      `UPDATE dismissal_session SET status = 'closed', version = ?
       WHERE id = ? AND school_id = ? AND version = ? AND status = ?`,
      [nextVersion, sessionId, actor.schoolId, expectedVersion, String(row.status)],
    );
    if (closeRun.changes !== 1) {
      throw new ApiError(409, 'STALE_VERSION', 'Session version changed before close');
    }
    const updated = await db.get<{ version: number; status: string }>(
      `SELECT version, status FROM dismissal_session WHERE id = ? AND school_id = ?`,
      [sessionId, actor.schoolId],
    );
    if (!updated || Number(updated.version) !== nextVersion || String(updated.status) !== 'closed') {
      throw new ApiError(409, 'STALE_VERSION', 'Session version changed before close');
    }
    await db.run(
      `INSERT INTO audit_event
        (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, outcome, state_version, session_id, recorded_at)
       VALUES (?, ?, ?, ?, 'session_close', 'dismissal_session', ?, 'success', ?, ?, ?)`,
      [auditId, actor.tenantId, actor.schoolId, actor.actorId, sessionId, nextVersion, sessionId, closedAt],
    );
    await db.run(
      `INSERT INTO session_closure_report
        (id, tenant_id, school_id, session_id, closed_by, session_version, report_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        reportId,
        actor.tenantId,
        actor.schoolId,
        sessionId,
        actor.actorId,
        nextVersion,
        JSON.stringify(closureReport),
        closedAt,
      ],
    );
  });

  const afterDismissals = await db.all<DispositionRow>(
    `SELECT id, student_id, state FROM student_dismissal
     WHERE session_id = ? AND school_id = ? AND tenant_id = ?`,
    [sessionId, actor.schoolId, actor.tenantId],
  );
  const afterCases = await db.all<OpenCaseRow>(
    `SELECT id, state, owner_user_id FROM exception_case
     WHERE session_id = ? AND school_id = ? AND tenant_id = ?`,
    [sessionId, actor.schoolId, actor.tenantId],
  );
  const sameDismissals =
    JSON.stringify(beforeStates.dismissals) ===
    JSON.stringify(afterDismissals.map((item) => ({ id: String(item.id), state: String(item.state) })));
  const sameCases =
    JSON.stringify(beforeStates.cases) ===
    JSON.stringify(afterCases.map((item) => ({ id: String(item.id), state: String(item.state) })));
  if (!sameDismissals || !sameCases) {
    throw new ApiError(500, 'INTERNAL', 'Close changed a disposition or exception state');
  }

  const updated = (await db.get<SessionRow>(`SELECT * FROM dismissal_session WHERE id = ?`, [sessionId]))!;
  await insertSessionOutbox(db, {
    eventId: uuidv4(),
    tenantId: actor.tenantId,
    schoolId: actor.schoolId,
    sessionId,
    aggregateId: sessionId,
    aggregateVersion: nextVersion,
    eventType: 'session.closed',
    payload: {
      sessionId,
      schoolId: actor.schoolId,
      tenantId: actor.tenantId,
      closureReportId: reportId,
      reconciliationReportId,
      actorId: actor.actorId,
      actorRole: 'school_admin',
      delegatedRccClose: false,
      closedAt,
      expectedVersion,
      version: nextVersion,
      acknowledgementCount: acknowledgementRecords.length,
      auditId,
      immutable: true,
      clearsHolds: false,
      resolvesCases: false,
      marksCollected: false,
      writesSignalState: false,
    },
  });
  return {
    session: { ...toSessionDto(updated), closureReportId: reportId },
    closureReport,
    audit: {
      auditId,
      actorId: actor.actorId,
      occurredAt: closedAt,
      action: 'session_close',
      entityType: 'dismissal_session',
      entityId: sessionId,
      reason: null,
      outcome: 'success' as const,
      beforeState: String(row.status),
      afterState: 'closed',
    },
  };
}

/**
 * Reopen is a new audited action. It does not rewrite the closure report,
 * replay signal commands, restore consumed authorizations, or change handoff status.
 */
export async function reopenSession(
  db: DbClient,
  actor: ActorContext,
  sessionId: string,
  raw: unknown,
) {
  // P2-042d (A2 atomicity): checks, writes, integrity checks, and outbox in one transaction.
  try { return await db.transaction(() => reopenSessionInTransaction(db, actor, sessionId, raw)); } catch(e) { if(operationalDateViolation(e)) throw sessionDateActive(); throw e; }
}

async function reopenSessionInTransaction(
  db: DbClient,
  actor: ActorContext,
  sessionId: string,
  raw: unknown,
) {
  requireSchoolAdmin(actor);
  const body = asObject(raw, 'reopen');
  rejectCustodyAndEffects(body, REOPEN_KEYS);
  const expectedVersion = requireExpectedVersion(body.expectedVersion);
  if (typeof body.reason !== 'string' || !body.reason.trim()) {
    throw new ApiError(422, 'REASON_REQUIRED', 'reason is required to reopen a session');
  }
  assertRequestTextMaxLength(body.reason, 'reason');
  const reason = body.reason;
  if(!REOPEN_REASONS.has(reason)) throw new ApiError(422,'VALIDATION','reason must be an RCC reopen reason or Other');
  if(reason === 'Other' && (typeof body.reasonExplanation !== 'string' || body.reasonExplanation.trim().length < 10)) throw new ApiError(422,'REASON_EXPLANATION_REQUIRED','Other requires a meaningful explanation');
  if(body.reasonExplanation != null) { if(typeof body.reasonExplanation !== 'string') throw new ApiError(422,'VALIDATION','reasonExplanation must be a string'); assertRequestTextMaxLength(body.reasonExplanation,'reasonExplanation'); }
  const auditReason = reason === 'Other' ? `Other: ${String(body.reasonExplanation).trim()}` : reason;

  const row = await db.get<SessionRow>(
    `SELECT * FROM dismissal_session WHERE id = ? AND school_id = ? AND tenant_id = ?`,
    [sessionId, actor.schoolId, actor.tenantId],
  );
  if (!row) {
    throw new ApiError(404, 'SESSION_NOT_FOUND', 'Session not found in school scope');
  }
  if (Number(row.version) !== expectedVersion) {
    throw new ApiError(
      409,
      'STALE_VERSION',
      `expected version ${expectedVersion} but aggregate is at ${row.version}`,
    );
  }
  if (row.status !== 'closed') {
    throw new ApiError(409, 'NOT_CLOSED', `Cannot reopen session from status ${row.status}`);
  }

  await assertOperationalSlot(db,row);
  const reportsBefore = await db.get<{ c: number; id: string; report_json: string }>(
    `SELECT COUNT(*) AS c FROM session_closure_report WHERE session_id = ? AND school_id = ?`,
    [sessionId, actor.schoolId],
  );
  const priorReport = await db.get<{ id: string; report_json: string }>(
    `SELECT id, report_json FROM session_closure_report
     WHERE session_id = ? AND school_id = ?
     ORDER BY created_at DESC, id DESC`,
    [sessionId, actor.schoolId],
  );
  if (!priorReport) {
    throw new ApiError(409, 'NOT_CLOSED', 'Closed session has no immutable closure report');
  }
  const closureReportId = String(priorReport.id);
  const reportJsonBefore = String(priorReport.report_json);
  const effectsBefore = await reopenEffectSnapshot(db, actor, sessionId);
  const nextVersion = Number(row.version) + 1;
  const reopenedAt = new Date().toISOString();
  const auditId = uuidv4();

  await db.transaction(async () => {
    // P2-073: row-count guard (D-1 pattern); 0 rows → 409 STALE_VERSION, full rollback.
    const reopenRun = await db.run(
      `UPDATE dismissal_session SET status = 'reopened', version = ? WHERE id = ? AND school_id = ? AND version = ? AND status = 'closed'`,
      [nextVersion, sessionId, actor.schoolId, expectedVersion],
    );
    if (reopenRun.changes !== 1) {
      throw new ApiError(409, 'STALE_VERSION', 'Session version changed before reopen');
    }
    const updated = await db.get<{ version: number; status: string }>(
      `SELECT version, status FROM dismissal_session WHERE id = ? AND school_id = ?`,
      [sessionId, actor.schoolId],
    );
    if (!updated || Number(updated.version) !== nextVersion || String(updated.status) !== 'reopened') {
      throw new ApiError(409, 'STALE_VERSION', 'Session version changed before reopen');
    }
    await db.run(
      `INSERT INTO audit_event
        (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, reason, outcome, state_version, before_state, after_state, session_id, recorded_at)
       VALUES (?, ?, ?, ?, 'session_reopen', 'dismissal_session', ?, ?, 'success', ?, 'closed', 'reopened', ?, ?)`,
      [
        auditId,
        actor.tenantId,
        actor.schoolId,
        actor.actorId,
        sessionId,
        auditReason,
        nextVersion,
        sessionId,
        reopenedAt,
      ],
    );
  });

  const reportsAfter = await db.get<{ c: number }>(
    `SELECT COUNT(*) AS c FROM session_closure_report WHERE session_id = ? AND school_id = ?`,
    [sessionId, actor.schoolId],
  );
  if (Number(reportsBefore?.c ?? 0) !== Number(reportsAfter?.c ?? 0)) {
    throw new ApiError(500, 'INTERNAL', 'Reopen changed closure report history');
  }
  const priorAfter = await db.get<{ report_json: string }>(
    `SELECT report_json FROM session_closure_report WHERE id = ?`,
    [closureReportId],
  );
  if (!priorAfter || String(priorAfter.report_json) !== reportJsonBefore) {
    throw new ApiError(500, 'INTERNAL', 'Reopen rewrote the closure report');
  }
  const effectsAfter = await reopenEffectSnapshot(db, actor, sessionId);
  if (effectsAfter !== effectsBefore) {
    throw new ApiError(
      500,
      'INTERNAL',
      'Reopen changed handoff status, an authorization, or replayed a command',
    );
  }

  const updated = (await db.get<SessionRow>(`SELECT * FROM dismissal_session WHERE id = ?`, [sessionId]))!;
  await insertSessionOutbox(db, {
    eventId: uuidv4(),
    tenantId: actor.tenantId,
    schoolId: actor.schoolId,
    sessionId,
    aggregateId: sessionId,
    aggregateVersion: nextVersion,
    eventType: 'session.reopened',
    payload: {
      sessionId,
      schoolId: actor.schoolId,
      tenantId: actor.tenantId,
      closureReportId,
      closureReportUnchanged: true,
      actorId: actor.actorId,
      actorRole: 'school_admin',
      reason,
      auditId,
      expectedVersion,
      version: nextVersion,
      reopenedAt,
      replaysCommands: false,
      restoresConsumedAuthorizations: false,
      changesHandoffStatus: false,
      writesSignalState: false,
    },
  });
  return {
    session: { ...toSessionDto(updated), closureReportId },
    closureReportId,
    closureReportUnchanged: true as const,
    replaysCommands: false as const,
    restoresConsumedAuthorizations: false as const,
    changesHandoffStatus: false as const,
    audit: {
      auditId,
      actorId: actor.actorId,
      occurredAt: reopenedAt,
      action: 'session_reopen',
      entityType: 'dismissal_session',
      entityId: sessionId,
      reason,
      outcome: 'success' as const,
      beforeState: 'closed',
      afterState: 'reopened',
    },
  };
}

/**
 * Reopen must not replay commands, restore consumed authorizations, or change handoff status.
 * Snapshot of the rows those effects would touch, compared before and after reopen.
 */
async function reopenEffectSnapshot(db: DbClient, actor: ActorContext, sessionId: string): Promise<string> {
  const dismissals = await db.all<{ id: string; state: string; version: number; release_commit_id: string | null }>(
    `SELECT id, state, version, release_commit_id FROM student_dismissal
     WHERE session_id = ? AND school_id = ? ORDER BY id`,
    [sessionId, actor.schoolId],
  );
  const delegations = await db.all<{ id: string; state: string; version: number }>(
    `SELECT id, state, version FROM delegation WHERE school_id = ? ORDER BY id`,
    [actor.schoolId],
  );
  const reservations = await db.all<{ id: string; release_commit_id: string | null }>(
    `SELECT id, release_commit_id FROM release_reservation WHERE session_id = ? AND school_id = ? ORDER BY id`,
    [sessionId, actor.schoolId],
  );
  const signals = await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM signal_command`);
  return JSON.stringify({
    dismissals: dismissals.map((r) => [String(r.id), String(r.state), Number(r.version), r.release_commit_id == null ? null : String(r.release_commit_id)]),
    delegations: delegations.map((r) => [String(r.id), String(r.state), Number(r.version)]),
    reservations: reservations.map((r) => [String(r.id), r.release_commit_id == null ? null : String(r.release_commit_id)]),
    signals: Number(signals?.c ?? 0),
  });
}

async function insertSessionOutbox(
  db: DbClient,
  input: {
    eventId: string;
    tenantId: string;
    schoolId: string;
    sessionId: string;
    aggregateId: string;
    aggregateVersion: number;
    eventType: string;
    payload: Record<string, unknown>;
  },
): Promise<void> {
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
