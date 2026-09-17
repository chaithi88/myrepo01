/**
 * Delegation CRUD + revoke (OpenAPI /delegations*).
 * Revoke serializes against Enhanced release commit (ADR-008).
 * No live SMS. Synthetic only.
 */
import { randomUUID } from 'node:crypto';
import { decideRevoke, transitionAuthorization } from '@rideguard/domain';
import type { ActorContext } from '../auth/actor.js';
import type { DbClient, DbParam } from '../db/types.js';
import { ApiError } from '../util/errors.js';
import { parseStringArray } from './guardianService.js';

type DelegationRow = {
  id: string;
  tenant_id: string;
  school_id: string;
  student_id: string;
  delegate_name: string;
  delegate_contact: string;
  school_date: string;
  window_start: string;
  window_end: string;
  creator_user_id: string;
  authorization_revision: number;
  state: string;
  consumption_release_commit_id: string | null;
  version: number;
  created_at: string;
};

function toDto(row: DelegationRow) {
  return {
    delegationId: String(row.id),
    studentId: String(row.student_id),
    schoolId: String(row.school_id),
    tenantId: String(row.tenant_id),
    schoolDate: String(row.school_date).slice(0, 10),
    windowStart: String(row.window_start),
    windowEnd: String(row.window_end),
    delegateName: String(row.delegate_name),
    state: String(row.state),
    authorizationRevision: Number(row.authorization_revision),
    version: Number(row.version),
    createdAt: String(row.created_at),
    consumptionReleaseCommitId:
      row.consumption_release_commit_id == null
        ? null
        : String(row.consumption_release_commit_id),
  };
}

async function requireLinkedWithCreatePerm(
  db: DbClient,
  actor: ActorContext,
  studentId: string,
): Promise<void> {
  const row = await db.get<{ permissions_json: string; effective_from: string; effective_to: string | null }>(
    `SELECT permissions_json, effective_from, effective_to
     FROM guardian_student_relationship
     WHERE school_id = ? AND guardian_user_id = ? AND student_id = ?`,
    [actor.schoolId, actor.actorId, studentId],
  );
  if (!row) {
    throw new ApiError(403, 'RELATIONSHIP_REQUIRED', 'No active guardian-student relationship');
  }
  const now = new Date().toISOString();
  if (String(row.effective_from) > now) {
    throw new ApiError(403, 'RELATIONSHIP_REQUIRED', 'Relationship not yet effective');
  }
  if (row.effective_to && String(row.effective_to) <= now) {
    throw new ApiError(403, 'RELATIONSHIP_REQUIRED', 'Relationship expired');
  }
  const perms = parseStringArray(row.permissions_json);
  if (!perms.includes('create_delegation')) {
    throw new ApiError(403, 'PERMISSION_DENIED', 'Guardian lacks create_delegation permission');
  }
}

export async function listDelegations(
  db: DbClient,
  actor: ActorContext,
  query: { schoolDate?: string; studentId?: string },
) {
  const rels = await db.all<{ student_id: string }>(
    `SELECT student_id FROM guardian_student_relationship
     WHERE school_id = ? AND guardian_user_id = ?`,
    [actor.schoolId, actor.actorId],
  );
  const allowed = new Set(rels.map((r) => String(r.student_id)));
  if (allowed.size === 0) return { delegations: [] };

  let sql = `SELECT * FROM delegation WHERE school_id = ? AND creator_user_id = ?`;
  const params: DbParam[] = [actor.schoolId, actor.actorId];
  if (query.schoolDate) {
    sql += ` AND school_date = ?`;
    params.push(query.schoolDate);
  }
  if (query.studentId) {
    sql += ` AND student_id = ?`;
    params.push(query.studentId);
  }
  const rows = await db.all<DelegationRow>(sql, params);
  return {
    delegations: rows
      .filter((r) => allowed.has(String(r.student_id)))
      .map(toDto),
  };
}

export async function getDelegation(
  db: DbClient,
  actor: ActorContext,
  delegationId: string,
) {
  const row = await db.get<DelegationRow>(
    `SELECT * FROM delegation WHERE id = ? AND school_id = ?`,
    [delegationId, actor.schoolId],
  );
  if (!row) {
    throw new ApiError(404, 'NOT_FOUND', 'Delegation not found');
  }
  if (String(row.creator_user_id) !== actor.actorId) {
    // Do not leak existence across guardians
    throw new ApiError(404, 'NOT_FOUND', 'Delegation not found');
  }
  return toDto(row);
}

