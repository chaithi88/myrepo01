import { v4 as uuidv4 } from 'uuid';
import {
  transitionBatch,
  transitionStudentDismissal,
  transitionVehicleVisit,
  type BatchState,
  type OperatingMode,
  type StudentDismissalState,
  type TransitionContext,
  type VehicleVisitState,
} from '@rideguard/domain';
import type { DbClient } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { ApiError } from '../util/errors.js';
import { getSessionScoped, assertSessionAcceptsLiveWrites } from './sessionService.js';
import { getVisitScoped } from './visitService.js';
import { insertRawAuditEvent, insertRawOutboxEvent } from '../util/rawAudit.js';
import { beginIdempotent, createIdempotentInTx } from './idempotency.js';
import { collectReconciliationDetails, throwReconciliationIncomplete } from './reconciliationDetails.js';

export interface BatchRow {
  id: string;
  tenant_id: string;
  school_id: string;
  session_id: string;
  lane_id: string;
  state: string;
  version: number;
}

async function toDto(
  db: DbClient, row: BatchRow) {
  const visits = await db.all<{ visit_id: string; ordinal: number }>(
    `SELECT visit_id, ordinal FROM batch_visit WHERE batch_id = ? ORDER BY ordinal`,
    [row.id],
  );
  return {
    batchId: row.id,
    sessionId: row.session_id,
    schoolId: row.school_id,
    laneId: row.lane_id,
    state: row.state,
    version: Number(row.version),
    visitIds: visits.map((v) => String(v.visit_id)),
  };
}

function buildCtx(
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

/**
 * P2-042d (obs e), P2-042f item 2: a visit with a recorded disassociation (a visit_disassociation
 * row for that visit in this school) is not batchable and cannot be staged or exit-authorized by the
 * batching path. The block is keyed on the disassociation record itself, not on empty
 * vehicle/family fields, so repopulating those fields does not lift it, and a visit that simply has
 * no vehicle yet (no disassociation record) is not misclassified. There is no route that ends a
 * disassociation, so every recorded disassociation is active. This only narrows eligibility; it
 * does not move the visit to another state or cancel it. P2-048b applies the same record-keyed
 * block to handoff and Enhanced reserve/commit (visitService.assertVisitNotDisassociated). P2-099
 * adds it to lockBatch (create already refused; lock was the one batching step without it).
 */
async function disassociatedVisitIds(db: DbClient, schoolId: string, visitIds: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const visitId of visitIds) {
    const row = await db.get<{ visit_id: string }>(
      `SELECT d.visit_id AS visit_id FROM visit_disassociation d
       WHERE d.visit_id = ? AND d.school_id = ?`,
      [visitId, schoolId],
    );
    if (row) out.push(String(row.visit_id));
  }
  return out;
}

async function assertBatchHasNoDisassociatedVisit(db: DbClient, actor: ActorContext, batchId: string): Promise<void> {
  const rows = await db.all<{ visit_id: string }>(`SELECT visit_id FROM batch_visit WHERE batch_id = ?`, [batchId]);
  const blocked = await disassociatedVisitIds(
    db,
    actor.schoolId,
    rows.map((r) => String(r.visit_id)),
  );
  if (blocked.length > 0) {
    throw new ApiError(
      409,
      'VISIT_DISASSOCIATED',
      `Visit ${blocked[0]} has a recorded disassociation; it cannot be batched or released`,
    );
  }
}

/**
 * P2-058 (D-1 pattern, pre-existing in lock/stage since P2-042f): a guarded
 * `UPDATE batch ... AND version = ? AND state = ?` that wrote 0 rows lost a race with another
 * committed write. Decided on the batch re-read inside the same transaction: state moved to one
 * that does not allow the command → 409 INVALID_TRANSITION, otherwise 409 STALE_VERSION. The
 * caller throws it inside the transaction, so every write in it rolls back (no staging, no
 * signal command, no audit) and the route records no idempotency success.
 */
async function batchRaceConflict(
  db: DbClient,
  actor: ActorContext,
  batchId: string,
  preCheckedState: string,
  command: Parameters<typeof transitionBatch>[1],
  expectedVersion: number,
  mode: OperatingMode,
  idempotencyKey: string,
): Promise<ApiError> {
  const now = await getBatchScoped(db, actor, batchId);
  if (String(now.state) !== preCheckedState) {
    const fromNow = transitionBatch(
      now.state as BatchState,
      command,
      buildCtx(
        actor,
        String(now.session_id),
        mode,
        Number(now.version),
        Number(now.version),
        idempotencyKey,
        command === 'discard' ? { allMemberVisitsCancelled: true } : {},
      ),
    );
    if (!fromNow.ok) {
      return new ApiError(
        409,
        'INVALID_TRANSITION',
        `Batch moved to '${now.state}' before this '${command}' was written`,
      );
    }
  }
  return new ApiError(
    409,
    'STALE_VERSION',
    `expectedVersion ${expectedVersion} does not match version ${Number(now.version)}`,
  );
}

