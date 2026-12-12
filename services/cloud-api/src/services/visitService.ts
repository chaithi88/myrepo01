import { v4 as uuidv4 } from 'uuid';
import {
  transitionVehicleVisit,
  type OperatingMode,
  type TransitionContext,
  type VehicleVisitState,
} from '@rideguard/domain';
import type { DbClient } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { ApiError } from '../util/errors.js';
import { assertRequestTextMaxLength } from '../util/textLimits.js';
import { getSessionScoped, assertSessionAcceptsLiveWrites } from './sessionService.js';
import { insertRawAuditEvent, insertRawOutboxEvent } from '../util/rawAudit.js';
import { beginIdempotent, createIdempotentInTx } from './idempotency.js';
import { isVisitExitTerminalState } from '../policy/p2-131-disposition-policy.js';
import { lockStudentRelease } from './studentDateRelease.js';

export interface VisitRow {
  id: string;
  tenant_id: string;
  school_id: string;
  session_id: string;
  lane_id: string | null;
  vehicle_id: string | null;
  family_id: string | null;
  state: string;
  version: number;
}

/** Edge NormalizedObservation + cloud session binding (SIMULATED ingest). */
export interface ObservationIngestBody {
  sessionId?: string;
  deviceId: string;
  deviceSequence: number;
  observedAt: string;
  receivedAt?: string;
  laneId: string;
  observationType: string;
  credentialRef?: string | null;
  plateNormalized?: string | null;
  plateJurisdiction?: string | null;
  quality?: number | null;
  evidencePointer?: string | null;
  simulationMode?: boolean;
  loopOccupied?: boolean;
  rawPayload?: unknown;
}

export interface ObservationReceipt {
  receiptId: string;
  duplicate: boolean;
  visitId: string | null;
  associationConflict: boolean;
  autoAuthorize: false;
  simulationMode: true;
  matchedVehicleId: string | null;
  label: 'SIMULATED';
}

const CONFLICT_WINDOW_MS = 5000;
const OPEN_VISIT_STATES = new Set([
  'detected',
  'needs_resolution',
  'queued',
  'assigned_to_batch',
  'loading',
]);

async function toVisitDto(
  db: DbClient, row: VisitRow) {
  const students = await db.all<{ student_id: string }>(
    `SELECT student_id FROM visit_student WHERE visit_id = ?`,
    [row.id],
  );
  return {
    visitId: row.id,
    sessionId: row.session_id,
    schoolId: row.school_id,
    laneId: row.lane_id,
    vehicleId: row.vehicle_id,
    familyId: row.family_id,
    state: row.state,
    version: Number(row.version),
    studentIds: students.map((s) => String(s.student_id)),
    ...(await disassociationFields(db, row)),
  };
}

async function disassociationFields(db: DbClient, row: VisitRow) {
  const disassociation = await latestVisitDisassociation(db, String(row.school_id), String(row.id));
  return { disassociated: disassociation != null, disassociation };
}

