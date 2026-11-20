import {assertDelegationEligible} from './rf5Eligibility.js';
/**
 * Delegation CRUD + revoke (OpenAPI /delegations*).
 * Revoke serializes against Enhanced release commit (ADR-008).
 * P2-020a: Parent-facing status mapping + server-enforced window expiry (lazy).
 * Create mints one-time claim token (plaintext once; hash stored).
 * No live SMS. Synthetic only.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { decideRevoke, transitionAuthorization } from '@rideguard/domain';
import type { ActorContext } from '../auth/actor.js';
import type { DbClient, DbParam } from '../db/types.js';
import { ApiError } from '../util/errors.js';
import { assertRequestTextMaxLength } from '../util/textLimits.js';
import { sha256 } from '../util/hash.js';
import { eligibleStudentIds, guardianEligibility, isActiveInterval, parseStringArray, toInstantMs } from './guardianService.js';
import { assertSchoolDate } from '../util/schoolDate.js';
import { isoTs, schoolDateOnly } from '../util/dbTime.js';
import { insertSuccessAuditEvent } from '../util/auditEvent.js';

const delegationUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function assertDelegationId(id:string):void{if(!delegationUuid.test(id))throw new ApiError(404,'NOT_FOUND','Delegation not found');}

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

/**
 * Parent-facing status chip (TASK-P2-020a).
 * Domain `state` remains authoritative for protocol; this field is display mapping.
 *
 * | Domain state                         | parentStatus |
 * |--------------------------------------|--------------|
 * | proposed, pending_*                  | pending      |
 * | active                               | completed    | (grant approved / ready — see `state`)
 * | consumed                             | completed    | (pickup authorization consumed)
 * | revoked                              | revoked      |
 * | expired                              | expired      |
 * | other / unknown                      | failed       |
 */
export type ParentDelegationStatus =
  | 'pending'
  | 'failed'
  | 'expired'
  | 'revoked'
  | 'completed';

export function mapParentDelegationStatus(domainState: string): ParentDelegationStatus {
  switch (domainState) {
    case 'proposed':
    case 'pending_guardian_approval':
    case 'pending_school_approval':
      return 'pending';
    case 'active':
    case 'consumed':
      return 'completed';
    case 'revoked':
      return 'revoked';
    case 'expired':
      return 'expired';
    default:
      return 'failed';
  }
}

export function mintDelegationClaimToken(): string {
  return `claim_${randomBytes(24).toString('base64url')}`;
}

function toDto(row: DelegationRow, extras?: { claimToken?: string; claimExpiresAt?: string }) {
  const state = String(row.state);
  return {
    delegationId: String(row.id),
    studentId: String(row.student_id),
    schoolId: String(row.school_id),
    tenantId: String(row.tenant_id),
    // P2-094: driver-neutral (pg/PGlite return Date; String(Date) was server-local text).
    schoolDate: schoolDateOnly(row.school_date),
    windowStart: isoTs(row.window_start),
    windowEnd: isoTs(row.window_end),
    delegateName: String(row.delegate_name),
    state,
    /** Parent chip — see mapParentDelegationStatus docs. */
    parentStatus: mapParentDelegationStatus(state),
    authorizationRevision: Number(row.authorization_revision),
    version: Number(row.version),
    createdAt: isoTs(row.created_at),
    consumptionReleaseCommitId:
      row.consumption_release_commit_id == null
        ? null
        : String(row.consumption_release_commit_id),
    ...(extras?.claimToken
      ? { claimToken: extras.claimToken, claimExpiresAt: extras.claimExpiresAt }
      : {}),
  };
}

/**
 * Lazy-expire: if grant is still `active` but backend clock is past window_end,
 * transition to `expired`. Fail-closed callers re-read after this.
 */
/** Minimal grant shape for lazy-expire (SELECT * rows from other services OK). */
export type LazyExpireGrant = Pick<
  DelegationRow,
  'id' | 'tenant_id' | 'school_id' | 'state' | 'window_end' | 'version'
> &
  Partial<DelegationRow>;