const UUID_TEXT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getBatchScoped(
  db: DbClient, actor: ActorContext, batchId: string): Promise<BatchRow>  {
  // NF-19: existing 404 BATCH_NOT_FOUND, before the uuid column read (pg/PGlite 500).
  if (!UUID_TEXT_RE.test(batchId)) {
    throw new ApiError(404, 'BATCH_NOT_FOUND', 'Batch not found in school scope');
  }
  const row = await db.get<BatchRow>(
    `SELECT * FROM batch WHERE id = ? AND school_id = ? AND tenant_id = ?`,
    [batchId, actor.schoolId, actor.tenantId],
  );
  if (!row) {
    throw new ApiError(404, 'BATCH_NOT_FOUND', 'Batch not found in school scope');
  }
  return row;
}

export async function createBatch(
  db: DbClient,
  actor: ActorContext,
  body: { sessionId: string; laneId: string; visitIds: string[] },
) {
  const session = await getSessionScoped(db, actor, body.sessionId);
  if (!body.visitIds.length) {
    throw new ApiError(400, 'VISITS_REQUIRED', 'visitIds must be non-empty');
  }

  const batchId = uuidv4();
  await db.transaction(async () => {
    await db.run(
      `INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version)
       VALUES (?, ?, ?, ?, ?, 'forming', 1)`,
      [batchId, actor.tenantId, actor.schoolId, body.sessionId, body.laneId],
    );

    for (const [idx, visitId] of body.visitIds.entries()) {
      const visit = await getVisitScoped(db, actor, visitId);
      if (String(visit.session_id) !== body.sessionId) {
        throw new ApiError(409, 'SESSION_MISMATCH', 'Visit belongs to a different session');
      }
      if ((await disassociatedVisitIds(db, actor.schoolId, [visitId])).length > 0) {
        throw new ApiError(
          409,
          'VISIT_DISASSOCIATED',
          `Visit ${visitId} has a recorded disassociation; it is not batchable`,
        );
      }
      // P2-042f item 4: a visit already in a batch (batch_visit.visit_id is UNIQUE) is a 409,
      // not a constraint-violation 500.
      const existingBatch = await db.get<{ batch_id: string }>(
        `SELECT batch_id FROM batch_visit WHERE visit_id = ?`,
        [visitId],
      );
      if (existingBatch) {
        throw new ApiError(409, 'VISIT_ALREADY_BATCHED', `Visit ${visitId} is already assigned to a batch`);
      }
      if (visit.state !== 'queued' && visit.state !== 'assigned_to_batch') {
        throw new ApiError(
          409,
          'VISIT_NOT_QUEUED',
          `Visit ${visitId} must be queued before batch assignment`,
        );
      }
      await db.run(`INSERT INTO batch_visit (batch_id, visit_id, ordinal) VALUES (?, ?, ?)`, [
        batchId,
        visitId,
        idx + 1,
      ]);

      const mode = session.mode as OperatingMode;
      const result = transitionVehicleVisit(
        visit.state as VehicleVisitState,
        'assign_batch',
        buildCtx(
          actor,
          body.sessionId,
          mode,
          Number(visit.version),
          Number(visit.version),
          `batch-assign-${batchId}-${visitId}`,
        ),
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

  return await toDto(db, await getBatchScoped(db, actor, batchId));
}

export async function lockBatch(
  db: DbClient,
  actor: ActorContext,
  batchId: string,
  body: { expectedVersion: number; physicalOrderConfirmed: boolean },
  idempotencyKey: string,
) {
  if (!body.physicalOrderConfirmed) {
    throw new ApiError(400, 'ORDER_NOT_CONFIRMED', 'physicalOrderConfirmed must be true');
  }
  const row = await getBatchScoped(db, actor, batchId);
  // P2-099: same record-keyed disassociation block, code and order as stageBatch (scoped batch
  // lookup → disassociation → transition). Only narrows eligibility; roles unchanged.
  await assertBatchHasNoDisassociatedVisit(db, actor, batchId);
  const session = await getSessionScoped(db, actor, String(row.session_id));
  const mode = session.mode as OperatingMode;

  const result = transitionBatch(
    row.state as BatchState,
    'lock',
    buildCtx(
      actor,
      String(row.session_id),
      mode,
      Number(row.version),
      body.expectedVersion,
      idempotencyKey,
    ),
  );
  if (!result.ok) {
    throw new ApiError(409, result.code, result.message);
  }

  // P2-058: one transaction; the guarded UPDATE must write exactly one row, and the response is
  // the row it wrote (re-read inside the transaction).
  return await db.transaction(async () => {
    // P2-099: re-check inside the write transaction, as stageBatch does (P2-042f); a refusal here
    // rolls back with nothing written.
    await assertBatchHasNoDisassociatedVisit(db, actor, batchId);
    const { changes } = await db.run(
      `UPDATE batch SET state = ?, version = ? WHERE id = ? AND school_id = ? AND version = ? AND state = ?`,
      [result.to, result.version, batchId, actor.schoolId, body.expectedVersion, String(row.state)],
    );
    if (changes !== 1) {
      throw await batchRaceConflict(db, actor, batchId, String(row.state), 'lock', body.expectedVersion, mode, idempotencyKey);
    }
    return await toDto(db, await getBatchScoped(db, actor, batchId));
  });
}

/** Stage batch + request_staging for listed students (per-student). */
/** Any RFC 4122-shaped id (8-4-4-4-12 hex); seeded synthetic ids are not all v4. */
const STAGE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * P2-103 (PF-3; QA P2-091 J7.02; Architect P2-097 Part 8, Coordinator: defect fix).
 * StageBatchRequest.studentIds must be a non-empty array of unique uuid strings. Anything else is
 * 422 VALIDATION (field-level validation of a parsed body, per components/responses/MalformedJsonBody).
 * Before: missing/null → 500 TypeError in the for..of below; [] → 200 staging nobody; a string such as
 * "ab" iterated its characters → 403 CROSS_SCHOOL_DENIED. Called by the route after the caller checks
 * (401, 400 scope, 403 membership/role, 400 Idempotency-Key) and before the idempotency lookup and any
 * batch/session/dismissal lookup, so a refusal writes nothing (order: contract P2-097g, 11e0899).
 * Duplicates are compared case-insensitively (pg compares uuid values, so "A…" and "a…" are one student).
 */
export function assertStageStudentIds(body: unknown): string[] {
  const ids = (body as { studentIds?: unknown } | null | undefined)?.studentIds;
  if (!Array.isArray(ids)) {
    throw new ApiError(422, 'VALIDATION', 'studentIds is required (a non-empty array of student uuids)');
  }
  if (ids.length === 0) {
    throw new ApiError(422, 'VALIDATION', 'studentIds must name at least one student');
  }
  const seen = new Set<string>();
  for (const id of ids) {
    if (typeof id !== 'string' || !STAGE_UUID_RE.test(id)) {
      throw new ApiError(422, 'VALIDATION', 'studentIds must contain only student uuids');
    }
    const k = id.toLowerCase();
    if (seen.has(k)) throw new ApiError(422, 'VALIDATION', 'studentIds must not contain duplicates');
    seen.add(k);
  }
  return ids as string[];
}

export async function stageBatch(
  db: DbClient,
  actor: ActorContext,
  batchId: string,
  body: { expectedVersion: number; studentIds: string[] },
  idempotencyKey: string,
) {
  const row = await getBatchScoped(db, actor, batchId);
  await assertBatchHasNoDisassociatedVisit(db, actor, batchId);
  const session = await getSessionScoped(db, actor, String(row.session_id));
  const mode = session.mode as OperatingMode;

  const batchResult = transitionBatch(
    row.state as BatchState,
    'stage',
    buildCtx(
      actor,
      String(row.session_id),
      mode,
      Number(row.version),
      body.expectedVersion,
      idempotencyKey,
    ),
  );
  if (!batchResult.ok) {
    throw new ApiError(409, batchResult.code, batchResult.message);
  }

  const dismissals: Array<{
    dismissalId: string;
    studentId: string;
    state: string;
    version: number;
  }> = [];

  return await db.transaction(async () => {
    // P2-042f: re-check inside the write transaction (the pre-check above keeps error ordering).
    await assertBatchHasNoDisassociatedVisit(db, actor, batchId);
    // P2-058: the guarded UPDATE must write exactly one row; 0 rows → 409 and full rollback.
    const { changes } = await db.run(
      `UPDATE batch SET state = ?, version = ? WHERE id = ? AND school_id = ? AND version = ? AND state = ?`,
      [batchResult.to, batchResult.version, batchId, actor.schoolId, body.expectedVersion, String(row.state)],
    );
    if (changes !== 1) {
      throw await batchRaceConflict(db, actor, batchId, String(row.state), 'stage', body.expectedVersion, mode, idempotencyKey);
    }

    for (const studentId of body.studentIds) {
      const dismissal = await db.get<{
        id: string;
        state: string;
        version: number;
      }>(
        `SELECT id, state, version FROM student_dismissal
         WHERE session_id = ? AND student_id = ? AND school_id = ?`,
        [row.session_id, studentId, actor.schoolId],
      );
      if (!dismissal) {
        throw new ApiError(
          403,
          'CROSS_SCHOOL_DENIED',
          `Student ${studentId} has no dismissal in this school/session`,
        );
      }
      const dResult = transitionStudentDismissal(
        dismissal.state as StudentDismissalState,
        'request_staging',
        buildCtx(
          actor,
          String(row.session_id),
          mode,
          Number(dismissal.version),
          Number(dismissal.version),
          `${idempotencyKey}:stage:${studentId}`,
        ),
      );
      if (!dResult.ok) {
        throw new ApiError(409, dResult.code, dResult.message);
      }
      // P2-058: same compare-and-swap for each student's request_staging (pg runs other
      // requests concurrently on other connections).
      const dWrite = await db.run(
        `UPDATE student_dismissal SET state = ?, version = ? WHERE id = ? AND version = ? AND state = ?`,
        [dResult.to, dResult.version, dismissal.id, Number(dismissal.version), String(dismissal.state)],
      );
      if (dWrite.changes !== 1) {
        throw new ApiError(
          409,
          'STALE_VERSION',
          `Student ${studentId} dismissal changed while staging was being written`,
        );
      }
      dismissals.push({
        dismissalId: String(dismissal.id),
        studentId,
        state: dResult.to,
        version: dResult.version,
      });
    }
    return { batch: await toDto(db, await getBatchScoped(db, actor, batchId)), dismissals };
  });
}

async function resolveVisitsWhenStudentsDone(
  db: DbClient,
  actor: ActorContext,
  batchId: string,
  sessionId: string,
  mode: OperatingMode,
  idempotencyKey: string,
): Promise<boolean> {
  const visits = await db.all<{ visit_id: string; state: string; version: number }>(
    `SELECT bv.visit_id AS visit_id, vv.state AS state, vv.version AS version
     FROM batch_visit bv
     JOIN vehicle_visit vv ON vv.id = bv.visit_id
     WHERE bv.batch_id = ?`,
    [batchId],
  );

  for (const v of visits) {
    if (['pickup_resolved', 'exited', 'cancelled'].includes(String(v.state))) continue;

    const pending = await db.get<{ c: number }>(
      `SELECT COUNT(*) AS c FROM student_dismissal
       WHERE visit_id = ? AND state NOT IN ('handed_over', 'absent', 'dismissed_other_method')`,
      [v.visit_id],
    );
    if (!pending || Number(pending.c) > 0) continue;

    let state = String(v.state) as VehicleVisitState;
    let version = Number(v.version);

    const tryCmd = async (cmd: string) => {
      const r = transitionVehicleVisit(
        state,
        cmd,
        buildCtx(actor, sessionId, mode, version, version, `${idempotencyKey}:visit:${v.visit_id}:${cmd}`),
      );
      if (!r.ok) return false;
      state = r.to;
      version = r.version;
      await db.run(`UPDATE vehicle_visit SET state = ?, version = ? WHERE id = ?`, [
        state,
        version,
        v.visit_id,
      ]);
      return true;
    };

    if (state === 'assigned_to_batch') await tryCmd('begin_loading');
    if (state === 'loading') await tryCmd('resolve_pickup');
  }

  const after = await db.all<{ state: string }>(
    `SELECT vv.state AS state FROM batch_visit bv
     JOIN vehicle_visit vv ON vv.id = bv.visit_id
     WHERE bv.batch_id = ?`,
    [batchId],
  );
  return after.every((row) =>
    ['pickup_resolved', 'exited', 'cancelled'].includes(String(row.state)),
  );
}

export async function authorizeBatchExit(
  db: DbClient,
  actor: ActorContext,
  batchId: string,
  body: { expectedVersion: number; staffMovementConfirmation: boolean },
  idempotencyKey: string,
) {
  if (!body.staffMovementConfirmation) {
    throw new ApiError(400, 'MOVEMENT_NOT_CONFIRMED', 'staffMovementConfirmation must be true');
  }

  const row = await getBatchScoped(db, actor, batchId);
  await assertBatchHasNoDisassociatedVisit(db, actor, batchId);
  if (Number(row.version) !== body.expectedVersion) {
    throw new ApiError(
      409,
      'VERSION_CONFLICT',
      `expected version ${body.expectedVersion} but aggregate is at ${row.version}`,
    );
  }

  const session = await getSessionScoped(db, actor, String(row.session_id));
  const mode = session.mode as OperatingMode;
  const sessionId = String(row.session_id);

  let commandId = '';
  let finalVersion = Number(row.version);
  let finalState: BatchState = row.state as BatchState;

  await db.transaction(async () => {
    // P2-042f: re-check inside the write transaction (the pre-check above keeps error ordering).
    await assertBatchHasNoDisassociatedVisit(db, actor, batchId);
    const dispositionsResolved = await resolveVisitsWhenStudentsDone(
      db,
      actor,
      batchId,
      sessionId,
      mode,
      idempotencyKey,
    );

    let state = row.state as BatchState;
    let version = Number(row.version);

    const advance = async (cmd: 'begin_loading' | 'mark_release_ready' | 'authorize_exit') => {
      const r = transitionBatch(
        state,
        cmd,
        buildCtx(actor, sessionId, mode, version, version, `${idempotencyKey}:${cmd}`, {
          allVisitDispositionsResolved: dispositionsResolved,
        }),
      );
      if (!r.ok) {
        throw new ApiError(409, r.code, r.message);
      }
      state = r.to;
      version = r.version;
    };

    if (state === 'staging') {
      await advance('begin_loading');
      await advance('mark_release_ready');
    } else if (state === 'loading') {
      await advance('mark_release_ready');
    } else if (state === 'locked' || state === 'forming') {
      throw new ApiError(409, 'NOT_STAGED', 'Batch must reach staging before exit authorization');
    }

    await advance('authorize_exit');

    // P2-058: the guarded UPDATE must write exactly one row before any signal command is written;
    // 0 rows → 409 and the transaction (visit transitions included) rolls back.
    const { changes } = await db.run(
      `UPDATE batch SET state = ?, version = ? WHERE id = ? AND school_id = ? AND version = ? AND state = ?`,
      [state, version, batchId, actor.schoolId, body.expectedVersion, String(row.state)],
    );
    if (changes !== 1) {
      throw await batchRaceConflict(
        db,
        actor,
        batchId,
        String(row.state),
        'authorize_exit',
        body.expectedVersion,
        mode,
        idempotencyKey,
      );
    }

    const epochRow = await db.get<{ epoch: number }>(
      `SELECT epoch FROM edge_controller_epoch WHERE school_id = ?`,
      [actor.schoolId],
    );
    const epoch = epochRow?.epoch ?? 1;

    commandId = uuidv4();
    const expiresAt = new Date(Date.now() + 30_000).toISOString();
    await db.run(
      `INSERT INTO signal_command
        (id, tenant_id, school_id, session_id, batch_id, controller_epoch, desired_movement,
         expected_state, interlock_evidence_ref, expires_at, issuer, idempotency_key, state)
       VALUES (?, ?, ?, ?, ?, ?, 'authorize_exit', 'exit_authorized', ?, ?, ?, ?, 'proposed')`,
      [
        commandId,
        actor.tenantId,
        actor.schoolId,
        sessionId,
        batchId,
        epoch,
        'staff-confirm',
        expiresAt,
        actor.actorId,
        idempotencyKey,
      ],
    );

    finalState = state;
    finalVersion = version;
  });

  return {
    batch: {
      ...await toDto(db, await getBatchScoped(db, actor, batchId)),
      state: finalState,
      version: finalVersion,
    },
    signalCommand: {
      commandId,
      state: 'proposed',
      note: 'Signal command proposed only; SIGNAL_ACTUATION_ENABLED must stay false until commissioning',
    },
  };
}

export async function listBatches(
  db: DbClient, actor: ActorContext, sessionId: string) {
  await getSessionScoped(db, actor, sessionId);
  const rows = await db.all<BatchRow>(
    `SELECT * FROM batch WHERE session_id = ? AND school_id = ? AND tenant_id = ?
     ORDER BY id`,
    [sessionId, actor.schoolId, actor.tenantId],
  );
  return Promise.all(rows.map((r) => toDto(db, r)));
}

export async function holdBatch(
  db: DbClient,
  actor: ActorContext,
  batchId: string,
  body: { expectedVersion: number; reason?: string },
  idempotencyKey: string,
) {
  const row = await getBatchScoped(db, actor, batchId);
  const session = await getSessionScoped(db, actor, String(row.session_id));
  const mode = session.mode as OperatingMode;

  const result = transitionBatch(
    row.state as BatchState,
    'hold',
    buildCtx(
      actor,
      String(row.session_id),
      mode,
      Number(row.version),
      body.expectedVersion,
      idempotencyKey,
    ),
  );
  if (!result.ok) {
    throw new ApiError(409, result.code, result.message);
  }

  await db.transaction(async () => {
    // P2-058: guarded UPDATE must write exactly one row; 0 rows → 409, no audit.
    const { changes } = await db.run(
      `UPDATE batch SET state = ?, version = ? WHERE id = ? AND school_id = ? AND version = ? AND state = ?`,
      [result.to, result.version, batchId, actor.schoolId, body.expectedVersion, String(row.state)],
    );
    if (changes !== 1) {
      throw await batchRaceConflict(db, actor, batchId, String(row.state), 'hold', body.expectedVersion, mode, idempotencyKey);
    }
    await insertRawAuditEvent(db, {
      tenantId: actor.tenantId,
      schoolId: actor.schoolId,
      actorId: actor.actorId,
      action: 'hold_batch',
      entityType: 'batch',
      entityId: batchId,
      reason: body.reason ?? null,
      stateVersion: result.version,
    });
  });

  return {
    ...await toDto(db, await getBatchScoped(db, actor, batchId)),
    reason: body.reason ?? null,
  };
}

/** P2-131c3 NF-30: lower-case a uuid-shaped path id; anything else is returned unchanged (existing 404s). */
function canonicalUuidPathId(id: string): string {
  return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id.toLowerCase() : id;
}

const BATCH_EFFECT_FLAGS = {
  releasesStudent: false,
  clearsHolds: false,
  resolvesCases: false,
  grantsGuardianAuthority: false,
  writesSignalState: false,
} as const;

function requireJsonObject(raw: unknown, label: string): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError(422, 'VALIDATION', `${label} body must be a JSON object`);
  }
  return raw as Record<string, unknown>;
}

function requirePositiveInt(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new ApiError(422, 'VALIDATION', `${field} must be a positive integer`);
  }
  return value;
}

function batchTransitionCtx(
  actor: ActorContext,
  session: { id: string; mode: string },
  row: BatchRow,
  expectedVersion: number,
  idempotencyKey: string,
  extras: Partial<TransitionContext> = {},
): TransitionContext {
  return {
    tenantId: actor.tenantId,
    schoolId: actor.schoolId,
    sessionId: String(session.id),
    actorId: actor.actorId,
    expectedVersion,
    currentVersion: Number(row.version),
    idempotencyKey,
    mode: session.mode as OperatingMode,
    ...extras,
  };
}

/**
 * P2-131c: rcc_operator starts clearing (exit_authorized → clearing).
 * Refuses while any bound student is non-final. Writes no signal and changes no student state.
 */
export async function beginBatchClearing(
  db: DbClient,
  actor: ActorContext,
  batchId: string,
  raw: unknown,
  idempotencyKey: string,
) {
  // P2-131c3 NF-30: canonical lower-case id for the idempotency target, audit entityId, outbox aggregateId
  // and payload (DB row ids are lower-case uuids; pg compares uuid case-insensitively).
  batchId = canonicalUuidPathId(batchId);
  const route = 'POST /v1/batches/:batchId/begin-clearing';
  const idem = {
    actorId: actor.actorId,
    route,
    target: batchId,
    key: idempotencyKey,
    requestBody: raw,
  };
  const early = await beginIdempotent(db, idem);
  if (early) return early.body;
  const body = requireJsonObject(raw, 'begin-clearing');
  for (const key of Object.keys(body)) {
    if (key !== 'expectedVersion') {
      throw new ApiError(422, 'VALIDATION', `Unexpected field ${key}`);
    }
  }
  const expectedVersion = requirePositiveInt(body.expectedVersion, 'expectedVersion');

  const preflight = async () => {
    const row = await getBatchScoped(db, actor, batchId);
    const session = await getSessionScoped(db, actor, String(row.session_id));
    assertSessionAcceptsLiveWrites(session);
    if (Number(row.version) !== expectedVersion) {
      throw new ApiError(
        409,
        'VERSION_CONFLICT',
        `expected version ${expectedVersion} but aggregate is at ${row.version}`,
      );
    }
    await assertBatchHasNoDisassociatedVisit(db, actor, batchId);
    const unresolved = await batchHasUnresolvedStudent(db, actor, batchId);
    const result = transitionBatch(
      row.state as BatchState,
      'begin_clearing',
      batchTransitionCtx(actor, session, row, expectedVersion, idempotencyKey, {
        allVisitDispositionsResolved: !unresolved,
      }),
    );
    if (!result.ok) throw new ApiError(409, result.code, result.message);
    if (unresolved) {
      throw new ApiError(
        409,
        'BATCH_UNRESOLVED',
        'All visit dispositions must be resolved before exit authorization (INV-07)',
      );
    }
    return { row, session, result };
  };

  await preflight();
  const done = await createIdempotentInTx(
    db,
    { ...idem, status: 200 },
    async () => {
      const { row, session, result } = await preflight();
      const run = await db.run(
        `UPDATE batch SET state = ?, version = ?
         WHERE id = ? AND school_id = ? AND version = ? AND state = ?`,
        [result.to, result.version, batchId, actor.schoolId, expectedVersion, String(row.state)],
      );
      if (run.changes !== 1) {
        throw await batchRaceConflict(db, actor, batchId, String(row.state), 'begin_clearing', expectedVersion, session.mode as OperatingMode, idempotencyKey);
      }
      const occurredAt = new Date().toISOString();
      const auditId = uuidv4();
      await insertRawAuditEvent(db, {
        id: auditId,
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'batch.clearing_started',
        entityType: 'batch',
        entityId: batchId,
        reason: 'batch_clearing_started',
        stateVersion: result.version,
        sessionId: String(row.session_id),
        recordedAt: occurredAt,
        beforeState: { state: String(row.state), version: Number(row.version) },
        afterState: { state: result.to, version: result.version, actorRole: 'rcc_operator' },
      });
      await insertRawOutboxEvent(db, {
        eventId: uuidv4(),
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        sessionId: String(row.session_id),
        aggregateId: batchId,
        aggregateVersion: result.version,
        eventType: 'batch.clearing_started',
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
          batchId,
          fromState: 'exit_authorized',
          toState: 'clearing',
          reasonCode: 'batch_clearing_started',
          ...BATCH_EFFECT_FLAGS,
        },
      });
      const written = await getBatchScoped(db, actor, batchId);
      return await toDto(db, written);
    },
    (created) => created,
  );
  return done.body;
}

