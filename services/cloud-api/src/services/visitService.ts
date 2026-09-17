import { v4 as uuidv4 } from 'uuid';
import {
  transitionVehicleVisit,
  type OperatingMode,
  type TransitionContext,
  type VehicleVisitState,
} from '@rideguard/domain';
import type { SqliteDb } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { ApiError } from '../util/errors.js';
import { getSessionScoped } from './sessionService.js';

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

function toVisitDto(db: SqliteDb, row: VisitRow) {
  const students = db.all<{ student_id: string }>(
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
  };
}

function ctx(
  actor: ActorContext,
  sessionId: string,
  mode: OperatingMode,
  version: number,
  expectedVersion: number,
  idempotencyKey: string,
  extra: Partial<TransitionContext> = {},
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

/** Ingest observation; may create a detected visit when plate/credential matches. Idempotent on device sequence. */
export function ingestObservation(
  db: SqliteDb,
  actor: ActorContext,
  body: {
    sessionId: string;
    deviceId: string;
    deviceSequence: number;
    observedAt: string;
    laneId: string;
    observationType: string;
    credentialRef?: string | null;
    plateNormalized?: string | null;
  },
) {
  getSessionScoped(db, actor, body.sessionId);

  const existing = db.get<{ id: string }>(
    `SELECT id FROM observation WHERE school_id = ? AND device_id = ? AND device_sequence = ?`,
    [actor.schoolId, body.deviceId, body.deviceSequence],
  );
  if (existing) {
    return { receiptId: String(existing.id), duplicate: true, visitId: null as string | null };
  }

  const receiptId = uuidv4();
  let visitId: string | null = null;

  db.transaction(() => {
    db.run(
      `INSERT INTO observation
        (id, tenant_id, school_id, session_id, device_id, device_sequence, observed_at, lane_id,
         observation_type, credential_ref, plate_normalized)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        receiptId,
        actor.tenantId,
        actor.schoolId,
        body.sessionId,
        body.deviceId,
        body.deviceSequence,
        body.observedAt,
        body.laneId,
        body.observationType,
        body.credentialRef ?? null,
        body.plateNormalized ?? null,
      ],
    );

    let vehicleId: string | null = null;
    let familyId: string | null = null;
    if (body.plateNormalized) {
      const vehicle = db.get<{ id: string; family_id: string | null }>(
        `SELECT id, family_id FROM vehicle WHERE school_id = ? AND plate_normalized = ?`,
        [actor.schoolId, body.plateNormalized],
      );
      if (vehicle) {
        vehicleId = String(vehicle.id);
        familyId = vehicle.family_id ? String(vehicle.family_id) : null;
      }
    }

    visitId = uuidv4();
    const state: VehicleVisitState = vehicleId ? 'detected' : 'needs_resolution';
    db.run(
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
        state,
      ],
    );
  });

  return { receiptId, duplicate: false, visitId };
}

/** Create + optionally queue a visit with per-student associations (M1 helper). */
export function createAndQueueVisit(
  db: SqliteDb,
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
  const session = getSessionScoped(db, actor, body.sessionId);
  if (session.status !== 'active') {
    throw new ApiError(409, 'SESSION_NOT_ACTIVE', 'Session must be active to ingest visits');
  }

  for (const studentId of body.studentIds) {
    const student = db.get<{ id: string }>(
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
    const vehicle = db.get<{ id: string; family_id: string | null }>(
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

  db.transaction(() => {
    db.run(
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
      db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [visitId, studentId]);
      // INV-01: one dismissal per student per session
      const existingDismissal = db.get<{ id: string }>(
        `SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ?`,
        [body.sessionId, studentId],
      );
      if (existingDismissal) {
        throw new ApiError(
          409,
          'DISMISSAL_EXISTS',
          'Student already has a dismissal record for this session (INV-01)',
        );
      }
      db.run(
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
      db.run(`UPDATE vehicle_visit SET state = ?, version = ? WHERE id = ?`, [
        result.to,
        result.version,
        visitId,
      ]);
    }
  });

  const row = db.get<VisitRow>(`SELECT * FROM vehicle_visit WHERE id = ?`, [visitId])!;
  return toVisitDto(db, row);
}

export function resolveVisit(
  db: SqliteDb,
  actor: ActorContext,
  visitId: string,
  body: { expectedVersion: number; selectedVehicleId?: string | null; unknown?: boolean },
  idempotencyKey: string,
) {
  const row = getVisitScoped(db, actor, visitId);
  const session = getSessionScoped(db, actor, String(row.session_id));
  const mode = session.mode as OperatingMode;

  if (body.selectedVehicleId) {
    const vehicle = db.get<{ id: string; family_id: string | null }>(
      `SELECT id, family_id FROM vehicle WHERE id = ? AND school_id = ?`,
      [body.selectedVehicleId, actor.schoolId],
    );
    if (!vehicle) {
      throw new ApiError(403, 'CROSS_SCHOOL_DENIED', 'Vehicle not in school scope');
    }
    db.run(`UPDATE vehicle_visit SET vehicle_id = ?, family_id = ? WHERE id = ? AND school_id = ?`, [
      body.selectedVehicleId,
      vehicle.family_id,
      visitId,
      actor.schoolId,
    ]);
  }

  const result = transitionVehicleVisit(
    row.state as VehicleVisitState,
    'resolve',
    ctx(actor, String(row.session_id), mode, Number(row.version), body.expectedVersion, idempotencyKey),
  );
  if (!result.ok) {
    throw new ApiError(result.code === 'VERSION_CONFLICT' ? 409 : 409, result.code, result.message);
  }

  db.run(`UPDATE vehicle_visit SET state = ?, version = ? WHERE id = ? AND version = ?`, [
    result.to,
    result.version,
    visitId,
    body.expectedVersion,
  ]);

  const updated = db.get<VisitRow>(`SELECT * FROM vehicle_visit WHERE id = ?`, [visitId])!;
  return toVisitDto(db, updated);
}

export function getVisitScoped(db: SqliteDb, actor: ActorContext, visitId: string): VisitRow {
  const row = db.get<VisitRow>(
    `SELECT * FROM vehicle_visit WHERE id = ? AND school_id = ? AND tenant_id = ?`,
    [visitId, actor.schoolId, actor.tenantId],
  );
  if (!row) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit not found in school scope');
  }
  return row;
}

export function listVisits(db: SqliteDb, actor: ActorContext, sessionId: string) {
  getSessionScoped(db, actor, sessionId);
  const rows = db.all<VisitRow>(
    `SELECT * FROM vehicle_visit WHERE session_id = ? AND school_id = ? ORDER BY created_at`,
    [sessionId, actor.schoolId],
  );
  return rows.map((r) => toVisitDto(db, r));
}
