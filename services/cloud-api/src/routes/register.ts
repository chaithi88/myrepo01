import {assertDelegationEligible} from '../services/rf5Eligibility.js';
import {assertDriverPersonBound} from '../services/pickupPersonBinding.js';
import { assertCachedReleaseUsable } from '../services/releaseAvailability.js';
import type { FastifyInstance } from 'fastify';
import { readMembershipSchoolTimezone } from '../services/meTimezone.js';
import type { DbClient } from '../db/client.js';
import {
  assertNoBayFields,
  assertNoCustodyText,
  requireIdempotencyKey,
  requireRole,
  resolveActor,
} from '../auth/actor.js';
import {
  CLASSROOM_STAGING_ROLES,
  DELEGATION_MUTATION_ROLES,
  DELEGATION_READ_ROLES,
  DISMISSAL_HOLD_RETAIN_ROLES,
  GUARDIAN_READ_ROLES,
  HANDOFF_ROLES,
  INVITATION_MUTATION_ROLES,
  IMPORT_MUTATION_ROLES,
  IMPORT_READ_ROLES,
  PICKUP_PLAN_CANCEL_ROLES,
  PICKUP_PLAN_STAFF_READ_ROLES,
  LIVE_SESSION_READ_ROLES,
  EXCEPTION_CREATE_ROLES,
  EXCEPTION_OWNER_ASSIGN_ROLES,
  EXCEPTION_READ_ROLES,
  EXCEPTION_RESOLVE_ROLES,
  EXCEPTION_REVIEW_ROLES,
  AUDIT_READ_ROLES,
  MEMBERSHIP_WRITE_ROLES,
  INVITATION_PENDING_LIST_ROLES,
  QR_VALIDATE_ROLES,
  RCC_OPS_ROLES,
  RELEASE_COMMIT_ROLES,
  SESSION_CLOSE_ROLES,
  SESSION_MUTATION_ROLES,
  VERIFICATION_WRITE_ROLES,
  VISIT_RESOLVE_ROLES,
} from '../auth/roles.js';
import { DISPOSITION_RECORD_ROLES, DISPOSITION_REVERT_ROLES } from '../policy/p2-131-disposition-policy.js';
import { ApiError, errorBody } from '../util/errors.js';
import { claimsRateLimiter } from '../util/claimsRateLimit.js';
import { beginIdempotent, completeIdempotentOrReplay, createIdempotentInTx } from '../services/idempotency.js';
import * as sessions from '../services/sessionService.js';
import * as visits from '../services/visitService.js';
import * as dismissals from '../services/dismissalService.js';
import * as batches from '../services/batchService.js';
import * as verifications from '../services/verificationService.js';
import * as snapshots from '../services/snapshotService.js';
import { openSessionEventStream } from '../services/sessionEventsService.js';
import { listClassroomAssignments } from '../services/classroomAssignmentService.js';
import * as exceptionsApi from '../services/exceptionsService.js';
import * as guardians from '../services/guardianService.js';
import * as pickupPlans from '../services/pickupPlanService.js';
import * as delegations from '../services/delegationService.js';
import * as guardianArrival from '../services/guardianArrivalService.js';
import * as authzProtocol from '../services/authorizationProtocolService.js';
import * as claimPresentation from '../services/claimPresentationService.js';
import * as rosterImport from '../services/importService.js';
import type { OperatingMode } from '@rideguard/domain';

function requestId(req: { id: string }): string {
  return req.id;
}

async function beginIdempotentOrConflict(
  db: DbClient,
  opts: {
    actorId: string;
    route: string;
    target: string;
    key: string;
    requestBody: unknown;
  },
) {
  try {
    return await beginIdempotent(db, opts);
  } catch (err) {
    if (err instanceof ApiError && err.code === 'IDEMPOTENCY_KEY_REUSE') {
      throw new ApiError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Idempotency-Key was reused with a different request body',
      );
    }
    throw err;
  }
}

