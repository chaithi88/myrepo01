/**
 * Parent pickup-plan read + change-request (TASK-P2-020a).
 * Cancel + decide CAS (TASK-P2-029a) follows
 * docs/architecture/PICKUP_PLAN_CHANGE_SEMANTICS.md — do not invent transitions.
 * School-scoped, relationship-gated. Synthetic only. No bay fields.
 *
 * Demo policy (documented):
 * - Methods car|walker + request_plan_change + within cutoff → apply immediately.
 * - Method bus OR past cutoff (school-local 13:30 default) → pending_school_review
 *   (does not silently mutate the live plan).
 * - Cancel: pending_school_review → cancelled only. Never mutates pickup_plan.
 * - Never grants cross-school / unrelated student access.
 */
import { randomUUID } from 'node:crypto';
import type { ActorContext } from '../auth/actor.js';
import type { DbClient } from '../db/types.js';
import { ApiError } from '../util/errors.js';
import { assertRequestTextMaxLength } from '../util/textLimits.js';

/**
 * P2-042 (P2-040 cancel defect, Postgres): DATE columns come back from pg/PGlite as JS Date
 * objects, and String(Date) is not a YYYY-MM-DD key (cancel then failed with a 500 on the
 * plan_date lookup). Normalize to the calendar date. node-postgres parses DATE at local
 * midnight; PGlite at UTC midnight; sqlite returns the string unchanged.
 */
export function planDateOnly(value: unknown): string {
  if (value instanceof Date) {
    const utcMidnight = value.getUTCHours() === 0 && value.getUTCMinutes() === 0 && value.getUTCSeconds() === 0;
    const y = utcMidnight ? value.getUTCFullYear() : value.getFullYear();
    const m = (utcMidnight ? value.getUTCMonth() : value.getMonth()) + 1;
    const d = utcMidnight ? value.getUTCDate() : value.getDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return String(value ?? '').slice(0, 10);
}
import { eligibleStudentIds, requireActiveRelationship } from './guardianService.js';
import { isValidSchoolDate } from '../util/schoolDate.js';

export const DEMO_SAFE_APPLY_METHODS = new Set(['car', 'walker']);
export const ALLOWED_METHODS = new Set(['car', 'bus', 'walker']);

/** Synthetic Oakridge cutoff HH:MM in school TZ (overridable via env). */
export function pickupPlanCutoffHhmm(): string {
  const raw = process.env.PICKUP_PLAN_CUTOFF_HHMM?.trim();
  if (raw && /^\d{2}:\d{2}$/.test(raw)) return raw;
  return '13:30';
}

export type CutoffClass = 'within-cutoff' | 'cutoff-passed-school-review';

export type ChangeDisposition =
  | 'applied'
  | 'pending_school_review'
  | 'approved'
  | 'rejected'
  | 'cancelled';

type PlanRow = {
  id: string;
  tenant_id: string;
  school_id: string;
  student_id: string;
  plan_date: string;
  method: string;
  window_start: string | null;
  window_end: string | null;
  version: number;
};

type ChangeRow = {
  id: string;
  tenant_id: string;
  school_id: string;
  student_id: string;
  plan_date: string;
  requested_by_user_id: string;
  from_method: string | null;
  to_method: string;
  disposition: string;
  cutoff_class: string;
  reason: string | null;
  cancel_reason: string | null;
  decided_by_user_id: string | null;
  decided_at: string | null;
  version: number;
  created_at: string;
};

const DISPOSITIONS = new Set<ChangeDisposition>([
  'applied',
  'pending_school_review',
  'approved',
  'rejected',
  'cancelled',
]);

const CANCEL_POLICY_NOTE =
  'Pending change request was withdrawn. The live pickup method was not changed.';

function toPlanDto(row: PlanRow) {
  return {
    planId: String(row.id),
    studentId: String(row.student_id),
    schoolId: String(row.school_id),
    planDate: planDateOnly(row.plan_date),
    method: String(row.method),
    windowStart: row.window_start == null ? null : String(row.window_start),
    windowEnd: row.window_end == null ? null : String(row.window_end),
    version: Number(row.version),
  };
}

function toChangeDto(row: ChangeRow) {
  return {
    changeRequestId: String(row.id),
    studentId: String(row.student_id),
    schoolId: String(row.school_id),
    planDate: planDateOnly(row.plan_date),
    requestedByUserId: String(row.requested_by_user_id),
    fromMethod: row.from_method == null ? null : String(row.from_method),
    toMethod: String(row.to_method),
    disposition: String(row.disposition) as ChangeDisposition,
    cutoffClass: String(row.cutoff_class) as CutoffClass,
    reason: row.reason == null ? null : String(row.reason),
    decidedByUserId:
      row.decided_by_user_id == null ? null : String(row.decided_by_user_id),
    decidedAt: row.decided_at == null ? null : String(row.decided_at),
    cancelReason: row.cancel_reason == null ? null : String(row.cancel_reason),
    version: Number(row.version),
    createdAt: String(row.created_at),
  };
}

function requireExpectedVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new ApiError(422, 'VALIDATION', 'expectedVersion is required (integer >= 1)');
  }
  return value;
}