async function batchHasUnresolvedStudent(
  db: DbClient,
  actor: ActorContext,
  batchId: string,
): Promise<boolean> {
  const rows = await db.all<{ state: string }>(
    `SELECT sd.state FROM student_dismissal sd
     JOIN batch_visit bv ON bv.visit_id = sd.visit_id
     WHERE bv.batch_id = ? AND sd.school_id = ? AND sd.tenant_id = ?`,
    [batchId, actor.schoolId, actor.tenantId],
  );
  return rows.some((r) => {
    const s = String(r.state);
    return s !== 'handed_over' && s !== 'absent' && s !== 'dismissed_other_method';
  });
}

async function batchHasOpenVisit(
  db: DbClient,
  actor: ActorContext,
  batchId: string,
): Promise<boolean> {
  const rows = await db.all<{ state: string }>(
    `SELECT v.state FROM vehicle_visit v
     JOIN batch_visit bv ON bv.visit_id = v.id
     WHERE bv.batch_id = ? AND v.school_id = ? AND v.tenant_id = ?`,
    [batchId, actor.schoolId, actor.tenantId],
  );
  return rows.some((r) => {
    const s = String(r.state);
    return s !== 'exited' && s !== 'cancelled';
  });
}

/**
 * P2-131c: rcc_operator closes a clearing batch.
 * Requires every member visit exited or cancelled plus physicalExitConfirmed.
 * Never exits visits and writes no signal.
 */