export async function lazyExpireDelegation(
  db: DbClient,
  grant: LazyExpireGrant,
  now: Date = new Date(),
): Promise<DelegationRow> {
  const load = async (): Promise<DelegationRow> => {
    const fresh = await db.get<DelegationRow>(`SELECT * FROM delegation WHERE id = ?`, [grant.id]);
    if (!fresh) {
      throw new ApiError(404, 'NOT_FOUND', 'Delegation not found');
    }
    return fresh;
  };

  const asFull = (): DelegationRow | null =>
    grant.student_id != null &&
    grant.delegate_name != null &&
    grant.window_start != null &&
    grant.creator_user_id != null
      ? (grant as DelegationRow)
      : null;

  if (String(grant.state) !== 'active') return asFull() ?? (await load());
  if (new Date(String(grant.window_end)).getTime() >= now.getTime()) {
    return asFull() ?? (await load());
  }

  const sm = transitionAuthorization(
    'active',
    'expire',
    {
      tenantId: String(grant.tenant_id),
      schoolId: String(grant.school_id),
      sessionId: '00000000-0000-4000-8000-000000000000',
      actorId: 'system-lazy-expire',
      expectedVersion: Number(grant.version),
      currentVersion: Number(grant.version),
      idempotencyKey: `lazy-expire-${grant.id}-${grant.version}`,
      mode: 'ENHANCED_SECURITY',
    },
  );
  if (!sm.ok) {
    return load();
  }
  // P2-123j / P2-120f AU-1: CAS + audit in one transaction (joins the caller tx).
  // INSERT only when the UPDATE changed exactly one row. A refused caller (e.g.
  // revoke 409) rolls the flip and the audit row back together.
  const detectedAt = now.toISOString();
  return await db.transaction(async () => {
    const upd = await db.run(
      `UPDATE delegation SET state = 'expired', version = ?
       WHERE id = ? AND state = 'active' AND version = ?`,
      [sm.version, grant.id, grant.version],
    );
    if (upd.changes === 1) {
      await insertSuccessAuditEvent(db, {
        tenantId: String(grant.tenant_id),
        schoolId: String(grant.school_id),
        actorId: 'system-lazy-expire',
        action: 'delegation.expired',
        entityType: 'delegation',
        entityId: String(grant.id),
        reason: 'window_end_passed',
        stateVersion: sm.version,
        beforeState: { state: 'active', version: Number(grant.version) },
        afterState: {
          state: 'expired',
          version: sm.version,
          windowEnd: isoTs(grant.window_end),
          detectedAt,
        },
        recordedAt: detectedAt,
      });
    }
    return load();
  });
}

async function requireLinkedWithCreatePerm(
  db: DbClient,
  actor: ActorContext,
  studentId: string,
): Promise<void> {
  // P2-083 (RF-3/N-2): decide with the shared guardianEligibility helper over ALL rows (no single
  // arbitrary row → no false 403 for expired + active). Restricted → 409 PICKUP_RESTRICTED, generic,
  // before any write. Existing delegations are not touched.
  const now = new Date();
  const eligibility = await guardianEligibility(db, actor.schoolId, actor.actorId, studentId, now);
  if (eligibility === 'ineligible') {
    throw new ApiError(403, 'RELATIONSHIP_REQUIRED', 'No active guardian-student relationship');
  }
  const rows = await db.all<{ permissions_json: string; effective_from: string; effective_to: string | null }>(
    `SELECT permissions_json, effective_from, effective_to
     FROM guardian_student_relationship
     WHERE school_id = ? AND guardian_user_id = ? AND student_id = ?`,
    [actor.schoolId, actor.actorId, studentId],
  );
  // Order kept: relationship → permission (on an ACTIVE row) → restriction.
  const ok = rows.some(
    (r) => isActiveInterval(r.effective_from, r.effective_to, now) && parseStringArray(r.permissions_json).includes('create_delegation'),
  );
  if (!ok) {
    throw new ApiError(403, 'PERMISSION_DENIED', 'Guardian lacks create_delegation permission');
  }
  if (eligibility === 'restricted') {
    throw new ApiError(409, 'PICKUP_RESTRICTED', 'Not available for this student; see the office');
  }
}

/** Q-RF5-B pending: fail closed on current ineligibility using this route's frozen issuance codes. */
export async function assertCreateReplayEligible(db:DbClient,actor:ActorContext,delegationId:string):Promise<void>{
 const row=await db.get<{student_id:string;creator_user_id:string}>(`SELECT student_id,creator_user_id FROM delegation WHERE id=? AND school_id=?`,[delegationId,actor.schoolId]);
 if(!row || row.creator_user_id!==actor.actorId)throw new ApiError(403,'RELATIONSHIP_REQUIRED','No active guardian-student relationship');
 if(await guardianEligibility(db,actor.schoolId,actor.actorId,row.student_id,new Date())!=='eligible')await requireLinkedWithCreatePerm(db,actor,row.student_id);
}