function ctx(
  actor: ActorContext,
  sessionId: string,
  mode: OperatingMode,
  version: number,
  expectedVersion: number,
  idempotencyKey: string,
  extra: Partial<TransitionContext> = {},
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

function resolveSessionId(body: ObservationIngestBody, headerSessionId?: string | null): string  {
  const sessionId = body.sessionId ?? headerSessionId ?? null;
  if (!sessionId) {
    throw new ApiError(
      400,
      'SESSION_REQUIRED',
      'sessionId is required in body or X-Session-Id header (Edge host must supply school-scoped session)',
    );
  }
  return sessionId;
}

function assertObservationShape(body: ObservationIngestBody): void  {
  if (!body.deviceId || typeof body.deviceId !== 'string') {
    throw new ApiError(400, 'INVALID_OBSERVATION', 'deviceId is required');
  }
  if (body.deviceSequence === undefined || body.deviceSequence === null || Number.isNaN(Number(body.deviceSequence))) {
    throw new ApiError(400, 'INVALID_OBSERVATION', 'deviceSequence is required');
  }
  if (!body.observedAt) {
    throw new ApiError(400, 'INVALID_OBSERVATION', 'observedAt is required');
  }
  if (!body.laneId) {
    throw new ApiError(400, 'INVALID_OBSERVATION', 'laneId is required');
  }
  const allowed = new Set(['rfid', 'lpr', 'loop', 'manual']);
  if (!allowed.has(body.observationType)) {
    throw new ApiError(400, 'INVALID_OBSERVATION', 'observationType must be rfid|lpr|loop|manual');
  }
  if (body.quality !== undefined && body.quality !== null) {
    const q = Number(body.quality);
    if (q < 0 || q > 1) {
      throw new ApiError(400, 'INVALID_OBSERVATION', 'quality must be between 0 and 1');
    }
  }
  assertOpaqueEvidencePointer(body.evidencePointer);
}

/**
 * SEC-010: evidencePointer is an opaque synthetic reference (sim://…), not a
 * fetchable capability URL. There is no media fetch route; reject schemes that
 * would persist a raw photo/media URL. Fail closed before any write.
 */
const FETCHABLE_EVIDENCE_URL = /^(https?:|data:|blob:|\/\/)/i;

function assertOpaqueEvidencePointer(pointer: string | null | undefined): void {
  if (pointer == null) return;
  const value = pointer.trim();
  if (value === '') return;
  if (FETCHABLE_EVIDENCE_URL.test(value)) {
    throw new ApiError(
      400,
      'EVIDENCE_URL_FORBIDDEN',
      'evidencePointer must be an opaque synthetic reference, not a fetchable media URL',
    );
  }
}

async function pairsCredentialToPlate(credentialRef: string, plateNormalized: string, db: DbClient, schoolId: string): Promise<boolean> {
  // Synthetic Edge convention: PAIR:<PLATE>
  if (credentialRef === `PAIR:${plateNormalized}`) return true;
  const cred = await db.get<{ vehicle_id: string | null }>(
    `SELECT vehicle_id FROM rfid_credential
     WHERE school_id = ? AND identifier = ? AND status = 'active'`,
    [schoolId, credentialRef],
  );
  if (!cred?.vehicle_id) return false;
  const vehicle = await db.get<{ plate_normalized: string }>(
    `SELECT plate_normalized FROM vehicle WHERE id = ? AND school_id = ?`,
    [String(cred.vehicle_id), schoolId],
  );
  return Boolean(vehicle && String(vehicle.plate_normalized) === plateNormalized);
}

async function detectConflictForIngest(
  db: DbClient,
  actor: ActorContext,
  sessionId: string,
  body: ObservationIngestBody,
): Promise<{ conflict: boolean; peerCredential?: string | null; peerPlate?: string | null }> {
  const observedMs = Date.parse(body.observedAt);
  if (!Number.isFinite(observedMs)) return { conflict: false };

  if (body.observationType === 'lpr' && body.plateNormalized) {
    const peers = await db.all<{ credential_ref: string | null; observed_at: string }>(
      `SELECT credential_ref, observed_at FROM observation
       WHERE school_id = ? AND session_id = ? AND lane_id = ?
         AND observation_type = 'rfid' AND credential_ref IS NOT NULL
       ORDER BY observed_at DESC LIMIT 20`,
      [actor.schoolId, sessionId, body.laneId],
    );
    for (const peer of peers) {
      const peerMs = Date.parse(String(peer.observed_at));
      if (!Number.isFinite(peerMs) || Math.abs(peerMs - observedMs) > CONFLICT_WINDOW_MS) continue;
      const cred = String(peer.credential_ref);
      if (!await pairsCredentialToPlate(cred, body.plateNormalized, db, actor.schoolId)) {
        return { conflict: true, peerCredential: cred, peerPlate: body.plateNormalized };
      }
    }
  }

  if (body.observationType === 'rfid' && body.credentialRef) {
    const peers = await db.all<{ plate_normalized: string | null; observed_at: string }>(
      `SELECT plate_normalized, observed_at FROM observation
       WHERE school_id = ? AND session_id = ? AND lane_id = ?
         AND observation_type = 'lpr' AND plate_normalized IS NOT NULL
       ORDER BY observed_at DESC LIMIT 20`,
      [actor.schoolId, sessionId, body.laneId],
    );
    for (const peer of peers) {
      const peerMs = Date.parse(String(peer.observed_at));
      if (!Number.isFinite(peerMs) || Math.abs(peerMs - observedMs) > CONFLICT_WINDOW_MS) continue;
      const plate = String(peer.plate_normalized);
      if (!await pairsCredentialToPlate(body.credentialRef, plate, db, actor.schoolId)) {
        return { conflict: true, peerCredential: body.credentialRef, peerPlate: plate };
      }
    }
  }

  return { conflict: false };
}

async function matchVehicle(
  db: DbClient,
  actor: ActorContext,
  body: ObservationIngestBody,
): Promise<{ vehicleId: string | null; familyId: string | null }> {
  if (body.plateNormalized) {
    const vehicle = await db.get<{ id: string; family_id: string | null }>(
      `SELECT id, family_id FROM vehicle WHERE school_id = ? AND plate_normalized = ?`,
      [actor.schoolId, body.plateNormalized],
    );
    if (vehicle) {
      return {
        vehicleId: String(vehicle.id),
        familyId: vehicle.family_id ? String(vehicle.family_id) : null,
      };
    }
  }

  if (body.credentialRef) {
    const cred = await db.get<{ vehicle_id: string | null }>(
      `SELECT vehicle_id FROM rfid_credential
       WHERE school_id = ? AND identifier = ? AND status = 'active'`,
      [actor.schoolId, body.credentialRef],
    );
    if (cred?.vehicle_id) {
      const vehicle = await db.get<{ id: string; family_id: string | null }>(
        `SELECT id, family_id FROM vehicle WHERE id = ? AND school_id = ?`,
        [String(cred.vehicle_id), actor.schoolId],
      );
      if (vehicle) {
        return {
          vehicleId: String(vehicle.id),
          familyId: vehicle.family_id ? String(vehicle.family_id) : null,
        };
      }
    }
  }

  return { vehicleId: null, familyId: null };
}

async function findOpenVisit(
  db: DbClient,
  actor: ActorContext,
  sessionId: string,
  laneId: string,
  vehicleId: string | null,
): Promise<VisitRow | undefined> {
  if (vehicleId) {
    const byVehicle = await db.get<VisitRow>(
      `SELECT * FROM vehicle_visit
       WHERE school_id = ? AND session_id = ? AND vehicle_id = ?
         AND state IN ('detected','needs_resolution','queued','assigned_to_batch','loading')
       ORDER BY created_at DESC LIMIT 1`,
      [actor.schoolId, sessionId, vehicleId],
    );
    if (byVehicle) return byVehicle;
  }
  // Unmatched identifying observations may share lane open needs_resolution visit
  return await db.get<VisitRow>(
    `SELECT * FROM vehicle_visit
     WHERE school_id = ? AND session_id = ? AND lane_id = ? AND vehicle_id IS NULL
       AND state = 'needs_resolution'
     ORDER BY created_at DESC LIMIT 1`,
    [actor.schoolId, sessionId, laneId],
  );
}

/**
 * Ingest Edge-shaped observation. Plate/RFID match may create/link a visit.
 * Plate/RFID is NOT driver authorization. RFID vs LPR mismatch → conflict-safe,
 * never auto-authorize release.
 *
 * Edge host must supply sessionId in JSON body or X-Session-Id header.
 */
export async function ingestObservation(
  db: DbClient,
  actor: ActorContext,
  body: ObservationIngestBody,
  headerSessionId?: string | null,
): Promise<ObservationReceipt>  {
  assertObservationShape(body);
  const sessionId = resolveSessionId(body, headerSessionId);
  await getSessionScoped(db, actor, sessionId);

  const deviceSequence = Number(body.deviceSequence);
  const existing = await db.get<{
    id: string;
    visit_id: string | null;
    association_conflict: number;
  }>(
    `SELECT id, visit_id, association_conflict FROM observation
     WHERE school_id = ? AND device_id = ? AND device_sequence = ?`,
    [actor.schoolId, body.deviceId, deviceSequence],
  );
  if (existing) {
    return {
      receiptId: String(existing.id),
      duplicate: true,
      visitId: existing.visit_id ? String(existing.visit_id) : null,
      associationConflict: Boolean(existing.association_conflict),
      autoAuthorize: false,
      simulationMode: true,
      matchedVehicleId: null,
      label: 'SIMULATED',
    };
  }

  const identifying =
    body.observationType === 'rfid' ||
    body.observationType === 'lpr' ||
    body.observationType === 'manual';

  const conflictInfo = await detectConflictForIngest(db, actor, sessionId, body);
  const match = identifying ? await matchVehicle(db, actor, body) : { vehicleId: null, familyId: null };

  // Conflict: never treat match as authorized identity for release; force needs_resolution
  const associationConflict = conflictInfo.conflict;
  let visitVehicleId = associationConflict ? null : match.vehicleId;
  let visitFamilyId = associationConflict ? null : match.familyId;
  // If conflict but we still know a plate vehicle, keep vehicle for staff resolution UI but flag conflict
  if (associationConflict && match.vehicleId) {
    visitVehicleId = match.vehicleId;
    visitFamilyId = match.familyId;
  }

  const receiptId = uuidv4();
  let visitId: string | null = null;
  const receivedAt = body.receivedAt ?? new Date().toISOString();
  const simulationMode = body.simulationMode !== false ? 1 : 0;
  const metadata = {
    label: 'SIMULATED',
    associationConflict,
    peerCredential: conflictInfo.peerCredential ?? null,
    peerPlate: conflictInfo.peerPlate ?? null,
    // Explicit: plate/tag is NOT driver authorization
    plateOrTagIsNotDriverAuthorization: true,
    autoAuthorize: false,
    rawPayload: body.rawPayload ?? null,
  };

  await db.transaction(async () => {
    if (identifying) {
      const open = await findOpenVisit(db, actor, sessionId, body.laneId, visitVehicleId);
      if (open) {
        visitId = String(open.id);
        const nextState: VehicleVisitState = associationConflict
          ? 'needs_resolution'
          : visitVehicleId
            ? open.state === 'needs_resolution' && visitVehicleId
              ? 'detected'
              : (open.state as VehicleVisitState)
            : 'needs_resolution';
        if (associationConflict || (visitVehicleId && open.vehicle_id !== visitVehicleId)) {
          await db.run(
            `UPDATE vehicle_visit SET vehicle_id = ?, family_id = ?, state = ?, lane_id = COALESCE(lane_id, ?)
             WHERE id = ? AND school_id = ?`,
            [
              visitVehicleId,
              visitFamilyId,
              associationConflict ? 'needs_resolution' : nextState === 'needs_resolution' && visitVehicleId ? 'detected' : open.state,
              body.laneId,
              visitId,
              actor.schoolId,
            ],
          );
        } else if (associationConflict) {
          await db.run(`UPDATE vehicle_visit SET state = 'needs_resolution' WHERE id = ? AND school_id = ?`, [
            visitId,
            actor.schoolId,
          ]);
        }
      } else {
        visitId = uuidv4();
        const state: VehicleVisitState =
          associationConflict || !visitVehicleId ? 'needs_resolution' : 'detected';
        await db.run(
          `INSERT INTO vehicle_visit
            (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [
            visitId,
            actor.tenantId,
            actor.schoolId,
            sessionId,
            body.laneId,
            visitVehicleId,
            visitFamilyId,
            state,
          ],
        );
      }
    }

    await db.run(
      `INSERT INTO observation
        (id, tenant_id, school_id, session_id, device_id, device_sequence, observed_at, received_at,
         lane_id, observation_type, credential_ref, plate_normalized, plate_jurisdiction,
         quality, evidence_pointer, simulation_mode, loop_occupied, visit_id,
         association_conflict, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        receiptId,
        actor.tenantId,
        actor.schoolId,
        sessionId,
        body.deviceId,
        deviceSequence,
        body.observedAt,
        receivedAt,
        body.laneId,
        body.observationType,
        body.credentialRef ?? null,
        body.plateNormalized ?? null,
        body.plateJurisdiction ?? null,
        body.quality ?? null,
        body.evidencePointer ?? null,
        simulationMode,
        body.loopOccupied === undefined ? null : body.loopOccupied ? 1 : 0,
        visitId,
        associationConflict ? 1 : 0,
        JSON.stringify(metadata),
      ],
    );
  });

  return {
    receiptId,
    duplicate: false,
    visitId,
    associationConflict,
    autoAuthorize: false,
    simulationMode: true,
    matchedVehicleId: visitVehicleId,
    label: 'SIMULATED',
  };
}

/** Batch ingest for Edge fixture replay / host flush. Label SIMULATED. */
export async function ingestObservationBatch(
  db: DbClient,
  actor: ActorContext,
  body: { sessionId?: string; observations: ObservationIngestBody[] },
  headerSessionId?: string | null,
): Promise<{ label: 'SIMULATED'; results: ObservationReceipt[] }> {
  if (!Array.isArray(body.observations)) {
    throw new ApiError(400, 'INVALID_BATCH', 'observations array required');
  }
  const sessionId = resolveSessionId(
    { ...body.observations[0], sessionId: body.sessionId ?? body.observations[0]?.sessionId },
    headerSessionId,
  );
  // Validate session once
  await getSessionScoped(db, actor, sessionId);

  const results: ObservationReceipt[] = [];
  for (const obs of body.observations) {
    results.push(
      await ingestObservation(
        db,
        actor,
        { ...obs, sessionId: obs.sessionId ?? body.sessionId ?? sessionId },
        headerSessionId,
      ),
    );
  }
  return { label: 'SIMULATED', results };
}

/** Create + optionally queue a visit with per-student associations (M1 helper). */
export async function createAndQueueVisit(
  db: DbClient,
  actor: ActorContext,
  body: {
    sessionId: string;
    laneId: string;
    vehicleId?: string | null;
    studentIds: string[];
    queueImmediately?: boolean;
  },
  idempotencyKey: string,
) {
  const session = await getSessionScoped(db, actor, body.sessionId);
  if (session.status !== 'active') {
    throw new ApiError(409, 'SESSION_NOT_ACTIVE', 'Session must be active to ingest visits');
  }

  for (const studentId of body.studentIds) {
    const student = await db.get<{ id: string }>(
      `SELECT id FROM student WHERE id = ? AND school_id = ? AND active = 1`,
      [studentId, actor.schoolId],
    );
    if (!student) {
      throw new ApiError(403, 'CROSS_SCHOOL_DENIED', `Student ${studentId} not in school scope`);
    }
  }

  let vehicleId = body.vehicleId ?? null;
  let familyId: string | null = null;
  if (vehicleId) {
    const vehicle = await db.get<{ id: string; family_id: string | null }>(
      `SELECT id, family_id FROM vehicle WHERE id = ? AND school_id = ?`,
      [vehicleId, actor.schoolId],
    );
    if (!vehicle) {
      throw new ApiError(403, 'CROSS_SCHOOL_DENIED', 'Vehicle not in school scope');
    }
    familyId = vehicle.family_id ? String(vehicle.family_id) : null;
  }

  const visitId = uuidv4();
  const initial: VehicleVisitState = vehicleId ? 'detected' : 'needs_resolution';
  const mode = session.mode as OperatingMode;

  await db.transaction(async () => {
    await db.run(
      `INSERT INTO vehicle_visit
        (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        visitId,
        actor.tenantId,
        actor.schoolId,
        body.sessionId,
        body.laneId,
        vehicleId,
        familyId,
        initial,
      ],
    );

    for (const studentId of body.studentIds) {
      await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [visitId, studentId]);
      // INV-01 / P2-131b R2: a start-provisioned expected row (visit null) is bound;
      // an already-final absent/dismissed_other_method row blocks car pickup.
      const existingDismissal = await db.get<{ id: string; state: string; visit_id: string | null }>(
        `SELECT id, state, visit_id FROM student_dismissal WHERE session_id = ? AND student_id = ?`,
        [body.sessionId, studentId],
      );
      if (existingDismissal) {
        const st = String(existingDismissal.state);
        if (st === 'absent' || st === 'dismissed_other_method') {
          throw new ApiError(409, 'STUDENT_UNAVAILABLE', 'Student is not available for car pickup');
        }
        if (st === 'expected' && existingDismissal.visit_id == null) {
          const bind = await db.run(
            `UPDATE student_dismissal SET visit_id = ?, version = version + 1
             WHERE id = ? AND school_id = ? AND state = 'expected' AND visit_id IS NULL`,
            [visitId, existingDismissal.id, actor.schoolId],
          );
          if (Number(bind.changes) !== 1) {
            throw new ApiError(
              409,
              'DISMISSAL_EXISTS',
              'Student already has a dismissal record for this session (INV-01)',
            );
          }
          continue;
        }
        throw new ApiError(
          409,
          'DISMISSAL_EXISTS',
          'Student already has a dismissal record for this session (INV-01)',
        );
      }
      await db.run(
        `INSERT INTO student_dismissal
          (id, tenant_id, school_id, session_id, student_id, visit_id, state, version)
         VALUES (?, ?, ?, ?, ?, ?, 'expected', 1)`,
        [uuidv4(), actor.tenantId, actor.schoolId, body.sessionId, studentId, visitId],
      );
    }

    if (body.queueImmediately !== false) {
      const result = transitionVehicleVisit(
        initial,
        'resolve',
        ctx(actor, body.sessionId, mode, 1, 1, idempotencyKey),
      );
      if (!result.ok) {
        throw new ApiError(409, result.code, result.message);
      }
      await db.run(`UPDATE vehicle_visit SET state = ?, version = ? WHERE id = ?`, [
        result.to,
        result.version,
        visitId,
      ]);
    }
  });

  const row = (await db.get<VisitRow>(`SELECT * FROM vehicle_visit WHERE id = ?`, [visitId]))!;
  return await toVisitDto(db, row);
}

export async function resolveVisit(
  db: DbClient,
  actor: ActorContext,
  visitId: string,
  body: {
    expectedVersion: number;
    selectedVehicleId?: string | null;
    unknown?: boolean;
    reason?: string;
  },
  idempotencyKey: string,
) {
  // P2-059c: optional reason capped at 500 code points (422 VALIDATION over the cap).
  if (body.reason != null && body.reason !== '') {
    assertRequestTextMaxLength(body.reason, 'reason');
  }
  // P2-042f (Security P2-045s obs e): every read that decides the outcome and every write runs
  // in one transaction, and no write happens until the state and version checks pass. A rejected
  // resolve (VERSION_CONFLICT, INVALID_TRANSITION, CROSS_SCHOOL_DENIED) changes nothing: no
  // vehicle/family re-link, no version bump, no audit, no disassociation row.
  await db.transaction(async () => {
    const row = await getVisitScoped(db, actor, visitId);
    const session = await getSessionScoped(db, actor, String(row.session_id));
    const mode = session.mode as OperatingMode;

    let selectedVehicle: { id: string; family_id: string | null } | undefined;
    if (body.selectedVehicleId) {
      selectedVehicle = await db.get<{ id: string; family_id: string | null }>(
        `SELECT id, family_id FROM vehicle WHERE id = ? AND school_id = ?`,
        [body.selectedVehicleId, actor.schoolId],
      );
      if (!selectedVehicle) {
        throw new ApiError(403, 'CROSS_SCHOOL_DENIED', 'Vehicle not in school scope');
      }
    }

    const result = transitionVehicleVisit(
      row.state as VehicleVisitState,
      'resolve',
      ctx(actor, String(row.session_id), mode, Number(row.version), body.expectedVersion, idempotencyKey),
    );
    if (!result.ok) {
      throw new ApiError(409, result.code, result.message);
    }

    // Checks passed. Writes below are version-guarded and verified, so a concurrent change
    // between the read and the write rolls the whole resolve back.
    await db.run(`UPDATE vehicle_visit SET state = ?, version = ? WHERE id = ? AND school_id = ? AND version = ?`, [
      result.to,
      result.version,
      visitId,
      actor.schoolId,
      body.expectedVersion,
    ]);
    const after = await db.get<{ version: number; state: string }>(
      `SELECT version, state FROM vehicle_visit WHERE id = ? AND school_id = ?`,
      [visitId, actor.schoolId],
    );
    if (!after || Number(after.version) !== result.version || String(after.state) !== String(result.to)) {
      throw new ApiError(409, 'VERSION_CONFLICT', 'Visit changed before resolve could be applied');
    }

    if (selectedVehicle) {
      await db.run(`UPDATE vehicle_visit SET vehicle_id = ?, family_id = ? WHERE id = ? AND school_id = ?`, [
        String(selectedVehicle.id),
        selectedVehicle.family_id == null ? null : String(selectedVehicle.family_id),
        visitId,
        actor.schoolId,
      ]);
    }

    // P2-042 C3: unknown:true (no selected vehicle) disassociates the false observation.
    // Persisted as its own visit_disassociation row, named apart from exception resolution.
    // It never resolves an exception, clears a hold, authorizes exit, or marks collected.
    const disassociate = body.unknown === true && !body.selectedVehicleId;
    if (disassociate) {
      await db.run(
        `UPDATE vehicle_visit SET vehicle_id = NULL, family_id = NULL WHERE id = ? AND school_id = ?`,
        [visitId, actor.schoolId],
      );
      await db.run(
        `INSERT INTO visit_disassociation
          (id, tenant_id, school_id, session_id, visit_id, actor_id, prior_vehicle_id, prior_family_id, visit_version, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          uuidv4(),
          actor.tenantId,
          actor.schoolId,
          String(row.session_id),
          visitId,
          actor.actorId,
          row.vehicle_id == null ? null : String(row.vehicle_id),
          row.family_id == null ? null : String(row.family_id),
          result.version,
          new Date().toISOString(),
        ],
      );
      await insertRawAuditEvent(db, {
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'visit_disassociate_observation',
        entityType: 'vehicle_visit',
        entityId: visitId,
        stateVersion: result.version,
        beforeState: String(row.state),
        afterState: String(result.to),
        sessionId: String(row.session_id),
      });
    }
  });

  const updated = (await db.get<VisitRow>(`SELECT * FROM vehicle_visit WHERE id = ?`, [visitId]))!;
  return await toVisitDto(db, updated);
}

export interface VisitDisassociationDto {
  disassociationId: string;
  visitId: string;
  actorId: string;
  disassociatedAt: string | null;
  visitVersion: number;
  /** Disassociation is not exception resolution. */
  resolvesException: false;
  marksCollected: false;
  authorizesExit: false;
}

export async function latestVisitDisassociation(
  db: DbClient,
  schoolId: string,
  visitId: string,
): Promise<VisitDisassociationDto | null> {
  const row = await db.get<{
    id: string;
    visit_id: string;
    actor_id: string;
    created_at: unknown;
    visit_version: number;
  }>(
    `SELECT id, visit_id, actor_id, created_at, visit_version FROM visit_disassociation
     WHERE visit_id = ? AND school_id = ?
     ORDER BY created_at DESC, id DESC`,
    [visitId, schoolId],
  );
  if (!row) return null;
  const at = row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at == null ? null : String(row.created_at);
  return {
    disassociationId: String(row.id),
    visitId: String(row.visit_id),
    actorId: String(row.actor_id),
    disassociatedAt: at,
    visitVersion: Number(row.visit_version),
    resolvesException: false,
    marksCollected: false,
    authorizesExit: false,
  };
}

/**
 * P2-048b (RG-016, approved Oct 9 2026 for the local synthetic build): a visit with a recorded
 * disassociation (any visit_disassociation row for it in this school) cannot be handed off,
 * Enhanced-reserved, or Enhanced-committed. Same key as the P2-042f batch block: the record,
 * not empty vehicle/family fields. There is no route that ends a disassociation and no approved
 * re-link workflow, so the block is permanent for that visit. Callers run this inside the
 * transaction of the state-changing step (and may also run it earlier to fail fast); it only
 * reads, so a rejection writes nothing.
 */
export async function assertVisitNotDisassociated(
  db: DbClient,
  schoolId: string,
  visitId: string | null | undefined,
): Promise<void> {
  if (!visitId) return;
  const row = await db.get<{ id: string }>(
    `SELECT d.id AS id FROM visit_disassociation d WHERE d.visit_id = ? AND d.school_id = ? LIMIT 1`,
    [visitId, schoolId],
  );
  if (row) {
    throw new ApiError(
      409,
      'VISIT_DISASSOCIATED',
      `Visit ${visitId} has a recorded disassociation; it cannot be handed off, reserved, or committed`,
    );
  }
}

const VISIT_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getVisitScoped(
  db: DbClient, actor: ActorContext, visitId: string): Promise<VisitRow>  {
  // NF-19: existing 404 VISIT_NOT_FOUND, before the uuid column read (pg/PGlite 500).
  if (!VISIT_UUID_RE.test(visitId)) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit not found in school scope');
  }
  const row = await db.get<VisitRow>(
    `SELECT * FROM vehicle_visit WHERE id = ? AND school_id = ? AND tenant_id = ?`,
    [visitId, actor.schoolId, actor.tenantId],
  );
  if (!row) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit not found in school scope');
  }
  return row;
}

