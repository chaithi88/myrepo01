import {assertDriverPersonBound} from './pickupPersonBinding.js';
import {lockVisitParty} from './authorizationProtocolService.js';
import { v4 as uuidv4 } from 'uuid';
import type { DbClient } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { ApiError } from '../util/errors.js';
import { getSessionScoped } from './sessionService.js';
import { getVisitScoped } from './visitService.js';

/**
 * Enhanced Security driver-verification WRITE (M1 path).
 * Driver verification only. Delegation reserve/commit lives in authorizationProtocolService (P2-004 / RG-011).
 * Plate/RFID observation is never treated as driver authorization.
 */
export async function recordDriverVerification(
  db: DbClient,
  actor: ActorContext,
  visitId: string,
  body: {
    driverPersonId: string;
    approvedMethod: string;
    authorizationRevision?: unknown;
    evidenceReference?: string | null;
    expectedVersion?: number;
  },
) {
  const visit = await getVisitScoped(db, actor, visitId);
  const session = await getSessionScoped(db, actor, String(visit.session_id));

  if (session.mode !== 'ENHANCED_SECURITY') {
    throw new ApiError(
      403,
      'ENHANCED_ONLY',
      'Driver verification write is only allowed in ENHANCED_SECURITY sessions',
    );
  }

  if (!body.driverPersonId || !body.approvedMethod) {
    throw new ApiError(
      400,
      'INVALID_VERIFICATION',
      'driverPersonId and approvedMethod are required',
    );
  }
  // C5: validate the RAW body value (never Number(v) first). Omitted is valid (C9 optional,
  // held for Chandra). null / non-integer / out of range → 422 VALIDATION, fixed message, no echo.
  // Checked after 404 (getVisitScoped) and 403 ENHANCED_ONLY, before VERSION_CONFLICT.
  const REVISION_MSG = 'authorizationRevision must be an integer from 1 to 2147483647';
  const revisionSent = Object.prototype.hasOwnProperty.call(body, 'authorizationRevision');
  if (revisionSent) {
    const raw = body.authorizationRevision;
    if (!(typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 2147483647)) {
      throw new ApiError(422, 'VALIDATION', REVISION_MSG);
    }
  }

  if (body.expectedVersion !== undefined && Number(body.expectedVersion) !== Number(visit.version)) {
    throw new ApiError(
      409,
      'VERSION_CONFLICT',
      `expected version ${body.expectedVersion} but visit is at ${visit.version}`,
    );
  }

  return db.transaction(async () => {
  // Same row locks as QR/arrival/takeover; re-resolve canonical identity after acquiring them.
  const students=await db.all<{student_id:string}>(`SELECT student_id FROM visit_student WHERE visit_id = ? ORDER BY student_id`,[visitId]);
  for(const student of students) await lockVisitParty(db,visitId,String(student.student_id));
  const bound=await assertDriverPersonBound(db,actor,visitId,body.driverPersonId);
  const personId=bound.personId;
  // C1: compare a sent revision for a delegate party AFTER the 403 binding check; store/echo
  // the grant's value, never the client's. Guardian always stores 0 (sent value ignored).
  let storedRevision = 0;
  if (bound.delegationId) {
    const grant = await db.get<{ authorization_revision: number }>(
      `SELECT authorization_revision FROM delegation WHERE id = ? AND school_id = ? AND tenant_id = ? AND student_id = ?`,
      [bound.delegationId, actor.schoolId, actor.tenantId, bound.studentId],
    );
    if (!grant) {
      throw new ApiError(403, 'AUTHORIZATION_INVALID', 'Authorization is not valid for this visit');
    }
    const grantRevision = Number(grant.authorization_revision);
    if (revisionSent && body.authorizationRevision !== grantRevision) {
      throw new ApiError(409, 'STALE_AUTHORIZATION', 'Authorization revision mismatch');
    }
    storedRevision = grantRevision;
  }
  const id = uuidv4();
  // P2-101 NF-10: recorded_at from the same app clock as visit_party.recorded_at (handoff binds a
  // verification to the committed party by "recorded at/after the party was recorded").
  await db.run(
    `INSERT INTO driver_verification
      (id, visit_id, verifier_user_id, method, person_ref, authorization_revision, recorded_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      visitId,
      actor.actorId,
      body.approvedMethod,
      personId,
      storedRevision,
      new Date().toISOString(),
    ],
  );

  await db.run(
    `INSERT INTO audit_event
      (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, outcome, reason, state_version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      uuidv4(),
      actor.tenantId,
      actor.schoolId,
      actor.actorId,
      'driver_verification.recorded',
      'driver_verification',
      id,
      'accepted',
      body.evidenceReference ?? null,
      Number(visit.version),
    ],
  );

  return {
    verificationId: id,
    visitId,
    driverPersonId: personId,
    approvedMethod: body.approvedMethod,
    authorizationRevision: storedRevision,
    evidenceReference: body.evidenceReference ?? null,
    sessionMode: session.mode,
    // Explicit: this record is staff/verifier write — not inferred from plate/RFID
    inferredFromObservation: false,
  };
  });
}

export async function listVerificationsForVisit(
  db: DbClient, actor: ActorContext, visitId: string) {
  await getVisitScoped(db, actor, visitId);
  const rows = await db.all<{
    id: string;
    visit_id: string;
    verifier_user_id: string;
    method: string;
    person_ref: string;
    authorization_revision: number;
    recorded_at: string;
  }>(`SELECT * FROM driver_verification WHERE visit_id = ? ORDER BY recorded_at`, [visitId]);
  return rows.map((r) => ({
    verificationId: String(r.id),
    visitId: String(r.visit_id),
    verifierUserId: String(r.verifier_user_id),
    approvedMethod: String(r.method),
    driverPersonId: String(r.person_ref),
    authorizationRevision: Number(r.authorization_revision),
    recordedAt: String(r.recorded_at),
  }));
}