export async function listDelegations(
  db: DbClient,
  actor: ActorContext,
  query: { schoolDate?: string; studentId?: string },
) {
  // P2-084: visibility scoped by the shared guardianEligibility (not any relationship row). Rows for a
  // restricted / expired-only student are omitted (visibility only: nothing voided or changed, and the
  // hidden rows are skipped before lazy expiry). GET by id and revoke stay creator-scoped (unchanged).
  const allowed = await eligibleStudentIds(db, actor.schoolId, actor.actorId);
  if (allowed.size === 0) return { delegations: [] };

  let sql = `SELECT * FROM delegation WHERE school_id = ? AND creator_user_id = ?`;
  const params: DbParam[] = [actor.schoolId, actor.actorId];
  if (query.schoolDate) {
    assertSchoolDate(query.schoolDate); // P2-066
    sql += ` AND school_date = ?`;
    params.push(query.schoolDate);
  }
  if (query.studentId) {
    sql += ` AND student_id = ?`;
    params.push(query.studentId);
  }
  const rows = await db.all<DelegationRow>(sql, params);
  const now = new Date();
  const mapped = [];
  for (const r of rows) {
    if (!allowed.has(String(r.student_id))) continue;
    const expired = await lazyExpireDelegation(db, r, now);
    mapped.push(toDto(expired));
  }
  return { delegations: mapped };
}

export async function getDelegation(
  db: DbClient,
  actor: ActorContext,
  delegationId: string,
) {
  assertDelegationId(delegationId);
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
  await assertDelegationEligible(db,actor.schoolId,delegationId);
  const expired = await lazyExpireDelegation(db, row);
  return toDto(expired);
}

/**
 * P2-105b (Security NF-15): the create response minus its plaintext claimToken, for persisting in
 * idempotency_record.response_body. The token is only on the first 201 (delegation_claim keeps its hash);
 * a same-key replay returns the delegation without it.
 */