export async function closeBatch(
  db: DbClient,
  actor: ActorContext,
  batchId: string,
  raw: unknown,
  idempotencyKey: string,
) {
  // P2-131c3 NF-30: canonical lower-case id for the idempotency target, audit entityId, outbox aggregateId
  // and payload (DB row ids are lower-case uuids; pg compares uuid case-insensitively).
  batchId = canonicalUuidPathId(batchId);
  const route = 'POST /v1/batches/:batchId/close';
  const idem = {
    actorId: actor.actorId,
    route,
    target: batchId,
    key: idempotencyKey,
    requestBody: raw,
  };
  const early = await beginIdempotent(db, idem);
  if (early) return early.body;
  const body = requireJsonObject(raw, 'batch-close');
  for (const key of Object.keys(body)) {
    if (key !== 'expectedVersion' && key !== 'physicalExitConfirmed') {
      throw new ApiError(422, 'VALIDATION', `Unexpected field ${key}`);
    }
  }
  const expectedVersion = requirePositiveInt(body.expectedVersion, 'expectedVersion');
  if (typeof body.physicalExitConfirmed !== 'boolean') {
    throw new ApiError(422, 'VALIDATION', 'physicalExitConfirmed must be a boolean');
  }
  if (body.physicalExitConfirmed !== true) {
    throw new ApiError(400, 'EXIT_NOT_CONFIRMED', 'physicalExitConfirmed must be true');
  }

  const preflight = async () => {
    const row = await getBatchScoped(db, actor, batchId);
    const session = await getSessionScoped(db, actor, String(row.session_id));
    assertSessionAcceptsLiveWrites(session);
    if (Number(row.version) !== expectedVersion) {
      throw new ApiError(
        409,
        'VERSION_CONFLICT',
        `expected version ${expectedVersion} but aggregate is at ${row.version}`,
      );
    }
    await assertBatchHasNoDisassociatedVisit(db, actor, batchId);
    const unresolved = await batchHasUnresolvedStudent(db, actor, batchId);
    if (unresolved) {
      throw new ApiError(
        409,
        'BATCH_UNRESOLVED',
        'All visit dispositions must be resolved before exit authorization (INV-07)',
      );
    }
    const recon = await collectReconciliationDetails(db, actor, {
      sessionId: String(row.session_id),
      batchId,
    });
    if (recon) {
      throwReconciliationIncomplete(
        'Every visit in the batch must be exited or cancelled before close',
        recon,
      );
    }
    const result = transitionBatch(
      row.state as BatchState,
      'close',
      batchTransitionCtx(actor, session, row, expectedVersion, idempotencyKey, {
        physicalExitConfirmed: true,
        allVisitDispositionsResolved: true,
      }),
    );
    if (!result.ok) throw new ApiError(409, result.code, result.message);
    return { row, session, result };
  };

  await preflight();
  const done = await createIdempotentInTx(
    db,
    { ...idem, status: 200 },
    async () => {
      const { row, session, result } = await preflight();
      const run = await db.run(
        `UPDATE batch SET state = ?, version = ?
         WHERE id = ? AND school_id = ? AND version = ? AND state = ?`,
        [result.to, result.version, batchId, actor.schoolId, expectedVersion, String(row.state)],
      );
      if (run.changes !== 1) {
        throw await batchRaceConflict(db, actor, batchId, String(row.state), 'close', expectedVersion, session.mode as OperatingMode, idempotencyKey);
      }
      // P2-131c3 NF-31: payload carries the sorted member visitIds (schema has no visitCount); the audit
      // after_state keeps visitCount (R-RAW-2 key pin). Ids are canonical lower-case.
      const memberRows = await db.all<{ visit_id: string }>(
        `SELECT visit_id FROM batch_visit WHERE batch_id = ?`,
        [batchId],
      );
      const visitIds = memberRows.map((m) => String(m.visit_id).toLowerCase()).sort();
      const visitCount = visitIds.length;
      const occurredAt = new Date().toISOString();
      const auditId = uuidv4();
      await insertRawAuditEvent(db, {
        id: auditId,
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'batch.closed',
        entityType: 'batch',
        entityId: batchId,
        reason: 'batch_closed_exit_confirmed',
        stateVersion: result.version,
        sessionId: String(row.session_id),
        recordedAt: occurredAt,
        beforeState: { state: String(row.state), version: Number(row.version) },
        afterState: {
          state: result.to,
          version: result.version,
          visitCount,
          physicalExitConfirmed: true,
          actorRole: 'rcc_operator',
        },
      });
      await insertRawOutboxEvent(db, {
        eventId: uuidv4(),
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        sessionId: String(row.session_id),
        aggregateId: batchId,
        aggregateVersion: result.version,
        eventType: 'batch.closed',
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
          batchId,
          visitIds,
          fromState: 'clearing',
          toState: 'closed',
          physicalExitConfirmed: true,
          reasonCode: 'batch_closed_exit_confirmed',
          ...BATCH_EFFECT_FLAGS,
        },
      });
      return await toDto(db, await getBatchScoped(db, actor, batchId));
    },
    (created) => created,
  );
  return done.body;
}


