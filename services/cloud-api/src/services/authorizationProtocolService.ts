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
import { ApiError } from '../util/errors.js';
import { sha256 } from '../util/hash.js';
import { lazyExpireDelegation } from './delegationService.js';
import { assertVisitNotDisassociated } from './visitService.js';

const DEFAULT_RESERVATION_TTL_MS = 30_000;

type DelegationRow = {
  id: string;
  tenant_id: string;
  school_id: string;
  student_id: string;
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
  release_commit_id: string | null;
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
): Promise<{ mode: string; school_id: string }> {
  const session = await db.get<{ mode: string; school_id: string; status: string }>(
    `SELECT mode, school_id, status FROM dismissal_session WHERE id = ? AND school_id = ?`,
    [sessionId, actor.schoolId],
  );
  if (!session) throw new ApiError(404, 'NOT_FOUND', 'Session not found');
  return { mode: String(session.mode), school_id: String(session.school_id) };
}

async function activeEdgeEpoch(db: DbClient, schoolId: string): Promise<number> {
  const row = await db.get<{ epoch: number }>(
    `SELECT epoch FROM edge_controller_epoch WHERE school_id = ?`,
    [schoolId],
  );
  return row ? Number(row.epoch) : 1;
}

/** Staff scan: validate opaque QR. Does NOT consume. */
export async function validateQrPresentation(
  db: DbClient,
  actor: ActorContext,
  body: { opaqueToken: string; visitId: string },
) {
  if (!body.opaqueToken || !body.visitId) {
    throw new ApiError(422, 'VALIDATION', 'opaqueToken and visitId required');
  }

  const visit = await db.get<{ id: string; school_id: string; session_id: string }>(
    `SELECT id, school_id, session_id FROM vehicle_visit WHERE id = ? AND school_id = ?`,
    [body.visitId, actor.schoolId],
  );
  if (!visit) {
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

  const grantRaw = await db.get<DelegationRow>(
    `SELECT * FROM delegation WHERE id = ?`,
    [presentation.delegation_id],
  );
  if (!grantRaw || String(grantRaw.school_id) !== actor.schoolId) {
    return {
      valid: false,
      reasonCode: 'WRONG_SCOPE',
      message: 'Grant school/session mismatch',
      delegationId: null,
      studentId: null,
      state: null,
      authorizationRevision: null,
      consumed: false,
    };
  }

  const grant = await lazyExpireDelegation(
    db,
    grantRaw as Parameters<typeof lazyExpireDelegation>[1],
  );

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

  // Re-read to prove validate did not mutate
  const after = await db.get<{ state: string; consumption_release_commit_id: string | null }>(
    `SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`,
    [grant.id],
  );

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
  const existing = await db.get<ReservationRow>(
    `SELECT * FROM release_reservation WHERE school_id = ? AND idempotency_key = ?`,
    [actor.schoolId, idempotencyKey],
  );
  if (existing) {
    return {
      reservationId: String(existing.id),
      delegationId: String(existing.delegation_id),
      studentId: String(existing.student_id),
      visitId: existing.visit_id ? String(existing.visit_id) : null,
      sessionId: String(existing.session_id),
      authorizationRevision: Number(existing.authorization_revision),
      edgeEpoch: Number(existing.edge_epoch),
      expiresAt: String(existing.expires_at),
      releaseCommitId: existing.release_commit_id
        ? String(existing.release_commit_id)
        : null,
      replay: true,
    };
  }

  const grant = await loadDelegation(db, actor, delegationId);
  if (String(grant.student_id) !== body.studentId) {
    throw new ApiError(409, 'STUDENT_MISMATCH', 'studentId does not match delegation');
  }

  const session = await loadSessionMode(db, actor, body.sessionId);
  const epoch = await activeEdgeEpoch(db, actor.schoolId);

  if (body.visitId) {
    const visit = await db.get<{ id: string; session_id: string }>(
      `SELECT id, session_id FROM vehicle_visit WHERE id = ? AND school_id = ?`,
      [body.visitId, actor.schoolId],
    );
    if (!visit) throw new ApiError(404, 'NOT_FOUND', 'Visit not found');
    if (String(visit.session_id) !== body.sessionId) {
      throw new ApiError(409, 'VISIT_SESSION_MISMATCH', 'Visit does not belong to session');
    }
    // P2-048b: a disassociated visit cannot be Enhanced-reserved. Fail fast; re-checked in the tx.
    await assertVisitNotDisassociated(db, actor.schoolId, body.visitId);
  }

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

  // P2-048b: the disassociation re-check and the reservation insert share one transaction.
  await db.transaction(async () => {
    await assertVisitNotDisassociated(db, actor.schoolId, body.visitId ?? null);
    await db.run(
      `INSERT INTO release_reservation
        (id, tenant_id, school_id, session_id, delegation_id, student_id, visit_id,
         authorization_revision, edge_epoch, idempotency_key, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        reservationId,
        actor.tenantId,
        actor.schoolId,
        body.sessionId,
        delegationId,
        body.studentId,
        body.visitId ?? null,
        Number(body.authorizationRevision),
        Number(body.edgeEpoch),
        idempotencyKey,
        expiresAt,
      ],
    );
  });

  return {
    reservationId,
    delegationId,
    studentId: body.studentId,
    visitId: body.visitId ?? null,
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
  return await db.transaction(async () => {
    // Protocol-level idempotency: prior commit for this key
    const priorRes = await db.get<ReservationRow>(
      `SELECT * FROM release_reservation
       WHERE school_id = ? AND idempotency_key = ? AND release_commit_id IS NOT NULL`,
      [actor.schoolId, idempotencyKey],
    );
    if (priorRes?.release_commit_id) {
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

    const reservation = await db.get<ReservationRow>(
      `SELECT * FROM release_reservation WHERE id = ? AND school_id = ?`,
      [body.reservationId, actor.schoolId],
    );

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
      new Date(String(reservation.expires_at)).getTime() < Date.now();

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

    // P2-048b: re-check at the linearization point, inside this transaction and before any write,
    // so a visit disassociated after a successful reserve cannot be committed. The rejection does
    // not touch the reservation (no release, no consume, no expiry change) or the grant.
    await assertVisitNotDisassociated(
      db,
      actor.schoolId,
      reservation.visit_id == null ? null : String(reservation.visit_id),
    );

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

    await db.run(
      `UPDATE release_reservation SET release_commit_id = ? WHERE id = ?`,
      [releaseCommitId, reservation.id],
    );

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