export function delegationIdempotencyBody<T extends { claimToken?: string }>(dto: T): Omit<T, 'claimToken'> {
  const { claimToken: _secret, ...rest } = dto;
  return rest;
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
  // Authz first — never leak validation details for unrelated students.
  await requireLinkedWithCreatePerm(db, actor, body.studentId);
  // P2-066: strict calendar date before the DB (pg would 500 on 2026-02-30).
  assertSchoolDate(body.schoolDate);

  const windowStart = new Date(body.windowStart);
  const windowEnd = new Date(body.windowEnd);
  if (Number.isNaN(windowStart.getTime()) || Number.isNaN(windowEnd.getTime())) {
    throw new ApiError(422, 'VALIDATION', 'windowStart/windowEnd must be ISO date-times');
  }
  if (windowEnd.getTime() <= windowStart.getTime()) {
    throw new ApiError(422, 'VALIDATION', 'windowEnd must be after windowStart');
  }
  if (windowEnd.getTime() <= Date.now()) {
    throw new ApiError(422, 'VALIDATION', 'windowEnd must be in the future');
  }

  const student = await db.get<{ id: string; school_id: string }>(
    `SELECT id, school_id FROM student WHERE id = ? AND school_id = ? AND active = 1`,
    [body.studentId, actor.schoolId],
  );
  if (!student) {
    throw new ApiError(404, 'NOT_FOUND', 'Student not found in school');
  }

  // P2-110 (b): the delegation and its claim are written in ONE transaction (joins the caller's transaction,
  // e.g. the idempotent create in register.ts), so a failure between them leaves neither row.
  return db.transaction(async () => {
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

    // One-time claim token for Parent → delegate-web deep link (hash only in DB).
    const claimToken = mintDelegationClaimToken();
    const claimId = randomUUID();
    await db.run(
      `INSERT INTO delegation_claim
        (id, tenant_id, school_id, delegation_id, token_hash, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [claimId, actor.tenantId, actor.schoolId, id, sha256(claimToken), body.windowEnd],
    );

    const row = await db.get<DelegationRow>(`SELECT * FROM delegation WHERE id = ?`, [id]);
    if (!row) throw new ApiError(500, 'INTERNAL', 'Delegation insert failed');
    // P2-123j / P2-120f AU-2: delegation.created in the same transaction, after the
    // claim insert. Never include delegate_name, delegate_contact, the claim token,
    // its hash, or the claim id. Idempotent replay in register.ts never re-enters here.
    await insertSuccessAuditEvent(db, {
      tenantId: actor.tenantId,
      schoolId: actor.schoolId,
      actorId: actor.actorId,
      action: 'delegation.created',
      entityType: 'delegation',
      entityId: String(row.id),
      reason: null,
      stateVersion: 1,
      beforeState: null,
      afterState: {
        state: 'active',
        version: 1,
        authorizationRevision: 1,
        studentId: String(row.student_id),
        schoolDate: schoolDateOnly(row.school_date),
        windowStart: isoTs(row.window_start),
        windowEnd: isoTs(row.window_end),
        actorRole: 'guardian',
      },
      recordedAt: now,
    });
    // P2-103 (PF-1): same normalization as windowEnd (the request value echoed in its own form before).
    return toDto(row, { claimToken, claimExpiresAt: isoTs(body.windowEnd) });
  });
}

function alreadyCommittedRevokeResponse(row: DelegationRow) {
  return {
    delegationId: String(row.id),
    revocationStatus: 'already_committed' as const,
    alreadyCommittedRelease: true,
    releaseCommitId: row.consumption_release_commit_id
      ? String(row.consumption_release_commit_id)
      : null,
    staffAlertRecommended: true,
    version: Number(row.version),
    parentStatus: mapParentDelegationStatus(String(row.state)),
  };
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
  assertRequestTextMaxLength(body.reason, 'reason');
  assertDelegationId(delegationId);

  return await db.transaction(async () => {
    const raw = await db.get<DelegationRow>(
      `SELECT * FROM delegation WHERE id = ? AND school_id = ?`,
      [delegationId, actor.schoolId],
    );
    if (!raw || String(raw.creator_user_id) !== actor.actorId) {
      throw new ApiError(404, 'NOT_FOUND', 'Delegation not found');
    }

    // P2-123j NF-22: take the delegation row lock first, then re-read and decide.
    // Revoke does not take the student advisory lock (commit takes advisory first,
    // then later updates this row). Locking only the delegation row cannot deadlock
    // with that order. decideRevoke runs before the expectedVersion check so a
    // commit that already consumed the grant returns already_committed (OpenAPI
    // RevokeDelegationResponse / spec 05:26) instead of 409 VERSION_CONFLICT or a
    // false confirmed 200. The CAS requires exactly one updated active row.
    await db.run(
      `UPDATE delegation SET version = version WHERE id = ? AND school_id = ?`,
      [delegationId, actor.schoolId],
    );
    const locked = await db.get<DelegationRow>(
      `SELECT * FROM delegation WHERE id = ? AND school_id = ?`,
      [delegationId, actor.schoolId],
    );
    if (!locked || String(locked.creator_user_id) !== actor.actorId) {
      throw new ApiError(404, 'NOT_FOUND', 'Delegation not found');
    }

    await assertDelegationEligible(db,actor.schoolId,delegationId);
    const row = await lazyExpireDelegation(db, locked);

    const decision = decideRevoke({
      grantState: row.state as Parameters<typeof decideRevoke>[0]['grantState'],
    });

    if (decision.code === 'ALREADY_COMMITTED') {
      return alreadyCommittedRevokeResponse(row);
    }

    if (!decision.ok) {
      throw new ApiError(409, decision.code, decision.message);
    }

    if (Number(row.version) !== body.expectedVersion) {
      throw new ApiError(409, 'VERSION_CONFLICT', 'expectedVersion mismatch');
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

    const upd = await db.run(
      `UPDATE delegation SET state = 'revoked', version = ?, authorization_revision = authorization_revision + 1
       WHERE id = ? AND version = ? AND state = 'active'`,
      [sm.version, delegationId, body.expectedVersion],
    );
    if (upd.changes !== 1) {
      const after = await db.get<DelegationRow>(
        `SELECT * FROM delegation WHERE id = ? AND school_id = ?`,
        [delegationId, actor.schoolId],
      );
      if (after && String(after.state) === 'consumed') {
        return alreadyCommittedRevokeResponse(after);
      }
      throw new ApiError(409, 'VERSION_CONFLICT', 'expectedVersion mismatch');
    }

    // P2-123j / P2-120f AU-2: delegation.revoked only after the CAS changed exactly
    // one row. already_committed and refusals write no audit row (Q-C OPEN).
    await insertSuccessAuditEvent(db, {
      tenantId: actor.tenantId,
      schoolId: actor.schoolId,
      actorId: actor.actorId,
      action: 'delegation.revoked',
      entityType: 'delegation',
      entityId: String(row.id),
      reason: body.reason.trim(),
      stateVersion: sm.version,
      beforeState: {
        state: 'active',
        version: Number(row.version),
        authorizationRevision: Number(row.authorization_revision),
      },
      afterState: {
        state: 'revoked',
        version: sm.version,
        authorizationRevision: Number(row.authorization_revision) + 1,
        actorRole: 'guardian',
      },
    });

    return {
      delegationId: String(row.id),
      revocationStatus: 'confirmed' as const,
      alreadyCommittedRelease: false,
      releaseCommitId: null,
      staffAlertRecommended: false,
      version: sm.version,
      parentStatus: 'revoked' as const,
    };
  });
}
