/**
 * Parent pickup-plan read + change-request (TASK-P2-020a).
 * School-scoped, relationship-gated. Synthetic only. No bay fields.
 *
 * Demo policy (documented):
 * - Methods car|walker + request_plan_change + within cutoff → apply immediately.
 * - Method bus OR past cutoff (school-local 13:30 default) → pending_school_review
 *   (does not silently mutate the live plan).
 * - Never grants cross-school / unrelated student access.
 */
import { randomUUID } from 'node:crypto';
import type { ActorContext } from '../auth/actor.js';
import type { DbClient } from '../db/types.js';
import { ApiError } from '../util/errors.js';
import { requireActiveRelationship } from './guardianService.js';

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
  decided_by_user_id: string | null;
  decided_at: string | null;
  version: number;
  created_at: string;
};

function toPlanDto(row: PlanRow) {
  return {
    planId: String(row.id),
    studentId: String(row.student_id),
    schoolId: String(row.school_id),
    planDate: String(row.plan_date).slice(0, 10),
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
    planDate: String(row.plan_date).slice(0, 10),
    requestedByUserId: String(row.requested_by_user_id),
    fromMethod: row.from_method == null ? null : String(row.from_method),
    toMethod: String(row.to_method),
    disposition: String(row.disposition) as ChangeDisposition,
    cutoffClass: String(row.cutoff_class) as CutoffClass,
    reason: row.reason == null ? null : String(row.reason),
    decidedByUserId:
      row.decided_by_user_id == null ? null : String(row.decided_by_user_id),
    decidedAt: row.decided_at == null ? null : String(row.decided_at),
    version: Number(row.version),
    createdAt: String(row.created_at),
  };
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
  if (schoolDate && /^\d{4}-\d{2}-\d{2}$/.test(schoolDate)) return schoolDate;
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
  const rel = await requireActiveRelationship(db, actor, studentId);
  if (!rel.permissions.includes('request_plan_change')) {
    throw new ApiError(403, 'PERMISSION_DENIED', 'Guardian lacks request_plan_change permission');
  }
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
  const rels = await db.all<{ student_id: string; permissions_json: string }>(
    `SELECT student_id, permissions_json FROM guardian_student_relationship
     WHERE school_id = ? AND guardian_user_id = ?`,
    [actor.schoolId, actor.actorId],
  );
  let allowed = rels.map((r) => String(r.student_id));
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
  return { schoolDate: date, changeRequests: rows.map(toChangeDto) };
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

  const planAfter = await db.get<PlanRow>(
    `SELECT * FROM pickup_plan WHERE school_id = ? AND student_id = ? AND plan_date = ?`,
    [actor.schoolId, studentId, date],
  );

  return {
    changeRequest: toChangeDto(row),
    plan: planAfter ? toPlanDto(planAfter) : null,
    policyNote:
      disposition === 'applied'
        ? 'Demo-safe: car/walker within cutoff applied immediately under guardian request_plan_change.'
        : 'School review required (bus method and/or cutoff passed). Live plan not mutated.',
  };
}

/** School admin decides a pending change request (approve applies method). */
export async function decideChangeRequest(
  db: DbClient,
  actor: ActorContext,
  changeRequestId: string,
  body: { decision: 'approve' | 'reject'; reason?: string },
) {
  const row = await db.get<ChangeRow>(
    `SELECT * FROM pickup_plan_change_request WHERE id = ? AND school_id = ?`,
    [changeRequestId, actor.schoolId],
  );
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Change request not found');
  if (String(row.disposition) !== 'pending_school_review') {
    throw new ApiError(409, 'INVALID_STATE', `Request disposition is ${row.disposition}`);
  }

  const nowIso = new Date().toISOString();
  if (body.decision === 'approve') {
    const existing = await db.get<PlanRow>(
      `SELECT * FROM pickup_plan WHERE school_id = ? AND student_id = ? AND plan_date = ?`,
      [actor.schoolId, row.student_id, row.plan_date],
    );
    if (existing) {
      await db.run(`UPDATE pickup_plan SET method = ?, version = version + 1 WHERE id = ?`, [
        row.to_method,
        existing.id,
      ]);
    } else {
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
    await db.run(
      `UPDATE pickup_plan_change_request
       SET disposition = 'approved', decided_by_user_id = ?, decided_at = ?,
           reason = COALESCE(?, reason), version = version + 1
       WHERE id = ?`,
      [actor.actorId, nowIso, body.reason?.trim() || null, changeRequestId],
    );
  } else {
    await db.run(
      `UPDATE pickup_plan_change_request
       SET disposition = 'rejected', decided_by_user_id = ?, decided_at = ?,
           reason = COALESCE(?, reason), version = version + 1
       WHERE id = ?`,
      [actor.actorId, nowIso, body.reason?.trim() || null, changeRequestId],
    );
  }

  const updated = await db.get<ChangeRow>(
    `SELECT * FROM pickup_plan_change_request WHERE id = ?`,
    [changeRequestId],
  );
  if (!updated) throw new ApiError(500, 'INTERNAL', 'Change request update failed');
  return { changeRequest: toChangeDto(updated) };
}