async function memberVisitsCancelled(
  db: DbClient,
  actor: ActorContext,
  batchId: string,
): Promise<boolean> {
  const rows = await db.all<{ state: string }>(
    `SELECT v.state FROM vehicle_visit v
     JOIN batch_visit bv ON bv.visit_id = v.id
     WHERE bv.batch_id = ? AND v.school_id = ? AND v.tenant_id = ?`,
    [batchId, actor.schoolId, actor.tenantId],
  );
  return rows.every((r) => String(r.state) === 'cancelled');
}

async function lockBatchAndMembersForUpdate(
  db: DbClient,
  actor: ActorContext,
  batchId: string,
): Promise<void> {
  if (db.driver === 'sqljs') return;
  await db.get(
    `SELECT id FROM batch WHERE id = ? AND school_id = ? AND tenant_id = ? FOR UPDATE`,
    [batchId, actor.schoolId, actor.tenantId],
  );
  await db.all(
    `SELECT v.id FROM vehicle_visit v
     JOIN batch_visit bv ON bv.visit_id = v.id
     WHERE bv.batch_id = ? AND v.school_id = ? AND v.tenant_id = ?
     ORDER BY v.id FOR UPDATE`,
    [batchId, actor.schoolId, actor.tenantId],
  );
}

/**
 * P2-131c / P2-131a3: rcc_operator discards a batch whose member visits are all cancelled.
 * S3 / Q-A11: re-read membership inside the write transaction after locking the batch
 * and member visits, then CAS. VISIT_DISASSOCIATED is not part of this route.
 */