export async function listVisits(
  db: DbClient, actor: ActorContext, sessionId: string) {
  await getSessionScoped(db, actor, sessionId);
  const rows = await db.all<VisitRow>(
    `SELECT * FROM vehicle_visit WHERE session_id = ? AND school_id = ? ORDER BY created_at`,
    [sessionId, actor.schoolId],
  );
  return Promise.all(rows.map((r) => toVisitDto(db, r)));
}

const VISIT_EXIT_EFFECT_FLAGS = {
  releasesStudent: false,
  clearsHolds: false,
  resolvesCases: false,
  grantsGuardianAuthority: false,
  writesSignalState: false,
} as const;

async function visitMemberBatch(
  db: DbClient,
  actor: ActorContext,
  visitId: string,
): Promise<{ id: string; state: string; version: number } | undefined> {
  return await db.get<{ id: string; state: string; version: number }>(
    `SELECT b.id, b.state, b.version FROM batch_visit bv
     JOIN batch b ON b.id = bv.batch_id
     WHERE bv.visit_id = ? AND b.school_id = ? AND b.tenant_id = ?`,
    [visitId, actor.schoolId, actor.tenantId],
  );
}

/**
 * P2-131c: rcc_operator confirms physical exit (pickup_resolved → exited).
 * Changes no dismissal and writes no signal.
 */
