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
import { getSessionScoped, hasStaffRole } from './sessionService.js';
import { assertVisitNotDisassociated, getVisitScoped } from './visitService.js';
import {
  assertAssignedClassroomForStaging,
  resolveClassroomReadScope,
} from './classroomAssignmentService.js';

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
}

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
) {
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
        : result.code === 'DRIVER_VERIFICATION_REQUIRED' ||
            result.code === 'AUTHORIZATION_INVALID' ||
            result.code === 'RELEASE_HOLD' ||
            result.code === 'NOT_ASSOCIATED' ||
            result.code === 'NOT_READY' ||
            result.code === 'NOT_AUTHORIZED'
          ? 403
          : 409;
    throw new ApiError(status, result.code, result.message);
  }

  await db.transaction(async () => {
    if (guardInTx) await guardInTx(await getDismissalScoped(db, actor, dismissalId));
    await db.run(
      `UPDATE student_dismissal SET state = ?, version = ? WHERE id = ? AND school_id = ? AND version = ?`,
      [result.to, result.version, dismissalId, actor.schoolId, expectedVersion],
    );
    if (afterOk) await afterOk(row, result.version);
  });

  return toDto(db, await getDismissalScoped(db, actor, dismissalId));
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

export async function authorizeRelease(
  db: DbClient,
  actor: ActorContext,
  dismissalId: string,
  body: {
    expectedVersion: number;
    visitId: string;
    verificationId?: string | null;
  },
  idempotencyKey: string,
) {
  const row = await getDismissalScoped(db, actor, dismissalId);
  await getVisitScoped(db, actor, body.visitId);

  if (row.visit_id && String(row.visit_id) !== body.visitId) {
    throw new ApiError(409, 'VISIT_MISMATCH', 'Dismissal is associated with a different visit');
  }
  // P2-048b: a disassociated visit cannot be handed off. Fail fast here; re-checked in the tx.
  await assertVisitNotDisassociated(db, actor.schoolId, body.visitId);

  const session = await getSessionScoped(db, actor, String(row.session_id));
  const mode = session.mode as OperatingMode;

  let driverVerified = false;
  let authorizationValid = mode === 'STANDARD';

  if (mode === 'ENHANCED_SECURITY') {
    if (body.verificationId) {
      const ver = await db.get<{ id: string }>(
        `SELECT id FROM driver_verification WHERE id = ? AND visit_id = ?`,
        [body.verificationId, body.visitId],
      );
      driverVerified = Boolean(ver);
    } else {
      const any = await db.get<{ id: string }>(
        `SELECT id FROM driver_verification WHERE visit_id = ? LIMIT 1`,
        [body.visitId],
      );
      driverVerified = Boolean(any);
    }
    const auth = await db.get<{ id: string }>(
      `SELECT id FROM authorized_driver
       WHERE student_id = ? AND school_id = ? AND status = 'active' LIMIT 1`,
      [row.student_id, actor.schoolId],
    );
    authorizationValid = Boolean(auth);
  }

  const releaseCommitId = uuidv4();

  return await applyTransition(
    db,
    actor,
    dismissalId,
    'authorize_release',
    body.expectedVersion,
    idempotencyKey,
    {
      associatedWithVisit: true,
      driverVerified,
      authorizationValid,
    },
    async (current) => {
      await db.run(
        `UPDATE student_dismissal SET visit_id = ?, release_commit_id = ? WHERE id = ?`,
        [body.visitId, releaseCommitId, current.id],
      );
    },
    async () => {
      await assertVisitNotDisassociated(db, actor.schoolId, body.visitId);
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
  if (!row.release_commit_id || String(row.release_commit_id) !== body.releaseCommitId) {
    throw new ApiError(
      409,
      'RELEASE_COMMIT_MISMATCH',
      'releaseCommitId does not match authorized release',
    );
  }

  return await applyTransition(
    db,
    actor,
    dismissalId,
    'confirm_handoff',
    body.expectedVersion,
    idempotencyKey,
    { associatedWithVisit: Boolean(row.visit_id) },
  );
}

export async function listDismissals(
  db: DbClient,
  actor: ActorContext,
  sessionId: string,
  requestedClassroomId?: string | null,
) {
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
    if (typeof body.responsibleStaffId !== 'string' || !body.responsibleStaffId.trim()) {
      throw new ApiError(422, 'VALIDATION', 'responsibleStaffId must be a non-empty string');
    }
    const staffId = body.responsibleStaffId.trim();
    const member = await db.get<{ roles_json: unknown }>(
      `SELECT m.roles_json AS roles_json FROM membership m
       WHERE m.user_id = ? AND m.school_id = ? AND m.tenant_id = ? AND m.deactivated_at IS NULL`,
      [staffId, actor.schoolId, actor.tenantId],
    );
    if (!member || !hasStaffRole(member.roles_json)) {
      throw new ApiError(
        422,
        'RESPONSIBLE_STAFF_INVALID',
        'responsibleStaffId must be active staff at this school',
      );
    }
    responsibleStaffId = staffId;
  }
  const auditReason = body.reason ?? null;
  const dto = await applyTransition(
    db,
    actor,
    dismissalId,
    'hold',
    body.expectedVersion,
    idempotencyKey,
    {},
    responsibleStaffId
      ? async (current) => {
          await db.run(
            `UPDATE student_dismissal SET held_responsible_staff_id = ? WHERE id = ? AND school_id = ?`,
            [responsibleStaffId, current.id, actor.schoolId],
          );
        }
      : undefined,
  );
  await db.run(
    `INSERT INTO audit_event
      (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, reason, state_version, outcome)
     VALUES (?, ?, ?, ?, 'hold_dismissal', 'student_dismissal', ?, ?, ?, 'success')`,
    [
      uuidv4(),
      actor.tenantId,
      actor.schoolId,
      actor.actorId,
      dismissalId,
      auditReason,
      dto.version,
    ],
  );
  return {
    ...dto,
    disposition: 'held' as const,
    reason: body.reason ?? null,
    responsibleStaffId,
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

  const staff = await db.get<{ id: string }>(
    `SELECT u.id AS id FROM app_user u
     JOIN membership m ON m.user_id = u.id
     WHERE u.id = ? AND m.school_id = ? AND m.deactivated_at IS NULL`,
    [body.responsibleStaffId, actor.schoolId],
  );
  if (!staff) {
    throw new ApiError(
      403,
      'CROSS_SCHOOL_DENIED',
      'responsibleStaffId has no active membership for this school',
    );
  }

  const dto = await applyTransition(
    db,
    actor,
    dismissalId,
    'dismiss_other',
    body.expectedVersion,
    idempotencyKey,
  );

  const auditReason = `${body.reason} | disposition=${body.safeDisposition} | staff=${body.responsibleStaffId}`;
  await db.run(
    `INSERT INTO audit_event
      (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, reason, state_version, outcome)
     VALUES (?, ?, ?, ?, 'retain_dismissal', 'student_dismissal', ?, ?, ?, 'success')`,
    [
      uuidv4(),
      actor.tenantId,
      actor.schoolId,
      actor.actorId,
      dismissalId,
      auditReason,
      dto.version,
    ],
  );

  return {
    ...dto,
    disposition: 'retained' as const,
    reason: body.reason,
    responsibleStaffId: body.responsibleStaffId,
    safeDisposition: body.safeDisposition,
  };
}
