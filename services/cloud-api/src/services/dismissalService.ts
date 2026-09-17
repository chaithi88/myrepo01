import { v4 as uuidv4 } from 'uuid';
import {
  transitionStudentDismissal,
  type OperatingMode,
  type StudentDismissalState,
  type TransitionContext,
} from '@rideguard/domain';
import type { SqliteDb } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { ApiError } from '../util/errors.js';
import { getSessionScoped } from './sessionService.js';
import { getVisitScoped } from './visitService.js';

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

function toDto(row: DismissalRow) {
  return {
    dismissalId: row.id,
    sessionId: row.session_id,
    schoolId: row.school_id,
    studentId: row.student_id,
    visitId: row.visit_id,
    state: row.state,
    releaseCommitId: row.release_commit_id,
    version: Number(row.version),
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
): TransitionContext {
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

export function getDismissalScoped(
  db: SqliteDb,
  actor: ActorContext,
  dismissalId: string,
): DismissalRow {
  const row = db.get<DismissalRow>(
    `SELECT * FROM student_dismissal WHERE id = ? AND school_id = ? AND tenant_id = ?`,
    [dismissalId, actor.schoolId, actor.tenantId],
  );
  if (!row) {
    throw new ApiError(404, 'DISMISSAL_NOT_FOUND', 'Dismissal not found in school scope');
  }
  return row;
}

function applyTransition(
  db: SqliteDb,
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
  afterOk?: (row: DismissalRow, nextVersion: number) => void,
) {
  const row = getDismissalScoped(db, actor, dismissalId);
  const session = getSessionScoped(db, actor, String(row.session_id));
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

  db.transaction(() => {
    db.run(
      `UPDATE student_dismissal SET state = ?, version = ? WHERE id = ? AND school_id = ? AND version = ?`,
      [result.to, result.version, dismissalId, actor.schoolId, expectedVersion],
    );
    if (afterOk) afterOk(row, result.version);
  });

  return toDto(getDismissalScoped(db, actor, dismissalId));
}

export function requestStaging(
  db: SqliteDb,
  actor: ActorContext,
  dismissalId: string,
  expectedVersion: number,
  idempotencyKey: string,
) {
  return applyTransition(db, actor, dismissalId, 'request_staging', expectedVersion, idempotencyKey);
}

export function acknowledgeStaging(
  db: SqliteDb,
  actor: ActorContext,
  dismissalId: string,
  expectedVersion: number,
  idempotencyKey: string,
) {
  return applyTransition(
    db,
    actor,
    dismissalId,
    'acknowledge_staging',
    expectedVersion,
    idempotencyKey,
  );
}

export function markReady(
  db: SqliteDb,
  actor: ActorContext,
  dismissalId: string,
  expectedVersion: number,
  idempotencyKey: string,
) {
  return applyTransition(db, actor, dismissalId, 'mark_ready', expectedVersion, idempotencyKey);
}

export function authorizeRelease(
  db: SqliteDb,
  actor: ActorContext,
  dismissalId: string,
  body: {
    expectedVersion: number;
    visitId: string;
    verificationId?: string | null;
  },
  idempotencyKey: string,
) {
  const row = getDismissalScoped(db, actor, dismissalId);
  getVisitScoped(db, actor, body.visitId);

  if (row.visit_id && String(row.visit_id) !== body.visitId) {
    throw new ApiError(409, 'VISIT_MISMATCH', 'Dismissal is associated with a different visit');
  }

  const session = getSessionScoped(db, actor, String(row.session_id));
  const mode = session.mode as OperatingMode;

  let driverVerified = false;
  let authorizationValid = mode === 'STANDARD';

  if (mode === 'ENHANCED_SECURITY') {
    if (body.verificationId) {
      const ver = db.get<{ id: string }>(
        `SELECT id FROM driver_verification WHERE id = ? AND visit_id = ?`,
        [body.verificationId, body.visitId],
      );
      driverVerified = Boolean(ver);
    } else {
      const any = db.get<{ id: string }>(
        `SELECT id FROM driver_verification WHERE visit_id = ? LIMIT 1`,
        [body.visitId],
      );
      driverVerified = Boolean(any);
    }
    const auth = db.get<{ id: string }>(
      `SELECT id FROM authorized_driver
       WHERE student_id = ? AND school_id = ? AND status = 'active' LIMIT 1`,
      [row.student_id, actor.schoolId],
    );
    authorizationValid = Boolean(auth);
  }

  const releaseCommitId = uuidv4();

  return applyTransition(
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
    (current) => {
      db.run(
        `UPDATE student_dismissal SET visit_id = ?, release_commit_id = ? WHERE id = ?`,
        [body.visitId, releaseCommitId, current.id],
      );
    },
  );
}

export function confirmPhysicalHandoff(
  db: SqliteDb,
  actor: ActorContext,
  dismissalId: string,
  body: { expectedVersion: number; releaseCommitId: string },
  idempotencyKey: string,
) {
  const row = getDismissalScoped(db, actor, dismissalId);
  if (!row.release_commit_id || String(row.release_commit_id) !== body.releaseCommitId) {
    throw new ApiError(
      409,
      'RELEASE_COMMIT_MISMATCH',
      'releaseCommitId does not match authorized release',
    );
  }

  return applyTransition(
    db,
    actor,
    dismissalId,
    'confirm_handoff',
    body.expectedVersion,
    idempotencyKey,
    { associatedWithVisit: Boolean(row.visit_id) },
  );
}

export function listDismissals(db: SqliteDb, actor: ActorContext, sessionId: string) {
  getSessionScoped(db, actor, sessionId);
  const rows = db.all<DismissalRow>(
    `SELECT * FROM student_dismissal WHERE session_id = ? AND school_id = ?`,
    [sessionId, actor.schoolId],
  );
  return rows.map(toDto);
}

export function holdDismissal(
  db: SqliteDb,
  actor: ActorContext,
  dismissalId: string,
  body: { expectedVersion: number; reason?: string },
  idempotencyKey: string,
) {
  const dto = applyTransition(
    db,
    actor,
    dismissalId,
    'hold',
    body.expectedVersion,
    idempotencyKey,
  );
  db.run(
    `INSERT INTO audit_event
      (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, reason, state_version, outcome)
     VALUES (?, ?, ?, ?, 'hold_dismissal', 'student_dismissal', ?, ?, ?, 'success')`,
    [
      uuidv4(),
      actor.tenantId,
      actor.schoolId,
      actor.actorId,
      dismissalId,
      body.reason ?? null,
      dto.version,
    ],
  );
  return {
    ...dto,
    disposition: 'held' as const,
    reason: body.reason ?? null,
  };
}

/**
 * Retain: remove student from planned car pickup with an explicit safe disposition.
 * Uses domain dismiss_other → dismissed_other_method (not handed_over / collected).
 */
export function retainDismissal(
  db: SqliteDb,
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

  const staff = db.get<{ id: string }>(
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

  const dto = applyTransition(
    db,
    actor,
    dismissalId,
    'dismiss_other',
    body.expectedVersion,
    idempotencyKey,
  );

  const auditReason = `${body.reason} | disposition=${body.safeDisposition} | staff=${body.responsibleStaffId}`;
  db.run(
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