function alreadyDecided(row: ChangeRow): ApiError {
  return new ApiError(
    409,
    'ALREADY_DECIDED',
    `Request disposition is ${row.disposition} at version ${row.version}`,
  );
}

function staleVersion(row: ChangeRow, expectedVersion: number): ApiError {
  return new ApiError(
    409,
    'STALE_VERSION',
    `expectedVersion ${expectedVersion} does not match version ${row.version} (disposition ${row.disposition})`,
  );
}

async function schoolTimezone(db: DbClient, schoolId: string): Promise<string> {
  const school = await db.get<{ timezone: string }>(
    `SELECT timezone FROM school WHERE id = ?`,
    [schoolId],
  );
  if (!school) throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found');
  return String(school.timezone);
}

export function resolveSchoolDate(
  timezone: string,
  schoolDate: string | undefined,
  now = new Date(),
): string {
  if (schoolDate && isValidSchoolDate(schoolDate)) return schoolDate;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * Compare wall clock in school TZ against cutoff on plan_date.
 * Returns cutoff class for disposition selection.
 */
export function classifyCutoff(
  timezone: string,
  planDate: string,
  now = new Date(),
  cutoffHhmm = pickupPlanCutoffHhmm(),
): CutoffClass {
  const [hh, mm] = cutoffHhmm.split(':').map((x) => Number(x));
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  // Local parts of "now" in school TZ
  const parts = Object.fromEntries(
    fmt.formatToParts(now).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const localDate = `${parts.year}-${parts.month}-${parts.day}`;
  const localMinutes = Number(parts.hour) * 60 + Number(parts.minute);
  const cutoffMinutes = hh * 60 + mm;

  if (localDate < planDate) return 'within-cutoff';
  if (localDate > planDate) return 'cutoff-passed-school-review';
  return localMinutes < cutoffMinutes ? 'within-cutoff' : 'cutoff-passed-school-review';
}

async function requirePlanChangePerm(
  db: DbClient,
  actor: ActorContext,
  studentId: string,
): Promise<void> {
  // P2-083 (RF-2): restricted guardian → 409 PICKUP_RESTRICTED before any write.
  await requireActiveRelationship(db, actor, studentId, {
    onRestricted: 'pickup_restricted',
    requirePermission: 'request_plan_change',
  });
}

async function loadChangeInSchool(
  db: DbClient,
  schoolId: string,
  changeRequestId: string,
): Promise<ChangeRow> {
  const row = await db.get<ChangeRow>(
    `SELECT * FROM pickup_plan_change_request WHERE id = ? AND school_id = ?`,
    [changeRequestId, schoolId],
  );
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Change request not found');
  return row;
}

async function loadPlan(
  db: DbClient,
  schoolId: string,
  studentId: string,
  planDate: string,
): Promise<PlanRow | undefined> {
  return db.get<PlanRow>(
    `SELECT * FROM pickup_plan WHERE school_id = ? AND student_id = ? AND plan_date = ?`,
    [schoolId, studentId, planDate],
  );
}

function eventFromMethod(value: string | null): 'car' | 'bus' | 'walker' | null {
  if (value == null) return null;
  if (value === 'car' || value === 'bus' || value === 'walker') return value;
  throw new ApiError(500, 'INTERNAL', 'Change request from_method is not a known pickup method');
}

function eventToMethod(value: string): 'car' | 'bus' | 'walker' {
  if (value === 'car' || value === 'bus' || value === 'walker') return value;
  throw new ApiError(500, 'INTERNAL', 'Change request to_method is not a known pickup method');
}

async function insertCancelledOutbox(
  db: DbClient,
  input: {
    eventId: string;
    row: ChangeRow;
    actor: ActorContext;
    actorRole: 'guardian' | 'school_admin';
    schoolTimezone: string;
    plan: PlanRow | undefined;
    cancelReason: string | null;
    cancelledAt: string;
    expectedVersion: number;
    version: number;
  },
): Promise<void> {
  const payload = {
    changeRequestId: String(input.row.id),
    studentId: String(input.row.student_id),
    schoolId: String(input.row.school_id),
    tenantId: String(input.row.tenant_id),
    planDate: planDateOnly(input.row.plan_date),
    schoolTimezone: input.schoolTimezone,
    actorId: input.actor.actorId,
    actorRole: input.actorRole,
    requestedByUserId: String(input.row.requested_by_user_id),
    fromMethod: eventFromMethod(input.row.from_method == null ? null : String(input.row.from_method)),
    toMethod: eventToMethod(String(input.row.to_method)),
    previousDisposition: 'pending_school_review' as const,
    disposition: 'cancelled' as const,
    planUnchanged: true as const,
    planId: input.plan ? String(input.plan.id) : null,
    planVersion: input.plan ? Number(input.plan.version) : null,
    reason: input.row.reason == null ? null : String(input.row.reason),
    cancelReason: input.cancelReason,
    cancelledAt: input.cancelledAt,
    expectedVersion: input.expectedVersion,
    version: input.version,
  };
  const payloadJson = JSON.stringify(payload);
  if (db.driver === 'sqljs') {
    await db.run(
      `INSERT INTO outbox_event
        (id, event_id, tenant_id, school_id, aggregate_id, aggregate_version, event_type, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.eventId,
        input.eventId,
        input.row.tenant_id,
        input.row.school_id,
        input.row.id,
        input.version,
        'pickup-plan-change.cancelled',
        payloadJson,
      ],
    );
    return;
  }
  await db.run(
    `INSERT INTO outbox_event
      (id, event_id, tenant_id, school_id, aggregate_id, aggregate_version, event_type, payload)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.eventId,
      input.eventId,
      input.row.tenant_id,
      input.row.school_id,
      input.row.id,
      input.version,
      'pickup-plan-change.cancelled',
      payloadJson,
    ],
  );
}

export async function getPickupPlan(
  db: DbClient,
  actor: ActorContext,
  studentId: string,
  schoolDate?: string,
) {
  await requireActiveRelationship(db, actor, studentId);
  const tz = await schoolTimezone(db, actor.schoolId);
  const date = resolveSchoolDate(tz, schoolDate);
  const row = await db.get<PlanRow>(
    `SELECT * FROM pickup_plan WHERE school_id = ? AND student_id = ? AND plan_date = ?`,
    [actor.schoolId, studentId, date],
  );
  if (!row) {
    return {
      plan: null,
      schoolDate: date,
      timezone: tz,
      cutoffHhmm: pickupPlanCutoffHhmm(),
      cutoffClass: classifyCutoff(tz, date),
      studentId,
      schoolId: actor.schoolId,
    };
  }
  return {
    plan: toPlanDto(row),
    schoolDate: date,
    timezone: tz,
    cutoffHhmm: pickupPlanCutoffHhmm(),
    cutoffClass: classifyCutoff(tz, date),
    studentId,
    schoolId: actor.schoolId,
  };
}

export async function listPickupPlans(
  db: DbClient,
  actor: ActorContext,
  query: { schoolDate?: string; studentId?: string },
) {
  const tz = await schoolTimezone(db, actor.schoolId);
  const date = resolveSchoolDate(tz, query.schoolDate);
  // P2-084 (RF-4): only students the shared guardianEligibility rates 'eligible' (active, not
  // restricted). Unfiltered list silently omits the rest; ?studentId for a non-eligible student gets
  // this route's existing opaque 403 (restricted is indistinguishable from no link).
  let allowed = [...(await eligibleStudentIds(db, actor.schoolId, actor.actorId))].sort();
  if (query.studentId) {
    if (!allowed.includes(query.studentId)) {
      throw new ApiError(403, 'RELATIONSHIP_REQUIRED', 'No active guardian-student relationship');
    }
    allowed = [query.studentId];
  }
  if (allowed.length === 0) {
    return { schoolDate: date, timezone: tz, plans: [] as ReturnType<typeof toPlanDto>[] };
  }
  const placeholders = allowed.map(() => '?').join(',');
  const rows = await db.all<PlanRow>(
    `SELECT * FROM pickup_plan
     WHERE school_id = ? AND plan_date = ? AND student_id IN (${placeholders})`,
    [actor.schoolId, date, ...allowed],
  );
  return {
    schoolDate: date,
    timezone: tz,
    cutoffHhmm: pickupPlanCutoffHhmm(),
    cutoffClass: classifyCutoff(tz, date),
    plans: rows.map(toPlanDto),
  };
}

export async function listChangeRequests(
  db: DbClient,
  actor: ActorContext,
  studentId: string,
  schoolDate?: string,
) {
  await requireActiveRelationship(db, actor, studentId);
  const tz = await schoolTimezone(db, actor.schoolId);
  const date = resolveSchoolDate(tz, schoolDate);
  const rows = await db.all<ChangeRow>(
    `SELECT * FROM pickup_plan_change_request
     WHERE school_id = ? AND student_id = ? AND plan_date = ?
       AND requested_by_user_id = ?
     ORDER BY created_at DESC`,
    [actor.schoolId, studentId, date, actor.actorId],
  );
  return { schoolDate: date, timezone: tz, changeRequests: rows.map(toChangeDto) };
}

export async function listSchoolChangeRequests(
  db: DbClient,
  actor: ActorContext,
  query: { schoolDate?: string; studentId?: string; disposition?: string },
) {
  if (query.schoolDate !== undefined && query.schoolDate !== '' && !isValidSchoolDate(query.schoolDate)) {
    throw new ApiError(422, 'VALIDATION', 'schoolDate must be YYYY-MM-DD');
  }
  if (query.disposition !== undefined && query.disposition !== '' && !DISPOSITIONS.has(query.disposition as ChangeDisposition)) {
    throw new ApiError(422, 'VALIDATION', 'disposition filter is not a known change-request disposition');
  }
  const tz = await schoolTimezone(db, actor.schoolId);
  const date = query.schoolDate && isValidSchoolDate(query.schoolDate)
    ? query.schoolDate
    : resolveSchoolDate(tz, undefined);
  const params: Array<string | null> = [actor.schoolId];
  let sql = `SELECT * FROM pickup_plan_change_request WHERE school_id = ?`;
  if (query.schoolDate && isValidSchoolDate(query.schoolDate)) {
    sql += ` AND plan_date = ?`;
    params.push(query.schoolDate);
  }
  if (query.studentId) {
    sql += ` AND student_id = ?`;
    params.push(query.studentId);
  }
  if (query.disposition) {
    sql += ` AND disposition = ?`;
    params.push(query.disposition);
  }
  sql += ` ORDER BY created_at DESC`;
  const rows = await db.all<ChangeRow>(sql, params);
  return { schoolDate: date, timezone: tz, changeRequests: rows.map(toChangeDto) };
}

export async function createChangeRequest(
  db: DbClient,
  actor: ActorContext,
  studentId: string,
  body: {
    schoolDate?: string;
    toMethod: string;
    reason?: string;
    /** Test/synthetic only — force disposition path when set. */
    forceCutoffClass?: CutoffClass;
  },
  now = new Date(),
) {
  if (body.reason != null && String(body.reason) !== '') {
    assertRequestTextMaxLength(String(body.reason), 'reason');
  }
  await requirePlanChangePerm(db, actor, studentId);
  const toMethod = String(body.toMethod ?? '').trim();
  if (!ALLOWED_METHODS.has(toMethod)) {
    throw new ApiError(422, 'VALIDATION', 'toMethod must be car, bus, or walker');
  }

  const student = await db.get<{ id: string }>(
    `SELECT id FROM student WHERE id = ? AND school_id = ? AND active = 1`,
    [studentId, actor.schoolId],
  );
  if (!student) {
    throw new ApiError(404, 'NOT_FOUND', 'Student not found in school');
  }

  const tz = await schoolTimezone(db, actor.schoolId);
  const date = resolveSchoolDate(tz, body.schoolDate, now);
  const cutoffClass =
    body.forceCutoffClass &&
    (body.forceCutoffClass === 'within-cutoff' ||
      body.forceCutoffClass === 'cutoff-passed-school-review')
      ? body.forceCutoffClass
      : classifyCutoff(tz, date, now);

  const existing = await db.get<PlanRow>(
    `SELECT * FROM pickup_plan WHERE school_id = ? AND student_id = ? AND plan_date = ?`,
    [actor.schoolId, studentId, date],
  );
  const fromMethod = existing ? String(existing.method) : null;

  // Demo-safe immediate apply: car/walker + within cutoff.
  // bus OR past cutoff → school review (no silent live-plan mutation).
  const demoSafe =
    DEMO_SAFE_APPLY_METHODS.has(toMethod) && cutoffClass === 'within-cutoff';
  const disposition: ChangeDisposition = demoSafe
    ? 'applied'
    : 'pending_school_review';

  const id = randomUUID();
  const nowIso = now.toISOString();

  if (disposition === 'applied') {
    if (existing) {
      await db.run(
        `UPDATE pickup_plan SET method = ?, version = version + 1 WHERE id = ?`,
        [toMethod, existing.id],
      );
    } else {
      await db.run(
        `INSERT INTO pickup_plan (id, tenant_id, school_id, student_id, plan_date, method, version)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [randomUUID(), actor.tenantId, actor.schoolId, studentId, date, toMethod, 1],
      );
    }
  }

  await db.run(
    `INSERT INTO pickup_plan_change_request
      (id, tenant_id, school_id, student_id, plan_date, requested_by_user_id,
       from_method, to_method, disposition, cutoff_class, reason, version, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      actor.tenantId,
      actor.schoolId,
      studentId,
      date,
      actor.actorId,
      fromMethod,
      toMethod,
      disposition,
      cutoffClass,
      body.reason?.trim() || null,
      1,
      nowIso,
    ],
  );

  const row = await db.get<ChangeRow>(
    `SELECT * FROM pickup_plan_change_request WHERE id = ?`,
    [id],
  );
  if (!row) throw new ApiError(500, 'INTERNAL', 'Change request insert failed');

  const planAfter = await loadPlan(db, actor.schoolId, studentId, date);

  return {
    changeRequest: toChangeDto(row),
    plan: planAfter ? toPlanDto(planAfter) : null,
    policyNote:
      disposition === 'applied'
        ? 'Demo-safe: car/walker within cutoff applied immediately under guardian request_plan_change.'
        : 'School review required (bus method and/or cutoff passed). Live plan not mutated.',
  };
}

async function applyToMethod(db: DbClient, actor: ActorContext, row: ChangeRow): Promise<void> {
  const existing = await loadPlan(db, actor.schoolId, String(row.student_id), planDateOnly(row.plan_date));
  if (existing) {
    await db.run(`UPDATE pickup_plan SET method = ?, version = version + 1 WHERE id = ?`, [
      row.to_method,
      existing.id,
    ]);
    return;
  }
  await db.run(
    `INSERT INTO pickup_plan (id, tenant_id, school_id, student_id, plan_date, method, version)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      randomUUID(),
      actor.tenantId,
      actor.schoolId,
      row.student_id,
      row.plan_date,
      row.to_method,
      1,
    ],
  );
}

/** School admin decides a pending change request (approve applies method). P2-029 CAS. */
export async function decideChangeRequest(
  db: DbClient,
  actor: ActorContext,
  changeRequestId: string,
  body: { decision: 'approve' | 'reject'; reason?: string; expectedVersion?: number },
) {
  if (body.reason != null && String(body.reason) !== '') {
    assertRequestTextMaxLength(String(body.reason), 'reason');
  }
  const expectedVersion = requireExpectedVersion(body?.expectedVersion);
  if (body?.decision !== 'approve' && body?.decision !== 'reject') {
    throw new ApiError(422, 'VALIDATION', 'decision must be approve or reject');
  }
  const decision = body.decision;

  return db.transaction(async () => {
    const row = await loadChangeInSchool(db, actor.schoolId, changeRequestId);
    if (String(row.disposition) !== 'pending_school_review') throw alreadyDecided(row);
    if (Number(row.version) !== expectedVersion) throw staleVersion(row, expectedVersion);

    const nowIso = new Date().toISOString();
    const nextDisposition = decision === 'approve' ? 'approved' : 'rejected';
    await db.run(
      `UPDATE pickup_plan_change_request
       SET disposition = ?, decided_by_user_id = ?, decided_at = ?,
           reason = COALESCE(?, reason), version = version + 1
       WHERE id = ? AND school_id = ? AND version = ? AND disposition = 'pending_school_review'`,
      [
        nextDisposition,
        actor.actorId,
        nowIso,
        body.reason?.trim() || null,
        changeRequestId,
        actor.schoolId,
        expectedVersion,
      ],
    );

    const updated = await db.get<ChangeRow>(
      `SELECT * FROM pickup_plan_change_request WHERE id = ? AND school_id = ?`,
      [changeRequestId, actor.schoolId],
    );
    if (
      !updated ||
      String(updated.disposition) !== nextDisposition ||
      Number(updated.version) !== expectedVersion + 1
    ) {
      const current = updated ?? row;
      if (String(current.disposition) !== 'pending_school_review') throw alreadyDecided(current);
      throw staleVersion(current, expectedVersion);
    }

    if (decision === 'approve') {
      await applyToMethod(db, actor, row);
    }
    return { changeRequest: toChangeDto(updated) };
  });
}

/**
 * Cancel a pending change request. Does not mutate pickup_plan.
 * Guardian: own request + active relationship + request_plan_change.
 * school_admin: any pending request in the school.
 */
export async function cancelChangeRequest(
  db: DbClient,
  actor: ActorContext,
  changeRequestId: string,
  body: { expectedVersion?: number; reason?: string },
) {
  if (body.reason != null && String(body.reason) !== '') {
    assertRequestTextMaxLength(String(body.reason), 'reason');
  }
  const expectedVersion = requireExpectedVersion(body?.expectedVersion);
  const isAdmin = actor.roles.includes('school_admin');
  const isGuardian = actor.roles.includes('guardian');
  if (isAdmin === isGuardian) {
    throw new ApiError(
      403,
      'ROLE_DENIED',
      'Cancel requires exactly one of guardian or school_admin',
    );
  }
  const actorRole: 'guardian' | 'school_admin' = isAdmin ? 'school_admin' : 'guardian';

  // P2-088a: the contract types changeRequestId as uuid and lists 404 for an unknown id (no 422 for
  // the path). A non-UUID id is an unknown id → 404 NOT_FOUND, before any query (PG drivers used to
  // raise invalid-uuid → 500). Same position as the lookup, so role/body checks keep their order.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(changeRequestId))) {
    throw new ApiError(404, 'NOT_FOUND', 'Change request not found');
  }

  return db.transaction(async () => {
    const row = await loadChangeInSchool(db, actor.schoolId, changeRequestId);

    if (actorRole === 'guardian') {
      // P2-084b: requireActiveRelationship now emits RELATIONSHIP_REQUIRED itself (DENIED→REQUIRED
      // translation removed; behaviour identical).
      await requirePlanChangePerm(db, actor, String(row.student_id));
      if (String(row.requested_by_user_id) !== actor.actorId) {
        throw new ApiError(
          403,
          'NOT_REQUEST_OWNER',
          'Guardian can cancel only their own change request',
        );
      }
    }

    if (String(row.disposition) !== 'pending_school_review') throw alreadyDecided(row);
    if (Number(row.version) !== expectedVersion) throw staleVersion(row, expectedVersion);

    const planBefore = await loadPlan(
      db,
      actor.schoolId,
      String(row.student_id),
      planDateOnly(row.plan_date),
    );
    const planVersionBefore = planBefore ? Number(planBefore.version) : null;
    const planMethodBefore = planBefore ? String(planBefore.method) : null;

    const nowIso = new Date().toISOString();
    const cancelReason = body.reason?.trim() ? body.reason.trim() : null;
    await db.run(
      `UPDATE pickup_plan_change_request
       SET disposition = 'cancelled', cancel_reason = ?, decided_by_user_id = ?, decided_at = ?,
           version = version + 1
       WHERE id = ? AND school_id = ? AND version = ? AND disposition = 'pending_school_review'`,
      [cancelReason, actor.actorId, nowIso, changeRequestId, actor.schoolId, expectedVersion],
    );

    const updated = await db.get<ChangeRow>(
      `SELECT * FROM pickup_plan_change_request WHERE id = ? AND school_id = ?`,
      [changeRequestId, actor.schoolId],
    );
    if (
      !updated ||
      String(updated.disposition) !== 'cancelled' ||
      Number(updated.version) !== expectedVersion + 1
    ) {
      const current = updated ?? row;
      if (String(current.disposition) !== 'pending_school_review') throw alreadyDecided(current);
      throw staleVersion(current, expectedVersion);
    }
    if (String(updated.reason ?? '') !== String(row.reason ?? '')) {
      throw new ApiError(500, 'INTERNAL', 'Cancel must not replace the original request reason');
    }

    const planAfter = await loadPlan(
      db,
      actor.schoolId,
      String(row.student_id),
      planDateOnly(row.plan_date),
    );
    if ((planAfter ? Number(planAfter.version) : null) !== planVersionBefore) {
      throw new ApiError(500, 'INTERNAL', 'Cancel mutated pickup_plan version');
    }
    if ((planAfter ? String(planAfter.method) : null) !== planMethodBefore) {
      throw new ApiError(500, 'INTERNAL', 'Cancel mutated pickup_plan method');
    }

    const tz = await schoolTimezone(db, actor.schoolId);
    await insertCancelledOutbox(db, {
      eventId: randomUUID(),
      row: updated,
      actor,
      actorRole,
      schoolTimezone: tz,
      plan: planAfter,
      cancelReason,
      cancelledAt: nowIso,
      expectedVersion,
      version: Number(updated.version),
    });

    return {
      changeRequest: toChangeDto(updated),
      plan: planAfter ? toPlanDto(planAfter) : null,
      policyNote: CANCEL_POLICY_NOTE,
    };
  });
}