/** P2-131c3 NF-30: lower-case a uuid-shaped path id; anything else is returned unchanged (existing 404s). */
function canonicalUuidPathId(id: string): string {
  return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id.toLowerCase() : id;
}

export async function exitVisit(
  db: DbClient,
  actor: ActorContext,
  visitId: string,
  raw: unknown,
  idempotencyKey: string,
) {
  // P2-131c3 NF-30: canonical lower-case id for the idempotency target, audit entityId, outbox aggregateId
  // and payload (DB row ids are lower-case uuids; pg compares uuid case-insensitively).
  visitId = canonicalUuidPathId(visitId);
  const route = 'POST /v1/visits/:visitId/exit';
  const idem = {
    actorId: actor.actorId,
    route,
    target: visitId,
    key: idempotencyKey,
    requestBody: raw,
  };
  const early = await beginIdempotent(db, idem);
  if (early) return early.body;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError(422, 'VALIDATION', 'exit body must be a JSON object');
  }
  const body = raw as Record<string, unknown>;
  for (const key of Object.keys(body)) {
    if (key !== 'expectedVersion' && key !== 'physicalExitConfirmed') {
      throw new ApiError(422, 'VALIDATION', `Unexpected field ${key}`);
    }
  }
  if (typeof body.expectedVersion !== 'number' || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) {
    throw new ApiError(422, 'VALIDATION', 'expectedVersion must be a positive integer');
  }
  if (typeof body.physicalExitConfirmed !== 'boolean') {
    throw new ApiError(422, 'VALIDATION', 'physicalExitConfirmed must be a boolean');
  }
  if (body.physicalExitConfirmed !== true) {
    throw new ApiError(400, 'EXIT_NOT_CONFIRMED', 'physicalExitConfirmed must be true');
  }
  const expectedVersion = body.expectedVersion;

  const preflight = async () => {
    const row = await getVisitScoped(db, actor, visitId);
    const session = await getSessionScoped(db, actor, String(row.session_id));
    assertSessionAcceptsLiveWrites(session);
    if (Number(row.version) !== expectedVersion) {
      throw new ApiError(
        409,
        'VERSION_CONFLICT',
        `expected version ${expectedVersion} but aggregate is at ${row.version}`,
      );
    }
    const result = transitionVehicleVisit(
      row.state as VehicleVisitState,
      'exit',
      {
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        sessionId: String(row.session_id),
        actorId: actor.actorId,
        expectedVersion,
        currentVersion: Number(row.version),
        idempotencyKey,
        mode: session.mode as OperatingMode,
      },
    );
    if (!result.ok) {
      throw new ApiError(409, result.code, result.message);
    }
    const batch = await visitMemberBatch(db, actor, visitId);
    if (!batch || (String(batch.state) !== 'exit_authorized' && String(batch.state) !== 'clearing')) {
      throw new ApiError(409, 'INVALID_STATE', 'Visit is not in an exit-authorized or clearing batch');
    }
    const bound = await db.all<{ id: string; state: string }>(
      `SELECT id, state FROM student_dismissal WHERE visit_id = ? AND school_id = ? AND tenant_id = ?`,
      [visitId, actor.schoolId, actor.tenantId],
    );
    if (bound.some((d) => !isVisitExitTerminalState(String(d.state)))) {
      throw new ApiError(
        409,
        'BATCH_UNRESOLVED',
        'All visit dispositions must be resolved before exit authorization (INV-07)',
      );
    }
    return { row, session, result, batch };
  };

  await preflight();
  const done = await createIdempotentInTx(
    db,
    { ...idem, status: 200 },
    async () => {
      const { row, session, result, batch } = await preflight();
      const run = await db.run(
        `UPDATE vehicle_visit SET state = ?, version = ?
         WHERE id = ? AND school_id = ? AND version = ? AND state = ?`,
        [result.to, result.version, visitId, actor.schoolId, expectedVersion, String(row.state)],
      );
      if (run.changes !== 1) {
        throw new ApiError(409, 'STALE_VERSION', 'Visit changed before exit');
      }
      const occurredAt = new Date().toISOString();
      const auditId = uuidv4();
      await insertRawAuditEvent(db, {
        id: auditId,
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'visit.exited',
        entityType: 'vehicle_visit',
        entityId: visitId,
        reason: 'visit_exit_confirmed',
        stateVersion: result.version,
        sessionId: String(row.session_id),
        recordedAt: occurredAt,
        beforeState: { state: String(row.state), version: Number(row.version) },
        afterState: {
          state: result.to,
          version: result.version,
          batchId: batch.id,
          physicalExitConfirmed: true,
          actorRole: 'rcc_operator',
        },
      });
      await insertRawOutboxEvent(db, {
        eventId: uuidv4(),
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        sessionId: String(row.session_id),
        aggregateId: visitId,
        aggregateVersion: result.version,
        eventType: 'visit.exited',
        payload: {
          sessionId: String(row.session_id),
          schoolId: actor.schoolId,
          tenantId: actor.tenantId,
          actorId: actor.actorId,
          actorRole: 'rcc_operator',
          auditId,
          expectedVersion,
          version: result.version,
          occurredAt,
          visitId,
          batchId: batch.id,
          fromState: 'pickup_resolved',
          toState: 'exited',
          physicalExitConfirmed: true,
          reasonCode: 'visit_exit_confirmed',
          ...VISIT_EXIT_EFFECT_FLAGS,
        },
      });
      return await toVisitDto(db, await getVisitScoped(db, actor, visitId));
    },
    (created) => created,
  );
  return done.body;
}