export async function registerRoutes(app: FastifyInstance, db: DbClient): Promise<void> {
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ApiError) {
      if (err.headers) {
        for (const [k, v] of Object.entries(err.headers)) {
          void reply.header(k, v);
        }
      }
      return reply
        .status(err.statusCode)
        .send(errorBody(err.code, err.message, requestId(req), err.details));
    }
    // P2-056 (Security 4d): a body over Fastify's bodyLimit (default 1 MiB) is a client error, not 500.
    const fstCode = (err as { code?: unknown }).code;
    if (fstCode === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return reply
        .status(413)
        .send(errorBody('PAYLOAD_TOO_LARGE', 'Request body exceeds the 1 MiB limit', requestId(req)));
    }
    // P2-056: an unparseable or empty JSON body (Fastify's JSON parser, which runs before any handler,
    // so nothing is written) is a client error, not 500.
    if (fstCode === 'FST_ERR_CTP_INVALID_JSON_BODY' || fstCode === 'FST_ERR_CTP_EMPTY_JSON_BODY') {
      return reply
        .status(400)
        .send(errorBody('VALIDATION', 'Request body is not valid JSON', requestId(req)));
    }
    req.log.error(err);
    return reply
      .status(500)
      .send(errorBody('INTERNAL', 'Unexpected server error', requestId(req)));
  });

  app.get('/health', async () => ({ ok: true, service: 'cloud-api', persistence: db.driver }));

  app.get('/v1/me', async (req) => {
    const actor = await resolveActor(db, req);
    const classroomAssignments = await listClassroomAssignments(db, actor);
    // P2-094b: school-local display zone for this membership (contract P2-097 Part 5).
    const timezone = await readMembershipSchoolTimezone(db, actor.schoolId, actor.tenantId);
    return {
      actorId: actor.actorId,
      displayName: actor.displayName,
      memberships: [{
        schoolId: actor.schoolId,
        roles: actor.roles,
        tenantId: actor.tenantId,
        classroomAssignments,
        version: actor.membershipVersion,
        timezone,
      }],
    };
  });

  app.get('/v1/sessions', async (req) => {
    const actor = await resolveActor(db, req);
    return { sessions: await sessions.listSessions(db, actor) };
  });

  app.post<{ Body: {
    schoolId: string;
    schoolDate: string;
    mode: OperatingMode;
    policyRevision: number;
  } }>('/v1/sessions', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, SESSION_MUTATION_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/sessions';
    const target = actor.schoolId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const done = await createIdempotentInTx(
      db,
      { actorId: actor.actorId, route, target, key, requestBody: req.body, status: 201 },
      () => sessions.createSession(db, actor, req.body),
      (b) => b,
    );
    return reply.status(done.status).send(done.body);
  });

  app.post<{
    Params: { sessionId: string };
    Body: { expectedVersion: number };
  }>('/v1/sessions/:sessionId/start', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, SESSION_MUTATION_ROLES);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/sessions/:sessionId/start';
    const target = req.params.sessionId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await sessions.startSession(db, actor, req.params.sessionId, req.body.expectedVersion);
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  app.post<{
    Params: { sessionId: string };
    Body: { expectedVersion: number; unresolvedCaseAcknowledgements?: unknown };
  }>('/v1/sessions/:sessionId/close', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, SESSION_CLOSE_ROLES);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/sessions/:sessionId/close';
    const target = req.params.sessionId;
    const replay = await beginIdempotentOrConflict(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await sessions.closeSession(db, actor, req.params.sessionId, req.body);
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  app.post<{
    Params: { sessionId: string };
    Body: { expectedVersion: number; reason: string };
  }>('/v1/sessions/:sessionId/reopen', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, SESSION_CLOSE_ROLES);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/sessions/:sessionId/reopen';
    const target = req.params.sessionId;
    const replay = await beginIdempotentOrConflict(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await sessions.reopenSession(db, actor, req.params.sessionId, req.body);
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  /**
   * Edge host must supply sessionId in JSON body OR X-Session-Id header.
   * Accepts NormalizedObservation field names (simulationMode, quality, evidencePointer, …).
   */
  app.post<{
    Body: visits.ObservationIngestBody;
  }>('/v1/observations', async (req, reply) => {
    const actor = await resolveActor(db, req);
    assertNoBayFields(req.body);
    requireIdempotencyKey(req);
    const sessionHeader = req.headers['x-session-id'];
    const headerSessionId = Array.isArray(sessionHeader) ? sessionHeader[0] : sessionHeader;
    const body = await visits.ingestObservation(db, actor, req.body, headerSessionId);
    return reply.status(202).send(body);
  });

  /** Batch ingest for Edge fixture replay / host flush. Label SIMULATED. */
  app.post<{
    Body: { sessionId?: string; observations: visits.ObservationIngestBody[] };
  }>('/v1/observations/batch', async (req, reply) => {
    const actor = await resolveActor(db, req);
    assertNoBayFields(req.body);
    requireIdempotencyKey(req);
    const sessionHeader = req.headers['x-session-id'];
    const headerSessionId = Array.isArray(sessionHeader) ? sessionHeader[0] : sessionHeader;
    const body = await visits.ingestObservationBatch(db, actor, req.body, headerSessionId);
    return reply.status(202).send(body);
  });

  app.post<{
    Body: {
      sessionId: string;
      laneId: string;
      vehicleId?: string | null;
      studentIds: string[];
      queueImmediately?: boolean;
    };
  }>('/v1/visits', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, RCC_OPS_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/visits';
    const target = `${req.body.sessionId}:${key}`;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const done = await createIdempotentInTx(
      db,
      { actorId: actor.actorId, route, target, key, requestBody: req.body, status: 201 },
      () => visits.createAndQueueVisit(db, actor, req.body, key),
      (b) => b,
    );
    return reply.status(done.status).send(done.body);
  });

  app.get<{ Querystring: { sessionId: string } }>('/v1/visits', async (req) => {
    const actor = await resolveActor(db, req);
    if (!req.query.sessionId) {
      throw new ApiError(400, 'SESSION_REQUIRED', 'sessionId query param required');
    }
    return { visits: await visits.listVisits(db, actor, req.query.sessionId) };
  });

  app.post<{
    Params: { visitId: string };
    Body: { expectedVersion: number; selectedVehicleId?: string | null; unknown?: boolean };
  }>('/v1/visits/:visitId/resolve', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, VISIT_RESOLVE_ROLES);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/visits/:visitId/resolve';
    const target = req.params.visitId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await visits.resolveVisit(db, actor, req.params.visitId, req.body, key);
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  // P2-077 (ADR-012 / P2-076): staff-confirmed guardian arrival. Writes a guardian visit_party row
  // only (family-match c1 input); grants no pickup authority, handoff, hold clearance, exit or
  // collection. Naturally idempotent on (visit, student); no Idempotency-Key in the contract.
  app.post<{ Params: { visitId: string }; Body: unknown }>(
    '/v1/visits/:visitId/guardian-arrival',
    async (req) => {
      const actor = await resolveActor(db, req);
      return guardianArrival.confirmGuardianArrival(db, actor, req.params.visitId, req.body);
    },
  );

  // P2-116b / decision 16: explicit guardian recovery; ordinary arrival never replaces a party.
  app.post<{ Params: { visitId: string }; Body: unknown }>(
    '/v1/visits/:visitId/guardian-takeover', async (req) => {
      const actor = await resolveActor(db, req);
      return guardianArrival.takeoverGuardianArrival(db, actor, req.params.visitId, req.body, requireIdempotencyKey(req));
    });

  // P2-077b (P2-076b): staff read of linked active guardians for the arrival UI. Writes nothing.
  app.get<{ Params: { visitId: string; studentId: string } }>(
    '/v1/visits/:visitId/students/:studentId/guardians',
    async (req) => {
      const actor = await resolveActor(db, req);
      return guardianArrival.listVisitStudentGuardians(db, actor, req.params.visitId, req.params.studentId);
    },
  );

  app.post<{
    Params: { visitId: string };
    Body: {
      driverPersonId: string;
      approvedMethod: string;
      authorizationRevision: number;
      evidenceReference?: string | null;
      expectedVersion?: number;
    };
  }>('/v1/visits/:visitId/driver-verifications', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, VERIFICATION_WRITE_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/visits/:visitId/driver-verifications';
    const target = req.params.visitId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) {
      // Cached observation never relabels a different current pickup person.
      await assertDriverPersonBound(db,actor,req.params.visitId,req.body.driverPersonId);
      return reply.status(replay.status).send(replay.body);
    }

    // NF-21: write the verification row and the idempotency record in one transaction.
    // A concurrent same-key retry rolls back if it loses the insert and replays the stored 201
    // (createIdempotentInTx + beforeReplay re-checks NF-14 binding).
    const done = await createIdempotentInTx(
      db,
      {
        actorId: actor.actorId,
        route,
        target,
        key,
        requestBody: req.body,
        status: 201,
        beforeReplay: async () => {
          await assertDriverPersonBound(db, actor, req.params.visitId, req.body.driverPersonId);
        },
      },
      () => verifications.recordDriverVerification(db, actor, req.params.visitId, req.body),
      (b) => b,
    );
    return reply.status(done.status).send(done.body);
  });

  app.post<{
    Body: { sessionId: string; laneId: string; visitIds: string[] };
  }>('/v1/batches', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, RCC_OPS_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/batches';
    const target = req.body.sessionId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const done = await createIdempotentInTx(
      db,
      { actorId: actor.actorId, route, target, key, requestBody: req.body, status: 201 },
      () => batches.createBatch(db, actor, req.body),
      (b) => b,
    );
    return reply.status(done.status).send(done.body);
  });

  app.get<{ Querystring: { sessionId: string } }>('/v1/batches', async (req) => {
    const actor = await resolveActor(db, req);
    if (!req.query.sessionId) {
      throw new ApiError(400, 'SESSION_REQUIRED', 'sessionId query param required');
    }
    return { batches: await batches.listBatches(db, actor, req.query.sessionId) };
  });

    app.post<{
    Params: { batchId: string };
    Body: { expectedVersion: number; physicalOrderConfirmed: boolean };
  }>('/v1/batches/:batchId/lock', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, RCC_OPS_ROLES);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/batches/:batchId/lock';
    const target = req.params.batchId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await batches.lockBatch(db, actor, req.params.batchId, req.body, key);
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  app.post<{
    Params: { batchId: string };
    Body: { expectedVersion: number; studentIds: string[] };
  }>('/v1/batches/:batchId/stage', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, RCC_OPS_ROLES);
    const key = requireIdempotencyKey(req);
    // P2-103 (PF-3; contract P2-097g 11e0899): caller checks (401, 400 scope, 403 membership/role,
    // 400 key) → 422 body → 404 batch / 409 disassociated / 404 session → 409 state+version →
    // per-student 403/409 in the transaction. Before the idempotency lookup, so a refusal writes nothing.
    batches.assertStageStudentIds(req.body);
    const route = 'POST /v1/batches/:batchId/stage';
    const target = req.params.batchId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await batches.stageBatch(db, actor, req.params.batchId, req.body, key);
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  app.post<{
    Params: { batchId: string };
    Body: { expectedVersion: number; staffMovementConfirmation: boolean };
  }>('/v1/batches/:batchId/authorize-exit', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, RCC_OPS_ROLES);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/batches/:batchId/authorize-exit';
    const target = req.params.batchId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await batches.authorizeBatchExit(db, actor, req.params.batchId, req.body, key);
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  // P2-131c: visit exit, batch begin-clearing, batch close. Service owns createIdempotentInTx.
  app.post<{ Params: { visitId: string }; Body: unknown }>(
    '/v1/visits/:visitId/exit',
    async (req) => {
      const actor = await resolveActor(db, req);
      requireRole(actor, RCC_OPS_ROLES);
      return visits.exitVisit(db, actor, req.params.visitId, req.body, requireIdempotencyKey(req));
    },
  );

  app.post<{ Params: { visitId: string }; Body: unknown }>(
    '/v1/visits/:visitId/cancel',
    async (req) => {
      const actor = await resolveActor(db, req);
      requireRole(actor, RCC_OPS_ROLES);
      return visits.cancelVisit(db, actor, req.params.visitId, req.body, requireIdempotencyKey(req));
    },
  );

  app.post<{ Params: { batchId: string }; Body: unknown }>(
    '/v1/batches/:batchId/begin-clearing',
    async (req) => {
      const actor = await resolveActor(db, req);
      requireRole(actor, RCC_OPS_ROLES);
      return batches.beginBatchClearing(db, actor, req.params.batchId, req.body, requireIdempotencyKey(req));
    },
  );

  app.post<{ Params: { batchId: string }; Body: unknown }>(
    '/v1/batches/:batchId/close',
    async (req) => {
      const actor = await resolveActor(db, req);
      requireRole(actor, RCC_OPS_ROLES);
      return batches.closeBatch(db, actor, req.params.batchId, req.body, requireIdempotencyKey(req));
    },
  );

  app.post<{ Params: { batchId: string }; Body: unknown }>(
    '/v1/batches/:batchId/discard',
    async (req) => {
      const actor = await resolveActor(db, req);
      requireRole(actor, RCC_OPS_ROLES);
      return batches.discardBatch(db, actor, req.params.batchId, req.body, requireIdempotencyKey(req));
    },
  );

  app.post<{
    Params: { batchId: string };
    Body: { expectedVersion: number; reason?: string };
  }>('/v1/batches/:batchId/hold'
, async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, RCC_OPS_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/batches/:batchId/hold';
    const target = req.params.batchId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await batches.holdBatch(db, actor, req.params.batchId, req.body, key);
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  app.get<{ Querystring: { sessionId: string; classroomId?: string } }>('/v1/dismissals', async (req) => {
    const actor = await resolveActor(db, req);
    // P2-056 (NEW-3): same staff live-read gate as the session snapshot and SSE. The list carries
    // hold/retain reason, responsible staff and safe disposition for every student in the session.
    requireRole(actor, LIVE_SESSION_READ_ROLES);
    if (!req.query.sessionId) {
      throw new ApiError(400, 'SESSION_REQUIRED', 'sessionId query param required');
    }
    return {
      dismissals: await dismissals.listDismissals(
        db,
        actor,
        req.query.sessionId,
        req.query.classroomId,
      ),
    };
  });

  app.post<{
    Params: { dismissalId: string };
    Body: { expectedVersion: number };
  }>('/v1/dismissals/:dismissalId/acknowledge-staging', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, CLASSROOM_STAGING_ROLES);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/dismissals/:dismissalId/acknowledge-staging';
    const target = req.params.dismissalId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await dismissals.acknowledgeStaging(
      db,
      actor,
      req.params.dismissalId,
      req.body.expectedVersion,
      key,
    );
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  app.post<{
    Params: { dismissalId: string };
    Body: { expectedVersion: number };
  }>('/v1/dismissals/:dismissalId/ready', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, CLASSROOM_STAGING_ROLES);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/dismissals/:dismissalId/ready';
    const target = req.params.dismissalId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await dismissals.markReady(
      db,
      actor,
      req.params.dismissalId,
      req.body.expectedVersion,
      key,
    );
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  app.post<{
    Params: { dismissalId: string };
    Body: { expectedVersion: number; visitId: string; verificationId?: string | null };
  }>('/v1/dismissals/:dismissalId/handoff', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, HANDOFF_ROLES);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/dismissals/:dismissalId/handoff';
    const target = req.params.dismissalId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) { await assertCachedReleaseUsable(db,actor.schoolId,replay.body,true); return reply.status(replay.status).send(replay.body); }

    const body = await dismissals.authorizeRelease(db, actor, req.params.dismissalId, req.body, key);
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  app.post<{
    Params: { dismissalId: string };
    Body: { expectedVersion: number; releaseCommitId: string };
  }>('/v1/dismissals/:dismissalId/confirm-physical-handoff', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, HANDOFF_ROLES);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/dismissals/:dismissalId/confirm-physical-handoff';
    const target = req.params.dismissalId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) { await assertCachedReleaseUsable(db,actor.schoolId,replay.body,true); return reply.status(replay.status).send(replay.body); }

    const body = await dismissals.confirmPhysicalHandoff(
      db,
      actor,
      req.params.dismissalId,
      req.body,
      key,
    );
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });
  app.post<{
    Params: { dismissalId: string };
    Body: { expectedVersion: number; reason?: string; responsibleStaffId?: string };
  }>('/v1/dismissals/:dismissalId/hold', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, DISMISSAL_HOLD_RETAIN_ROLES);
    assertNoBayFields(req.body);
    assertNoCustodyText(req.body); // P2-056 (4a): E1 refusal, before any write
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/dismissals/:dismissalId/hold';
    const target = req.params.dismissalId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await dismissals.holdDismissal(
      db,
      actor,
      req.params.dismissalId,
      req.body,
      key,
    );
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  app.post<{
    Params: { dismissalId: string };
    Body: {
      expectedVersion: number;
      reason: string;
      responsibleStaffId: string;
      safeDisposition: string;
    };
  }>('/v1/dismissals/:dismissalId/retain', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, DISMISSAL_HOLD_RETAIN_ROLES);
    assertNoBayFields(req.body);
    assertNoCustodyText(req.body); // P2-056 (4a): E1 refusal, before any write
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/dismissals/:dismissalId/retain';
    const target = req.params.dismissalId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await dismissals.retainDismissal(
      db,
      actor,
      req.params.dismissalId,
      req.body,
      key,
    );
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });


  /**
   * SSE live freshness for RCC/Teacher (TASK-W1-017).
   * Query: heartbeatMs (default 15000), pollMs (default 2000), maxDurationMs (optional close).
   * Events: hello, snapshot (full aggregate + freshness), ping (heartbeat).
   */
  app.get<{
    Params: { sessionId: string };
    Querystring: { heartbeatMs?: string; pollMs?: string; maxDurationMs?: string; classroomId?: string };
  }>('/v1/sessions/:sessionId/events', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, LIVE_SESSION_READ_ROLES);
    return await openSessionEventStream(
      db,
      actor,
      req.params.sessionId,
      req.query,
      req,
      reply,
    );
  });

  app.get<{
    Params: { sessionId: string };
    Querystring: { classroomId?: string };
    Headers: { 'if-none-match'?: string };
  }>('/v1/sessions/:sessionId/snapshot', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, LIVE_SESSION_READ_ROLES);
    const snap = await snapshots.getSessionSnapshot(db, actor, req.params.sessionId, {
      classroomId: req.query.classroomId,
    });
    const inm = req.headers['if-none-match'];
    if (inm && inm === snap.etag) {
      return reply.status(304).header('etag', snap.etag).send();
    }
    return reply.header('etag', snap.etag).header('cache-control', 'no-store').send(snap);
  });

  /**
   * P2-002 Parent/guardian APIs (provisional until Architect P2-000 OpenAPI lands).
   * Family-scoped only — no schoolwide queue / cross-family leak.
   */
  app.get('/v1/relationships', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, GUARDIAN_READ_ROLES);
    return guardians.listGuardianRelationships(db, actor);
  });

  app.get('/v1/relationships/pending', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, INVITATION_PENDING_LIST_ROLES);
    return guardians.listPendingSchoolLinks(db, actor);
  });

  app.get('/v1/invitations', async (req) => {
    const actor = await resolveActor(db, req);
    if (actor.roles.includes('guardian') && !actor.roles.some((r) =>
      ['school_admin', 'rcc_operator'].includes(r),
    )) {
      requireRole(actor, GUARDIAN_READ_ROLES);
      return guardians.listGuardianInvitations(db, actor);
    }
    requireRole(actor, INVITATION_PENDING_LIST_ROLES);
    return {
      invitations: await guardians.listInvitationsForSchool(db, actor.schoolId, [
        'proposed',
        'pending_guardian_approval',
        'pending_school_approval',
      ]),
    };
  });

  app.post<{
    Body: {
      guardianUserId: string;
      studentId: string;
      familyId?: string | null;
      permissions?: string[];
      note?: string | null;
      state?: 'pending_school_approval' | 'pending_guardian_approval' | 'proposed';
    };
  }>('/v1/invitations', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, INVITATION_MUTATION_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/invitations';
    const target = actor.schoolId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const done = await createIdempotentInTx(
      db,
      { actorId: actor.actorId, route, target, key, requestBody: req.body, status: 201 },
      () => guardians.createInvitation(db, actor, req.body ?? {}),
      // P2-105 (NF-13): toStored strips acceptToken; the first response still returns it.
      (b) => guardians.invitationIdempotencyBody(b),
    );
    return reply.status(done.status).send(done.body);
  });

  app.post<{
    Params: { invitationId: string };
    Body: { expectedVersion: number; reason?: string };
  }>('/v1/invitations/:invitationId/approve', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, INVITATION_MUTATION_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/invitations/:invitationId/approve';
    const invitationId = String(req.params.invitationId).toLowerCase();
    const target = invitationId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await guardians.decideInvitation(
      db,
      actor,
      invitationId,
      'approve',
      req.body,
    );
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  app.post<{
    Params: { invitationId: string };
    Body: { expectedVersion: number; reason?: string };
  }>('/v1/invitations/:invitationId/deny', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, INVITATION_MUTATION_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/invitations/:invitationId/deny';
    const invitationId = String(req.params.invitationId).toLowerCase();
    const target = invitationId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await guardians.decideInvitation(
      db,
      actor,
      invitationId,
      'deny',
      req.body,
    );
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  app.post<{
    Body: { token: string };
  }>('/v1/invitations/accept', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, GUARDIAN_READ_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/invitations/accept';
    const target = actor.actorId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await guardians.acceptInvitation(db, actor, req.body?.token ?? '');
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  /** SEC-013: verified phone/email ≠ guardianship — always LINK_REVIEW_REQUIRED. */
  app.post<{
    Body: { studentId?: string; verifiedPhone?: string; verifiedEmail?: string };
  }>('/v1/relationships/self-link', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, GUARDIAN_READ_ROLES);
    assertNoBayFields(req.body);
    return guardians.rejectSelfLink(db, actor, req.body ?? {});
  });

  app.get<{
    Querystring: { schoolDate?: string };
  }>('/v1/parent/today', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, GUARDIAN_READ_ROLES);
    return guardians.getParentToday(db, actor, req.query.schoolDate);
  });

  // ----- P2-020a Parent pickup-plan read + change-request (provisional additive) -----

  app.get<{
    Querystring: { schoolDate?: string; studentId?: string };
  }>('/v1/pickup-plans', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, GUARDIAN_READ_ROLES);
    return pickupPlans.listPickupPlans(db, actor, req.query);
  });

  app.get<{
    Params: { studentId: string };
    Querystring: { schoolDate?: string };
  }>('/v1/pickup-plans/:studentId', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, GUARDIAN_READ_ROLES);
    return pickupPlans.getPickupPlan(db, actor, req.params.studentId, req.query.schoolDate);
  });

  app.get<{
    Params: { studentId: string };
    Querystring: { schoolDate?: string };
  }>('/v1/pickup-plans/:studentId/change-requests', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, GUARDIAN_READ_ROLES);
    return pickupPlans.listChangeRequests(
      db,
      actor,
      req.params.studentId,
      req.query.schoolDate,
    );
  });

  app.post<{
    Params: { studentId: string };
    Body: {
      schoolDate?: string;
      toMethod: string;
      reason?: string;
      forceCutoffClass?: 'within-cutoff' | 'cutoff-passed-school-review';
    };
  }>('/v1/pickup-plans/:studentId/change-requests', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, GUARDIAN_READ_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/pickup-plans/:studentId/change-requests';
    const target = req.params.studentId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const done = await createIdempotentInTx(
      db,
      { actorId: actor.actorId, route, target, key, requestBody: req.body, status: 201 },
      () => pickupPlans.createChangeRequest(
      db,
      actor,
      req.params.studentId,
      req.body ?? { toMethod: '' },
    ),
      (b) => b,
    );
    return reply.status(done.status).send(done.body);
  });

  app.post<{
    Params: { changeRequestId: string };
    Body: { decision: 'approve' | 'reject'; reason?: string; expectedVersion?: number };
  }>('/v1/pickup-plan-change-requests/:changeRequestId/decide', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, INVITATION_MUTATION_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/pickup-plan-change-requests/:changeRequestId/decide';
    const target = req.params.changeRequestId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await pickupPlans.decideChangeRequest(
      db,
      actor,
      req.params.changeRequestId,
      req.body,
    );
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  app.post<{
    Params: { changeRequestId: string };
    Body: { expectedVersion?: number; reason?: string };
  }>('/v1/pickup-plan-change-requests/:changeRequestId/cancel', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, PICKUP_PLAN_CANCEL_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/pickup-plan-change-requests/:changeRequestId/cancel';
    const target = req.params.changeRequestId;
    let replay;
    try {
      replay = await beginIdempotent(db, {
        actorId: actor.actorId,
        route,
        target,
        key,
        requestBody: req.body,
      });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'IDEMPOTENCY_KEY_REUSE') {
        throw new ApiError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'Idempotency-Key was reused with a different request body',
        );
      }
      throw err;
    }
    if (replay) return reply.status(replay.status).send(replay.body);

    const body = await pickupPlans.cancelChangeRequest(
      db,
      actor,
      req.params.changeRequestId,
      req.body ?? {},
    );
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  app.get<{
    Querystring: { schoolDate?: string; studentId?: string; disposition?: string };
  }>('/v1/pickup-plan-change-requests', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, PICKUP_PLAN_STAFF_READ_ROLES);
    return pickupPlans.listSchoolChangeRequests(db, actor, req.query);
  });

  // ----- P2-004 / RG-011 Enhanced authorization protocol + /delegations* -----

  app.get<{
    Querystring: { schoolDate?: string; studentId?: string };
  }>('/v1/delegations', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, DELEGATION_READ_ROLES);
    return delegations.listDelegations(db, actor, req.query);
  });

  app.post<{
    Body: {
      studentId: string;
      schoolDate: string;
      windowStart: string;
      windowEnd: string;
      delegateName: string;
      delegateContact: string;
      consentAcknowledged: boolean;
    };
  }>('/v1/delegations', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, DELEGATION_MUTATION_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/delegations';
    const target = actor.schoolId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if(replay){await delegations.assertCreateReplayEligible(db,actor,String((replay.body as {delegationId?:string}).delegationId??target));return reply.status(replay.status).send(replay.body);}

    // P2-110: the delegation, its claim and the idempotency record are written in ONE transaction. A concurrent
    // same-key create that stored its record first wins; this one rolls back and gets that record's replay
    // (201, same delegation, no claimToken) or 409 IDEMPOTENCY_KEY_REUSE. Never a 5xx, never a second delegation.
    const done = await createIdempotentInTx(
      db,
      { actorId: actor.actorId, route, target, key, requestBody: req.body, status: 201, beforeReplay: async(b)=>delegations.assertCreateReplayEligible(db,actor,String((b as {delegationId:string}).delegationId)) },
      () => delegations.createDelegation(db, actor, req.body),
      // P2-105b (NF-15): never persist the plaintext claimToken; a replay returns the delegation without it.
      (body) => delegations.delegationIdempotencyBody(body),
    );
    return reply.status(done.status).send(done.body);
  });

  app.get<{ Params: { delegationId: string } }>(
    '/v1/delegations/:delegationId',
    async (req) => {
      const actor = await resolveActor(db, req);
      requireRole(actor, DELEGATION_READ_ROLES);
      return delegations.getDelegation(db, actor, req.params.delegationId);
    },
  );

  app.post<{
    Params: { delegationId: string };
    Body: { expectedVersion: number; reason: string };
  }>('/v1/delegations/:delegationId/revoke', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, DELEGATION_MUTATION_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/delegations/:delegationId/revoke';
    const target = req.params.delegationId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if(replay){await assertDelegationEligible(db,actor.schoolId,String((replay.body as {delegationId?:string}).delegationId??target));return reply.status(replay.status).send(replay.body);}

    const body = await delegations.revokeDelegation(
      db,
      actor,
      req.params.delegationId,
      req.body,
    );
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return done.body;
  });

  app.post<{
    Body: { opaqueToken: string; visitId: string };
  }>('/v1/qr-presentations/validate', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, QR_VALIDATE_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/qr-presentations/validate';
    const target = actor.schoolId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if(replay){if((replay.body as {valid?:boolean}).valid)return reply.status(200).send(await authzProtocol.validateQrPresentation(db,actor,req.body,true));return reply.status(replay.status).send(replay.body);}

    const body = await authzProtocol.validateQrPresentation(db, actor, req.body);
    // NF-21: ON CONFLICT DO NOTHING so a concurrent same-key retry replays instead of 500.
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
    });
    return reply.status(done.status).send(done.body);
  });

  app.post<{
    Params: { delegationId: string };
    Body: {
      studentId: string;
      sessionId: string;
      authorizationRevision: number;
      edgeEpoch: number;
      visitId?: string | null;
      ttlMs?: number;
    };
  }>('/v1/delegations/:delegationId/reserve-release', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, RELEASE_COMMIT_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/delegations/:delegationId/reserve-release';
    const target = req.params.delegationId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    // P2-088 round 4: same-key replay returns the stored body with replay:true (convention, idempotency.ts:43).
    if (replay) {
      await assertCachedReleaseUsable(db,actor.schoolId,replay.body);
      const b = replay.body && typeof replay.body === 'object' && !Array.isArray(replay.body) && replay.status === 200
        ? { ...(replay.body as Record<string, unknown>), replay: true }
        : replay.body;
      return reply.status(replay.status).send(b);
    }

    const body = await authzProtocol.reserveRelease(
      db,
      actor,
      req.params.delegationId,
      req.body,
      key,
    );
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
      beforeReplay: (b)=>assertCachedReleaseUsable(db,actor.schoolId,b),
    });
    // P2-088 NF-8: concurrent same-key loser → stored-body replay or 409, never a 500.
    return reply.status(done.status).send(done.body);
  });

  app.post<{
    Params: { delegationId: string };
    Body: { reservationId: string };
  }>('/v1/delegations/:delegationId/commit-consumption', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, RELEASE_COMMIT_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/delegations/:delegationId/commit-consumption';
    const target = req.params.delegationId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    // P2-088 round 4: same-key replay returns the stored body with replay:true (convention, idempotency.ts:43).
    if (replay) {
      await assertCachedReleaseUsable(db,actor.schoolId,replay.body);
      const b = replay.body && typeof replay.body === 'object' && !Array.isArray(replay.body) && replay.status === 200
        ? { ...(replay.body as Record<string, unknown>), replay: true }
        : replay.body;
      return reply.status(replay.status).send(b);
    }

    const body = await authzProtocol.commitConsumption(
      db,
      actor,
      req.params.delegationId,
      req.body,
      key,
    );
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: 200,
      body,
      beforeReplay: (b)=>assertCachedReleaseUsable(db,actor.schoolId,b),
    });
    // P2-088 NF-8: concurrent same-key loser → stored-body replay or 409, never a 500.
    return reply.status(done.status).send(done.body);
  });





  // ----- P2-088 (P2-087 D1/D2 R-A): party-neutral Enhanced reserve/commit (guardian or delegate) -----
  // Party is the recorded visit_party row, never client-chosen. pickup_staff only (RELEASE_COMMIT_ROLES).
  app.post<{
    Params: { visitId: string; studentId: string };
    Body: { sessionId?: string; authorizationRevision?: number; edgeEpoch?: number };
  }>('/v1/visits/:visitId/students/:studentId/reserve-release', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, RELEASE_COMMIT_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/visits/:visitId/students/:studentId/reserve-release';
    const target = `${req.params.visitId}/${req.params.studentId}`;
    const replay = await beginIdempotent(db, { actorId: actor.actorId, route, target, key, requestBody: req.body });
    // P2-088 (Architect Q-F): same-key replay returns the stored body with replay:true.
    if (replay) {
      await assertCachedReleaseUsable(db,actor.schoolId,replay.body);
      const b = replay.body && typeof replay.body === 'object' && !Array.isArray(replay.body) && replay.status === 200
        ? { ...(replay.body as Record<string, unknown>), replay: true }
        : replay.body;
      return reply.status(replay.status).send(b);
    }
    const body = await authzProtocol.reserveVisitRelease(
      db,
      actor,
      req.params.visitId,
      req.params.studentId,
      req.body,
      key,
    );
    const done = await completeIdempotentOrReplay(db, { actorId: actor.actorId, route, target, key, requestBody: req.body, status: 200, body, beforeReplay: (b)=>assertCachedReleaseUsable(db,actor.schoolId,b) });
    // P2-088 NF-8: concurrent same-key loser → stored-body replay or 409, never a 500.
    return reply.status(done.status).send(done.body);
  });

  app.post<{
    Params: { reservationId: string };
    Body: Record<string, unknown>;
  }>('/v1/release-reservations/:reservationId/commit-consumption', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, RELEASE_COMMIT_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/release-reservations/:reservationId/commit-consumption';
    const target = req.params.reservationId;
    const replay = await beginIdempotent(db, { actorId: actor.actorId, route, target, key, requestBody: req.body });
    // P2-088 (Architect Q-F): same-key replay returns the stored body with replay:true.
    if (replay) {
      await assertCachedReleaseUsable(db,actor.schoolId,replay.body);
      const b = replay.body && typeof replay.body === 'object' && !Array.isArray(replay.body) && replay.status === 200
        ? { ...(replay.body as Record<string, unknown>), replay: true }
        : replay.body;
      return reply.status(replay.status).send(b);
    }
    const body = await authzProtocol.commitReservation(db, actor, req.params.reservationId, req.body, key);
    const done = await completeIdempotentOrReplay(db, { actorId: actor.actorId, route, target, key, requestBody: req.body, status: 200, body, beforeReplay: (b)=>assertCachedReleaseUsable(db,actor.schoolId,b) });
    // P2-088 NF-8: concurrent same-key loser → stored-body replay or 409, never a 500.
    return reply.status(done.status).send(done.body);
  });

  app.post<{Params:{dismissalId:string};Body:unknown}>('/v1/dismissals/:dismissalId/return-to-class',async(req)=>{
    const actor=await resolveActor(db,req); requireRole(actor,['classroom_staff','pickup_staff']);
    return dismissals.returnToClass(db,actor,req.params.dismissalId,req.body,requireIdempotencyKey(req));
  });

  // P2-131b/c: classroom_staff (assigned) and school_admin (school-scoped, required reasonCode).
  app.post<{ Params: { dismissalId: string }; Body: unknown }>(
    '/v1/dismissals/:dismissalId/mark-absent',
    async (req) => {
      const actor = await resolveActor(db, req);
      requireRole(actor, DISPOSITION_RECORD_ROLES);
      return dismissals.markAbsent(db, actor, req.params.dismissalId, req.body, requireIdempotencyKey(req));
    },
  );

  app.post<{ Params: { dismissalId: string }; Body: unknown }>(
    '/v1/dismissals/:dismissalId/dismiss-other-method',
    async (req) => {
      const actor = await resolveActor(db, req);
      requireRole(actor, DISPOSITION_RECORD_ROLES);
      return dismissals.dismissOtherMethod(db, actor, req.params.dismissalId, req.body, requireIdempotencyKey(req));
    },
  );

  app.post<{ Params: { dismissalId: string }; Body: unknown }>(
    '/v1/dismissals/:dismissalId/revert',
    async (req) => {
      const actor = await resolveActor(db, req);
      requireRole(actor, DISPOSITION_REVERT_ROLES);
      return dismissals.revertDismissalDisposition(db, actor, req.params.dismissalId, req.body, requireIdempotencyKey(req));
    },
  );

  // ----- P2-017 / SEC-005: synthetic CSV roster/guardian import -----
  // school_admin only for create/commit. Relationship diffs → pending school review.
  // Idempotent commit by (school_id, checksum). Missing rows ≠ deletions. No privilege columns.

  app.post<{
    Body: { csv?: string; filename?: string | null };
  }>('/v1/imports', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, IMPORT_MUTATION_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/imports';
    const target = actor.schoolId;
    const replay = await beginIdempotent(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);

    const done = await createIdempotentInTx(
      db,
      { actorId: actor.actorId, route, target, key, requestBody: req.body, status: 201 },
      () => rosterImport.createImport(db, actor, {
      csv: String((req.body as { csv?: string })?.csv ?? ''),
      filename: (req.body as { filename?: string | null })?.filename ?? null,
    }),
      (b) => b,
    );
    return reply.status(done.status).send(done.body);
  });

  app.get<{ Params: { importId: string } }>('/v1/imports/:importId', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, IMPORT_READ_ROLES);
    return rosterImport.getImport(db, actor, req.params.importId);
  });

  app.get<{ Params: { importId: string } }>('/v1/imports/:importId/preview', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, IMPORT_READ_ROLES);
    return rosterImport.previewImport(db, actor, req.params.importId);
  });

  app.post<{ Params: { importId: string } }>(
    '/v1/imports/:importId/commit',
    async (req, reply) => {
      const actor = await resolveActor(db, req);
      requireRole(actor, IMPORT_MUTATION_ROLES);
      const key = requireIdempotencyKey(req);
      const route = 'POST /v1/imports/:importId/commit';
      const target = req.params.importId;
      const replay = await beginIdempotent(db, {
        actorId: actor.actorId,
        route,
        target,
        key,
        requestBody: req.body ?? {},
      });
      if (replay) return reply.status(replay.status).send(replay.body);

      const body = await rosterImport.commitImport(db, actor, req.params.importId);
      const done = await completeIdempotentOrReplay(db, {
        actorId: actor.actorId,
        route,
        target,
        key,
        requestBody: req.body ?? {},
        status: 200,
        body,
      });
      return done.body;
    },
  );


  // ----- P2-031b exceptions, audit, membership (EXCEPTIONS_CONTRACTS.md) -----

  app.get<{ Querystring: Record<string, unknown> }>('/v1/exceptions', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, EXCEPTION_READ_ROLES);
    return exceptionsApi.listExceptions(db, actor, req.query ?? {});
  });

  app.post('/v1/exceptions', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, EXCEPTION_CREATE_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/exceptions';
    const target = actor.schoolId;
    const replay = await beginIdempotentOrConflict(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);
    const done = await createIdempotentInTx(
      db,
      { actorId: actor.actorId, route, target, key, requestBody: req.body, status: 201 },
      () => exceptionsApi.createException(db, actor, req.body),
      (b) => b,
    );
    return reply.status(done.status).send(done.body);
  });

  app.get<{ Params: { exceptionId: string } }>('/v1/exceptions/:exceptionId', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, EXCEPTION_READ_ROLES);
    return exceptionsApi.getException(db, actor, req.params.exceptionId);
  });


  // P2-042d item 6: read-only B1 approval state (proposal, revision, approvals, validity).
  app.get<{ Params: { exceptionId: string } }>('/v1/exceptions/:exceptionId/secondary-review', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, EXCEPTION_READ_ROLES);
    return exceptionsApi.getExceptionSecondaryReview(db, actor, req.params.exceptionId);
  });

  // P2-042d B1: store the proposed resolution with its proposer (server-owned revision).
  app.post<{ Params: { exceptionId: string } }>(
    '/v1/exceptions/:exceptionId/resolution-proposals',
    async (req, reply) => {
      const actor = await resolveActor(db, req);
      requireRole(actor, EXCEPTION_RESOLVE_ROLES);
      assertNoBayFields(req.body);
      const key = requireIdempotencyKey(req);
      const route = 'POST /v1/exceptions/:exceptionId/resolution-proposals';
      const target = req.params.exceptionId;
      const replay = await beginIdempotentOrConflict(db, {
        actorId: actor.actorId,
        route,
        target,
        key,
        requestBody: req.body,
      });
      if (replay) return reply.status(replay.status).send(replay.body);
      const body = await exceptionsApi.proposeExceptionResolution(db, actor, req.params.exceptionId, req.body);
      const done = await completeIdempotentOrReplay(db, {
        actorId: actor.actorId,
        route,
        target,
        key,
        requestBody: req.body,
        status: 201,
        body,
      });
      return reply.status(done.status).send(done.body);
    },
  );

  app.post<{ Params: { exceptionId: string } }>(
    '/v1/exceptions/:exceptionId/secondary-approvals',
    async (req, reply) => {
      const actor = await resolveActor(db, req);
      requireRole(actor, EXCEPTION_REVIEW_ROLES);
      assertNoBayFields(req.body);
      const key = requireIdempotencyKey(req);
      const route = 'POST /v1/exceptions/:exceptionId/secondary-approvals';
      const target = req.params.exceptionId;
      const replay = await beginIdempotentOrConflict(db, {
        actorId: actor.actorId,
        route,
        target,
        key,
        requestBody: req.body,
      });
      if (replay) return reply.status(replay.status).send(replay.body);
      const body = await exceptionsApi.approveExceptionSecondary(db, actor, req.params.exceptionId, req.body);
      const done = await completeIdempotentOrReplay(db, {
        actorId: actor.actorId,
        route,
        target,
        key,
        requestBody: req.body,
        status: 201,
        body,
      });
      return reply.status(done.status).send(done.body);
    },
  );

  // P2-048f: read-only eligible-owner list (operationId listEligibleExceptionOwners, P2-048e).
  // Same callers as POST .../owner (EXCEPTION_OWNER_ASSIGN_ROLES) and the same eligibility function.
  app.get<{ Params: { exceptionId: string } }>('/v1/exceptions/:exceptionId/eligible-owners', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, EXCEPTION_OWNER_ASSIGN_ROLES);
    return exceptionsApi.listEligibleExceptionOwners(db, actor, req.params.exceptionId);
  });

  // P2-048b: assign/reassign the case owner (operationId assignExceptionOwner).
  app.post<{ Params: { exceptionId: string } }>(
    '/v1/exceptions/:exceptionId/owner',
    async (req, reply) => {
      const actor = await resolveActor(db, req);
      requireRole(actor, EXCEPTION_OWNER_ASSIGN_ROLES);
      assertNoBayFields(req.body);
      const key = requireIdempotencyKey(req);
      const route = 'POST /v1/exceptions/:exceptionId/owner';
      const target = req.params.exceptionId;
      const replay = await beginIdempotentOrConflict(db, {
        actorId: actor.actorId,
        route,
        target,
        key,
        requestBody: req.body,
      });
      if (replay) return reply.status(replay.status).send(replay.body);
      const body = await exceptionsApi.assignExceptionOwner(db, actor, req.params.exceptionId, req.body);
      const done = await completeIdempotentOrReplay(db, {
        actorId: actor.actorId,
        route,
        target,
        key,
        requestBody: req.body,
        status: 200,
        body,
      });
      return reply.status(done.status).send(done.body);
    },
  );

  app.post<{ Params: { exceptionId: string } }>(
    '/v1/exceptions/:exceptionId/resolve',
    async (req, reply) => {
      const actor = await resolveActor(db, req);
      requireRole(actor, EXCEPTION_RESOLVE_ROLES);
      assertNoBayFields(req.body);
      const key = requireIdempotencyKey(req);
      const route = 'POST /v1/exceptions/:exceptionId/resolve';
      const target = req.params.exceptionId;
      const replay = await beginIdempotentOrConflict(db, {
        actorId: actor.actorId,
        route,
        target,
        key,
        requestBody: req.body,
      });
      if (replay) return reply.status(replay.status).send(replay.body);
      const body = await exceptionsApi.resolveException(db, actor, req.params.exceptionId, req.body);
      const done = await completeIdempotentOrReplay(db, {
        actorId: actor.actorId,
        route,
        target,
        key,
        requestBody: req.body,
        status: 200,
        body,
      });
      return reply.status(done.status).send(done.body);
    },
  );

  app.get<{ Querystring: Record<string, unknown> }>('/v1/audit-events', async (req) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, AUDIT_READ_ROLES);
    return exceptionsApi.listAuditEvents(db, actor, req.query ?? {});
  });

  app.post('/v1/memberships', async (req, reply) => {
    const actor = await resolveActor(db, req);
    requireRole(actor, MEMBERSHIP_WRITE_ROLES);
    assertNoBayFields(req.body);
    const key = requireIdempotencyKey(req);
    const route = 'POST /v1/memberships';
    const target = actor.schoolId;
    const replay = await beginIdempotentOrConflict(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
    });
    if (replay) return reply.status(replay.status).send(replay.body);
    const result = await exceptionsApi.assignMembership(db, actor, req.body);
    const done = await completeIdempotentOrReplay(db, {
      actorId: actor.actorId,
      route,
      target,
      key,
      requestBody: req.body,
      status: result.status,
      body: result.body,
    });
    return reply.status(done.status).send(done.body);
  });

  // ----- P2-010 / SEC-014: public claim resolve + presentation mint/renew (no staff Bearer) -----
  // Claim token in path is the credential. Do not put student PII in URLs. Hash-only storage.
  // P2-012: rate-limit by claimToken hash + client IP; mint/renew require approve-access.

  function enforceClaimsRateLimit(req: { ip: string; params: { claimToken: string } }): void {
    const decision = claimsRateLimiter.check(req.params.claimToken, req.ip);
    if (!decision.ok) {
      throw new ApiError(
        429,
        'RATE_LIMITED',
        `Too many requests for this claim route (limited by ${decision.limitedBy}); retry later`,
        { 'Retry-After': String(decision.retryAfterSec) },
      );
    }
  }

  app.get<{ Params: { claimToken: string } }>(
    '/v1/claims/:claimToken',
    async (req) => {
      enforceClaimsRateLimit(req);
      // Public / lightly gated: possession of opaque claim token only.
      return claimPresentation.resolveClaim(db, req.params.claimToken);
    },
  );

  app.post<{ Params: { claimToken: string } }>(
    '/v1/claims/:claimToken/approve-access',
    async (req) => {
      enforceClaimsRateLimit(req);
      return claimPresentation.approveAccess(db, req.params.claimToken);
    },
  );

  app.post<{
    Params: { claimToken: string };
    Body: { previousOpaque?: string | null };
  }>('/v1/claims/:claimToken/presentations', async (req) => {
    enforceClaimsRateLimit(req);
    const previous =
      req.body && typeof req.body === 'object'
        ? (req.body as { previousOpaque?: string | null }).previousOpaque
        : null;
    return claimPresentation.mintOrRenewPresentation(
      db,
      req.params.claimToken,
      previous ?? null,
    );
  });

  app.post<{
    Params: { claimToken: string };
    Body: { previousOpaque?: string | null };
  }>('/v1/claims/:claimToken/presentations/renew', async (req) => {
    enforceClaimsRateLimit(req);
    const previous =
      req.body && typeof req.body === 'object'
        ? (req.body as { previousOpaque?: string | null }).previousOpaque
        : null;
    return claimPresentation.mintOrRenewPresentation(
      db,
      req.params.claimToken,
      previous ?? null,
    );
  });

}