export async function createDelegation(
  db: DbClient,
  actor: ActorContext,
  body: {
    studentId: string;
    schoolDate: string;
    windowStart: string;
    windowEnd: string;
    delegateName: string;
    delegateContact: string;
    consentAcknowledged: boolean;
  },
) {
  if (!body.consentAcknowledged) {
    throw new ApiError(422, 'CONSENT_REQUIRED', 'consentAcknowledged must be true');
  }
  if (!body.delegateName?.trim() || !body.delegateContact?.trim()) {
    throw new ApiError(422, 'VALIDATION', 'delegateName and delegateContact required');
  }
  await requireLinkedWithCreatePerm(db, actor, body.studentId);

  const student = await db.get<{ id: string; school_id: string }>(
    `SELECT id, school_id FROM student WHERE id = ? AND school_id = ? AND active = 1`,
    [body.studentId, actor.schoolId],
  );
  if (!student) {
    throw new ApiError(404, 'NOT_FOUND', 'Student not found in school');
  }

  const id = randomUUID();
  const now = new Date().toISOString();
  // Synthetic default: activate immediately (school policy may require pending later).
  await db.run(
    `INSERT INTO delegation
      (id, tenant_id, school_id, student_id, delegate_name, delegate_contact,
       school_date, window_start, window_end, creator_user_id,
       authorization_revision, state, version, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      actor.tenantId,
      actor.schoolId,
      body.studentId,
      body.delegateName.trim(),
      body.delegateContact.trim(),
      body.schoolDate,
      body.windowStart,
      body.windowEnd,
      actor.actorId,
      1,
      'active',
      1,
      now,
    ],
  );
  const row = await db.get<DelegationRow>(`SELECT * FROM delegation WHERE id = ?`, [id]);
  if (!row) throw new ApiError(500, 'INTERNAL', 'Delegation insert failed');
  return toDto(row);
}

export async function revokeDelegation(
  db: DbClient,
  actor: ActorContext,
  delegationId: string,
  body: { expectedVersion: number; reason: string },
) {
  if (!body.reason?.trim()) {
    throw new ApiError(422, 'VALIDATION', 'reason required');
  }

  return await db.transaction(async () => {
    const row = await db.get<DelegationRow>(
      `SELECT * FROM delegation WHERE id = ? AND school_id = ?`,
      [delegationId, actor.schoolId],
    );
    if (!row || String(row.creator_user_id) !== actor.actorId) {
      throw new ApiError(404, 'NOT_FOUND', 'Delegation not found');
    }
    if (Number(row.version) !== body.expectedVersion) {
      throw new ApiError(409, 'VERSION_CONFLICT', 'expectedVersion mismatch');
    }

    const decision = decideRevoke({
      grantState: row.state as Parameters<typeof decideRevoke>[0]['grantState'],
    });

    if (decision.code === 'ALREADY_COMMITTED') {
      return {
        delegationId: String(row.id),
        revocationStatus: 'already_committed' as const,
        alreadyCommittedRelease: true,
        releaseCommitId: row.consumption_release_commit_id
          ? String(row.consumption_release_commit_id)
          : null,
        staffAlertRecommended: true,
        version: Number(row.version),
      };
    }

    if (!decision.ok) {
      throw new ApiError(409, decision.code, decision.message);
    }

    const sm = transitionAuthorization(row.state as Parameters<typeof transitionAuthorization>[0], 'revoke', {
      tenantId: actor.tenantId,
      schoolId: actor.schoolId,
      sessionId: '00000000-0000-4000-8000-000000000000',
      actorId: actor.actorId,
      expectedVersion: Number(row.version),
      currentVersion: Number(row.version),
      idempotencyKey: `revoke-${delegationId}`,
      mode: 'ENHANCED_SECURITY',
    });
    if (!sm.ok) {
      throw new ApiError(409, sm.code, sm.message);
    }

    await db.run(
      `UPDATE delegation SET state = 'revoked', version = ?, authorization_revision = authorization_revision + 1
       WHERE id = ? AND version = ?`,
      [sm.version, delegationId, body.expectedVersion],
    );

    return {
      delegationId: String(row.id),
      revocationStatus: 'confirmed' as const,
      alreadyCommittedRelease: false,
      releaseCommitId: null,
      staffAlertRecommended: false,
      version: sm.version,
    };
  });
}