const VISIT_CANCEL_SOURCES = new Set([
  'detected',
  'needs_resolution',
  'queued',
  'assigned_to_batch',
  'loading',
]);

const VISIT_CANCEL_BLOCKER_ORDER = [
  'student_held',
  'batch_held',
  'physical_handoff_recorded',
  'release_committed',
  'release_reservation_live',
  'staging_in_progress',
  'student_not_non_car',
  'student_not_expected',
  'not_disassociated',
] as const;

const STAGING_IN_PROGRESS = new Set(['staging_requested', 'staging_acknowledged', 'ready_for_pickup']);

const VISIT_CANCEL_EFFECT_FLAGS = {
  releasesStudent: false,
  clearsHolds: false,
  resolvesCases: false,
  grantsGuardianAuthority: false,
  writesSignalState: false,
} as const;

type VisitCancelReason = 'all_students_non_car' | 'false_detection';
type VisitCancelBlocker = { code: (typeof VISIT_CANCEL_BLOCKER_ORDER)[number]; studentId?: string };

function asTime(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  const n = Date.parse(String(value ?? ''));
  return Number.isFinite(n) ? n : 0;
}

function sortCancelBlockers(blockers: VisitCancelBlocker[]): VisitCancelBlocker[] {
  const rank = new Map(VISIT_CANCEL_BLOCKER_ORDER.map((c, i) => [c, i]));
  return [...blockers].sort((a, b) => {
    const d = (rank.get(a.code) ?? 99) - (rank.get(b.code) ?? 99);
    if (d !== 0) return d;
    return (a.studentId ?? '') < (b.studentId ?? '') ? -1 : (a.studentId ?? '') > (b.studentId ?? '') ? 1 : 0;
  });
}

