import { v4 as uuidv4 } from 'uuid';
import type { OperatingMode } from '@rideguard/domain';
import type { DbClient } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { ApiError } from '../util/errors.js';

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
    schoolDate: row.school_date,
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

  const nextVersion = Number(row.version) + 1;
  await db.run(
    `UPDATE dismissal_session SET status = 'active', version = ? WHERE id = ? AND school_id = ? AND version = ?`,
    [nextVersion, sessionId, actor.schoolId, expectedVersion],
  );

  const updated = (await db.get<SessionRow>(`SELECT * FROM dismissal_session WHERE id = ?`, [sessionId]))!;
  return toSessionDto(updated);
}

export async function getSessionScoped(
  db: DbClient, actor: ActorContext, sessionId: string): Promise<SessionRow>  {
  const row = await db.get<SessionRow>(
    `SELECT * FROM dismissal_session WHERE id = ? AND school_id = ? AND tenant_id = ?`,
    [sessionId, actor.schoolId, actor.tenantId],
  );
  if (!row) {
    throw new ApiError(404, 'SESSION_NOT_FOUND', 'Session not found in school scope');
  }
  return row;
}

/** Close an active/ready session (school_admin or RCC). Minimal M1 close — no RG-011. */
export async function closeSession(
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
  if (row.status === 'closed') {
    throw new ApiError(409, 'INVALID_STATE', 'Session already closed');
  }
  if (row.status !== 'active' && row.status !== 'ready' && row.status !== 'draft') {
    throw new ApiError(409, 'INVALID_STATE', `Cannot close session from status ${row.status}`);
  }

  const nextVersion = Number(row.version) + 1;
  await db.run(
    `UPDATE dismissal_session SET status = 'closed', version = ? WHERE id = ? AND school_id = ? AND version = ?`,
    [nextVersion, sessionId, actor.schoolId, expectedVersion],
  );
  await db.run(
    `INSERT INTO audit_event
      (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, outcome, state_version)
     VALUES (?, ?, ?, ?, 'close_session', 'dismissal_session', ?, 'success', ?)`,
    [uuidv4(), actor.tenantId, actor.schoolId, actor.actorId, sessionId, nextVersion],
  );

  const updated = (await db.get<SessionRow>(`SELECT * FROM dismissal_session WHERE id = ?`, [sessionId]))!;
  return toSessionDto(updated);
}