export async function discardBatch(
  db: DbClient,
  actor: ActorContext,
  batchId: string,
  raw: unknown,
  idempotencyKey: string,
) {
  // P2-131c3 NF-30: canonical lower-case id for the idempotency target, audit entityId, outbox aggregateId
  // and payload (DB row ids are lower-case uuids; pg compares uuid case-insensitively).
  batchId = canonicalUuidPathId(batchId);
  const route = 'POST /v1/batches/:batchId/discard';
  const idem = {
    actorId: actor.actorId,
    route,
    target: batchId,
    key: idempotencyKey,
    requestBody: raw,
  };
  const early = await beginIdempotent(db, idem);
  if (early) return early.body;
  const body = requireJsonObject(raw, 'batch-discard');
  for (const key of Object.keys(body)) {
    if (key !== 'expectedVersion') {
      throw new ApiError(422, 'VALIDATION', `Unexpected field ${key}`);
    }
  }
  const expectedVersion = requirePositiveInt(body.expectedVersion, 'expectedVersion');

  const preflight = async (inTx: boolean) => {
    if (inTx) await lockBatchAndMembersForUpdate(db, actor, batchId);
    const row = await getBatchScoped(db, actor, batchId);
    const session = await getSessionScoped(db, actor, String(row.session_id));
    assertSessionAcceptsLiveWrites(session);
    if (Number(row.version) !== expectedVersion) {
      throw new ApiError(
        409,
        inTx ? 'STALE_VERSION' : 'VERSION_CONFLICT',
        `expected version ${expectedVersion} but aggregate is at ${row.version}`,
      );
    }
    // P2-131a5: held is not a discard source. Refuse with the other
    // INVALID_TRANSITION source-state misses, before RECONCILIATION_INCOMPLETE.
    if (String(row.state) === 'held') {
      throw new ApiError(409, 'INVALID_TRANSITION', "Batch cannot 'discard' from 'held'");
    }
    const allMemberVisitsCancelled = await memberVisitsCancelled(db, actor, batchId);
    const result = transitionBatch(
      row.state as BatchState,
      'discard',
      batchTransitionCtx(actor, session, row, expectedVersion, idempotencyKey, {
        allMemberVisitsCancelled,
      }),
    );
    if (!result.ok) {
      if (result.code === 'RECONCILIATION_INCOMPLETE') {
        const recon = await collectReconciliationDetails(db, actor, {
          sessionId: String(row.session_id),
          batchId,
        });
        if (recon) {
          throwReconciliationIncomplete(result.message, recon);
        }
        throw new ApiError(409, result.code, result.message);
      }
      throw new ApiError(409, result.code, result.message);
    }
    return { row, session, result, allMemberVisitsCancelled };
  };

  await preflight(false);
  const done = await createIdempotentInTx(
    db,
    { ...idem, status: 200 },
    async () => {
      const { row, session, result } = await preflight(true);
      const run = await db.run(
        `UPDATE batch SET state = ?, version = ?
         WHERE id = ? AND school_id = ? AND version = ? AND state = ?`,
        [result.to, result.version, batchId, actor.schoolId, expectedVersion, String(row.state)],
      );
      if (run.changes !== 1) {
        throw await batchRaceConflict(
          db,
          actor,
          batchId,
          String(row.state),
          'discard',
          expectedVersion,
          session.mode as OperatingMode,
          idempotencyKey,
        );
      }
      const visitRows = await db.all<{ visit_id: string }>(
        `SELECT visit_id FROM batch_visit WHERE batch_id = ? ORDER BY ordinal`,
        [batchId],
      );
      const visitIds = visitRows.map((v) => String(v.visit_id));
      const visitCount = visitIds.length;
      const occurredAt = new Date().toISOString();
      const auditId = uuidv4();
      await insertRawAuditEvent(db, {
        id: auditId,
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'batch.discarded',
        entityType: 'batch',
        entityId: batchId,
        reason: 'all_member_visits_cancelled',
        stateVersion: result.version,
        sessionId: String(row.session_id),
        recordedAt: occurredAt,
        beforeState: { state: String(row.state), version: Number(row.version) },
        afterState: {
          state: result.to,
          version: result.version,
          visitCount,
          actorRole: 'rcc_operator',
        },
      });
      await insertRawOutboxEvent(db, {
        eventId: uuidv4(),
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        sessionId: String(row.session_id),
        aggregateId: batchId,
        aggregateVersion: result.version,
        eventType: 'batch.discarded',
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
          batchId,
          visitIds,
          fromState: String(row.state),
          toState: 'closed',
          reasonCode: 'all_member_visits_cancelled',
          ...BATCH_EFFECT_FLAGS,
        },
      });
      return await toDto(db, await getBatchScoped(db, actor, batchId));
    },
    (created) => created,
  );
  return done.body;
}