function throwVisitCancelBlocked(blockers: VisitCancelBlocker[]): never {
  const ordered = sortCancelBlockers(blockers);
  const onlyNotExpected = ordered.every((b) => b.code === 'student_not_expected');
  const onlyBatchHeld = ordered.every((b) => b.code === 'batch_held');
  const onlyHeldKinds = ordered.every((b) => b.code === 'batch_held' || b.code === 'student_held');
  const hasBatchHeld = ordered.some((b) => b.code === 'batch_held');
  const hasStudentHeld = ordered.some((b) => b.code === 'student_held');
  const message = onlyNotExpected
    ? 'Visit cannot be cancelled as false_detection while a bound student is not expected'
    : onlyBatchHeld
      ? 'Visit cannot be cancelled while its batch is held'
      : hasBatchHeld && hasStudentHeld && onlyHeldKinds
        ? 'Visit cannot be cancelled while its batch is held or a student is held'
        : 'Visit cannot be cancelled while a student is held, committed, in reservation or staging';
  throw new ApiError(409, 'INVALID_STATE', message, undefined, { blockers: ordered });
}

async function boundStudentIdsForVisit(
  db: DbClient,
  actor: ActorContext,
  visitId: string,
): Promise<string[]> {
  const fromVisit = await db.all<{ student_id: string }>(
    `SELECT student_id FROM visit_student WHERE visit_id = ?`,
    [visitId],
  );
  const fromDismissal = await db.all<{ student_id: string }>(
    `SELECT student_id FROM student_dismissal WHERE visit_id = ? AND school_id = ? AND tenant_id = ?`,
    [visitId, actor.schoolId, actor.tenantId],
  );
  const ids = new Set<string>();
  for (const r of fromVisit) ids.add(String(r.student_id));
  for (const r of fromDismissal) ids.add(String(r.student_id));
  return [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

async function evaluateVisitCancelBlockers(
  db: DbClient,
  actor: ActorContext,
  visit: VisitRow,
  reason: VisitCancelReason,
  transactionTime: Date,
): Promise<VisitCancelBlocker[]> {
  const blockers: VisitCancelBlocker[] = [];
  const studentIds = await boundStudentIdsForVisit(db, actor, String(visit.id));
  const sessionId = String(visit.session_id);

  // P2-131a5: a member visit of a held batch is blocked (no studentId). Unbatched visits are unchanged.
  const heldBatch = await db.get<{ id: string }>(
    `SELECT b.id FROM batch b
     JOIN batch_visit bv ON bv.batch_id = b.id
     WHERE bv.visit_id = ? AND b.school_id = ? AND b.tenant_id = ? AND b.state = 'held'`,
    [visit.id, actor.schoolId, actor.tenantId],
  );
  if (heldBatch) blockers.push({ code: 'batch_held' });

  if (reason === 'false_detection') {
    const dis = await db.get<{ id: string }>(
      `SELECT id FROM visit_disassociation WHERE visit_id = ? AND school_id = ? LIMIT 1`,
      [visit.id, actor.schoolId],
    );
    if (!dis) blockers.push({ code: 'not_disassociated' });
  }

  if (reason === 'all_students_non_car' && studentIds.length === 0) {
    blockers.push({ code: 'student_not_non_car' });
  }

  for (const studentId of studentIds) {
    const dismissal = await db.get<{
      state: string;
      release_commit_id: string | null;
    }>(
      `SELECT state, release_commit_id FROM student_dismissal
       WHERE session_id = ? AND student_id = ? AND school_id = ? AND tenant_id = ?`,
      [sessionId, studentId, actor.schoolId, actor.tenantId],
    );
    const state = dismissal ? String(dismissal.state) : '';
    if (state === 'held') blockers.push({ code: 'student_held', studentId });
    if (state === 'handed_over') blockers.push({ code: 'physical_handoff_recorded', studentId });

    const reservations = await db.all<{ release_commit_id: string | null; expires_at: unknown }>(
      `SELECT release_commit_id, expires_at FROM release_reservation
       WHERE session_id = ? AND student_id = ? AND school_id = ?`,
      [sessionId, studentId, actor.schoolId],
    );
    const committedRes = reservations.some((r) => r.release_commit_id != null);
    const liveRes = reservations.some(
      (r) => r.release_commit_id == null && asTime(r.expires_at) > transactionTime.getTime(),
    );
    if (state === 'release_authorized' || (dismissal && dismissal.release_commit_id != null) || committedRes) {
      blockers.push({ code: 'release_committed', studentId });
    }
    if (liveRes) blockers.push({ code: 'release_reservation_live', studentId });
    if (STAGING_IN_PROGRESS.has(state)) blockers.push({ code: 'staging_in_progress', studentId });
    if (reason === 'all_students_non_car' && state !== 'absent' && state !== 'dismissed_other_method') {
      blockers.push({ code: 'student_not_non_car', studentId });
    }
    if (reason === 'false_detection' && state !== 'expected') {
      blockers.push({ code: 'student_not_expected', studentId });
    }
  }
  return sortCancelBlockers(blockers);
}

/**
 * P2-131c / P2-131a3: rcc_operator cancels a visit that is not a live pickup.
 * S1: visit_student / Visit.studentIds stay historical; close and unresolved
 * are driven by student_dismissal only (rows are not deleted).
 * S2: false_detection with any bound student not still expected is refused
 * in full with student_not_expected; no partial unbind.
 */
export async function cancelVisit(
  db: DbClient,
  actor: ActorContext,
  visitId: string,
  raw: unknown,
  idempotencyKey: string,
) {
  // P2-131c3 NF-30: canonical lower-case id for the idempotency target, audit entityId, outbox aggregateId
  // and payload (DB row ids are lower-case uuids; pg compares uuid case-insensitively).
  visitId = canonicalUuidPathId(visitId);
  const route = 'POST /v1/visits/:visitId/cancel';
  const idem = {
    actorId: actor.actorId,
    route,
    target: visitId,
    key: idempotencyKey,
    requestBody: raw,
  };
  const early = await beginIdempotent(db, idem);
  if (early) return early.body;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError(422, 'VALIDATION', 'cancel body must be a JSON object');
  }
  const body = raw as Record<string, unknown>;
  for (const key of Object.keys(body)) {
    if (key !== 'expectedVersion' && key !== 'reasonCode') {
      throw new ApiError(422, 'VALIDATION', `Unexpected field ${key}`);
    }
  }
  if (typeof body.expectedVersion !== 'number' || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) {
    throw new ApiError(422, 'VALIDATION', 'expectedVersion must be a positive integer');
  }
  if (body.reasonCode !== 'all_students_non_car' && body.reasonCode !== 'false_detection') {
    throw new ApiError(422, 'VALIDATION', 'reasonCode must be all_students_non_car or false_detection');
  }
  const expectedVersion = body.expectedVersion;
  const reasonCode: VisitCancelReason = body.reasonCode;

  const preflight = async () => {
    const row = await getVisitScoped(db, actor, visitId);
    const session = await getSessionScoped(db, actor, String(row.session_id));
    assertSessionAcceptsLiveWrites(session);
    if (Number(row.version) !== expectedVersion) {
      throw new ApiError(
        409,
        'VERSION_CONFLICT',
        `expected version ${expectedVersion} but aggregate is at ${row.version}`,
      );
    }
    const result = transitionVehicleVisit(row.state as VehicleVisitState, 'cancel', {
      tenantId: actor.tenantId,
      schoolId: actor.schoolId,
      sessionId: String(row.session_id),
      actorId: actor.actorId,
      expectedVersion,
      currentVersion: Number(row.version),
      idempotencyKey,
      mode: session.mode as OperatingMode,
    });
    if (!result.ok) {
      throw new ApiError(409, result.code, result.message);
    }
    const blockers = await evaluateVisitCancelBlockers(db, actor, row, reasonCode, new Date());
    if (blockers.length > 0) throwVisitCancelBlocked(blockers);
    return { row, session, result };
  };

  await preflight();
  const done = await createIdempotentInTx(
    db,
    { ...idem, status: 200 },
    async () => {
      const { row, session, result } = await preflight();
      const studentIds = await boundStudentIdsForVisit(db, actor, visitId);
      for (const studentId of studentIds) {
        await lockStudentRelease(db, actor.schoolId, studentId);
      }
      const fresh = await getVisitScoped(db, actor, visitId);
      const sessionFresh = await getSessionScoped(db, actor, String(fresh.session_id));
      assertSessionAcceptsLiveWrites(sessionFresh);
      if (Number(fresh.version) !== expectedVersion) {
        throw new ApiError(
          409,
          'STALE_VERSION',
          `expected version ${expectedVersion} but aggregate is at ${fresh.version}`,
        );
      }
      const retried = transitionVehicleVisit(fresh.state as VehicleVisitState, 'cancel', {
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        sessionId: String(fresh.session_id),
        actorId: actor.actorId,
        expectedVersion,
        currentVersion: Number(fresh.version),
        idempotencyKey,
        mode: sessionFresh.mode as OperatingMode,
      });
      if (!retried.ok) throw new ApiError(409, retried.code, retried.message);
      const blockers = await evaluateVisitCancelBlockers(db, actor, fresh, reasonCode, new Date());
      if (blockers.length > 0) throwVisitCancelBlocked(blockers);

      const expectedDismissals =
        reasonCode === 'false_detection'
          ? await db.all<{ id: string; version: number }>(
              `SELECT id, version FROM student_dismissal
               WHERE visit_id = ? AND school_id = ? AND tenant_id = ? AND state = 'expected'`,
              [visitId, actor.schoolId, actor.tenantId],
            )
          : [];

      const run = await db.run(
        `UPDATE vehicle_visit SET state = ?, version = ?
         WHERE id = ? AND school_id = ? AND version = ? AND state = ?`,
        [retried.to, retried.version, visitId, actor.schoolId, expectedVersion, String(fresh.state)],
      );
      if (run.changes !== 1) {
        const now = await getVisitScoped(db, actor, visitId);
        if (!VISIT_CANCEL_SOURCES.has(String(now.state))) {
          throw new ApiError(409, 'INVALID_TRANSITION', `Visit moved to '${now.state}' before cancel`);
        }
        throw new ApiError(409, 'STALE_VERSION', 'Visit changed before cancel');
      }

      let unboundDismissalCount = 0;
      if (reasonCode === 'false_detection') {
        for (const d of expectedDismissals) {
          const unbound = await db.run(
            `UPDATE student_dismissal SET visit_id = NULL, version = ?
             WHERE id = ? AND school_id = ? AND version = ? AND state = 'expected' AND visit_id = ?`,
            [Number(d.version) + 1, d.id, actor.schoolId, d.version, visitId],
          );
          if (unbound.changes !== 1) {
            throw new ApiError(409, 'STALE_VERSION', 'Dismissal changed before false_detection unbind');
          }
          unboundDismissalCount += 1;
        }
      }
      // S1: leave visit_student rows in place as historical Visit.studentIds.

      const batch = await visitMemberBatch(db, actor, visitId);
      const occurredAt = new Date().toISOString();
      const auditId = uuidv4();
      const studentCount = studentIds.length;
      await insertRawAuditEvent(db, {
        id: auditId,
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'visit.cancelled',
        entityType: 'vehicle_visit',
        entityId: visitId,
        reason: reasonCode,
        stateVersion: retried.version,
        sessionId: String(fresh.session_id),
        recordedAt: occurredAt,
        beforeState: { state: String(fresh.state), version: Number(fresh.version) },
        afterState: {
          state: retried.to,
          version: retried.version,
          batchId: batch?.id ?? null,
          reasonCode,
          studentCount,
          unboundDismissalCount,
          actorRole: 'rcc_operator',
        },
      });
      await insertRawOutboxEvent(db, {
        eventId: uuidv4(),
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        sessionId: String(fresh.session_id),
        aggregateId: visitId,
        aggregateVersion: retried.version,
        eventType: 'visit.cancelled',
        payload: {
          sessionId: String(fresh.session_id),
          schoolId: actor.schoolId,
          tenantId: actor.tenantId,
          actorId: actor.actorId,
          actorRole: 'rcc_operator',
          auditId,
          expectedVersion,
          version: retried.version,
          occurredAt,
          visitId,
          batchId: batch?.id ?? null,
          fromState: String(fresh.state),
          toState: 'cancelled',
          reasonCode,
          studentCount,
          unboundDismissalCount,
          ...VISIT_CANCEL_EFFECT_FLAGS,
        },
      });
      void session;
      void row;
      void result;
      return await toVisitDto(db, await getVisitScoped(db, actor, visitId));
    },
    (created) => created,
  );
  return done.body;
}
