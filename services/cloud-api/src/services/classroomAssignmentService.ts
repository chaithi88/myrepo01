import type { DbClient } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { ApiError } from '../util/errors.js';

/**
 * Authorized classroom assignment for classroom_staff.
 *
 * Rule (do not extend):
 * - specs/08_TeacherView_Two_Modes.md — show only the teacher's assigned students
 *   unless a broader role is explicitly granted.
 * - specs/18_API_Permissions_and_Configuration.md — classroom staff acknowledges
 *   staging and readiness for assigned students; only assigned classroom staff
 *   or explicitly delegated staff may act.
 *
 * Assignment rows are staff ↔ classroom_id in the actor's school. Student
 * classroom comes from existing student.classroom_id. There is no delegated-staff
 * table, so that bypass does not exist (fail closed). No display label — the
 * spec does not define one.
 */
export type ClassroomAssignment = {
  classroomId: string;
};

export type ClassroomReadScope =
  | {
      mode: 'broader_role';
      assignments: ClassroomAssignment[];
      classroomId: null;
    }
  | {
      mode: 'assigned';
      assignments: ClassroomAssignment[];
      classroomId: string;
    }
  | {
      mode: 'none';
      assignments: ClassroomAssignment[];
      classroomId: null;
    };

/** Roles spec 18 grants beyond a single classroom (session/school ops). */
const BROADER_ROLES: readonly string[] = [
  'school_admin',
  'rcc_operator',
  'pickup_staff',
  'enhanced_verifier',
  'exception_operator',
];

export function isClassroomScopedActor(actor: ActorContext): boolean {
  if (!actor.roles.includes('classroom_staff')) return false;
  return !actor.roles.some((role) => BROADER_ROLES.includes(role));
}

export async function listClassroomAssignments(
  db: DbClient,
  actor: ActorContext,
): Promise<ClassroomAssignment[]> {
  const rows = await db.all<{ classroom_id: string }>(
    `SELECT classroom_id FROM staff_classroom_assignment
     WHERE user_id = ? AND school_id = ? AND tenant_id = ?
     ORDER BY classroom_id`,
    [actor.actorId, actor.schoolId, actor.tenantId],
  );
  const seen = new Set<string>();
  const out: ClassroomAssignment[] = [];
  for (const row of rows) {
    const id = String(row.classroom_id ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ classroomId: id });
  }
  return out;
}

/**
 * Read scope for dismissal lists and session snapshot/SSE.
 * More than one assignment and no classroomId → 400 (do not union rooms).
 * classroomId outside the assignment set → 403.
 * Zero assignments → empty scope (do not fall open to the school roster).
 * Broader roles stay school-scoped; a classroomId query is not a new filter.
 */
export async function resolveClassroomReadScope(
  db: DbClient,
  actor: ActorContext,
  requestedClassroomId?: string | null,
): Promise<ClassroomReadScope> {
  const assignments = await listClassroomAssignments(db, actor);
  if (!isClassroomScopedActor(actor)) {
    return { mode: 'broader_role', assignments, classroomId: null };
  }
  const requested = String(requestedClassroomId ?? '').trim();
  if (!requested) {
    if (assignments.length === 1) {
      return { mode: 'assigned', assignments, classroomId: assignments[0].classroomId };
    }
    if (assignments.length === 0) {
      return { mode: 'none', assignments, classroomId: null };
    }
    throw new ApiError(
      400,
      'CLASSROOM_REQUIRED',
      'classroomId is required when classroom staff is assigned to more than one classroom',
    );
  }
  if (!assignments.some((a) => a.classroomId === requested)) {
    throw new ApiError(
      403,
      'CLASSROOM_DENIED',
      'Actor is not assigned to this classroom',
    );
  }
  return { mode: 'assigned', assignments, classroomId: requested };
}

/**
 * Staging ack/ready: assigned classroom only.
 * Explicitly delegated staff is named in specs/18 but has no record — no bypass.
 */
export async function assertAssignedClassroomForStaging(
  db: DbClient,
  actor: ActorContext,
  studentId: string,
): Promise<void> {
  const assignments = await listClassroomAssignments(db, actor);
  const student = await db.get<{ classroom_id: string | null }>(
    `SELECT classroom_id FROM student WHERE id = ? AND school_id = ? AND tenant_id = ?`,
    [studentId, actor.schoolId, actor.tenantId],
  );
  const classroomId = String(student?.classroom_id ?? '').trim();
  if (!classroomId || !assignments.some((a) => a.classroomId === classroomId)) {
    throw new ApiError(
      403,
      'CLASSROOM_DENIED',
      'Classroom staff may act only for an assigned classroom',
    );
  }
}

type VisitWithStudents = { studentIds: string[] };

/** Drop students (and visits) outside the one applied classroom. Never union. */
export async function scopeVisitsToClassroom<T extends VisitWithStudents>(
  db: DbClient,
  actor: ActorContext,
  visits: readonly T[],
  classroomId: string,
): Promise<T[]> {
  const ids = [...new Set(visits.flatMap((v) => v.studentIds.map(String)))];
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(', ');
  const rows = await db.all<{ id: string; classroom_id: string | null }>(
    `SELECT id, classroom_id FROM student WHERE school_id = ? AND tenant_id = ? AND id IN (${placeholders})`,
    [actor.schoolId, actor.tenantId, ...ids],
  );
  const allowed = new Set(
    rows
      .filter((r) => String(r.classroom_id ?? '').trim() === classroomId)
      .map((r) => String(r.id)),
  );
  const scoped: T[] = [];
  for (const visit of visits) {
    const studentIds = visit.studentIds.map(String).filter((id) => allowed.has(id));
    if (studentIds.length === 0) continue;
    scoped.push({ ...visit, studentIds });
  }
  return scoped;
}
