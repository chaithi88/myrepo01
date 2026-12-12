import {randomUUID} from 'node:crypto';
/**
 * TASK-W1-023 / SEC-001 — Negative API role gates.
 * Proves classroom_staff cannot handoff/verify; RCC cannot verify;
 * classroom cannot session/visit/batch mutations; school scope unchanged.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';
import { authHeaders } from './helpers/authHeaders.js';
import { terminalizeSessionDismissals } from './helpers/startProvisionedRows.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

let db: DbClient;
let app: FastifyInstance;

function headers(actorId: string, schoolId: string, idem?: string) {
  return authHeaders(actorId, schoolId, idem);
}

async function inject(
  method: string,
  url: string,
  opts: { actorId: string; schoolId: string; idem?: string; body?: unknown },
) {
  return app.inject({
    method,
    url,
    headers: headers(opts.actorId, opts.schoolId, opts.idem),
    payload: opts.body as object | undefined,
  });
}

async function openSession(schoolDate: string, idemPrefix: string, mode: 'STANDARD' | 'ENHANCED_SECURITY' = 'STANDARD') {
  const create = await inject('POST', '/v1/sessions', {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-create`,
    body: {
      schoolId: IDS.schoolOak,
      schoolDate,
      mode,
      policyRevision: 1,
    },
  });
  assert.equal(create.statusCode, 201, create.body);
  const sessionId = create.json().sessionId as string;
  const start = await inject('POST', `/v1/sessions/${sessionId}/start`, {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-start`,
    body: { expectedVersion: 1 },
  });
  assert.equal(start.statusCode, 200, start.body);
  return sessionId;
}

async function stageDismissal(sessionId: string, studentId: string, idemPrefix: string) {
  const visitRes = await inject('POST', '/v1/visits', {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-visit`,
    body: {
      sessionId,
      laneId: 'lane-1',
      vehicleId: IDS.vehicleOak,
      studentIds: [studentId],
      queueImmediately: true,
    },
  });
  assert.equal(visitRes.statusCode, 201, visitRes.body);
  const visitId = visitRes.json().visitId as string;
  const batchRes = await inject('POST', '/v1/batches', {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-batch`,
    body: { sessionId, laneId: 'lane-1', visitIds: [visitId] },
  });
  assert.equal(batchRes.statusCode, 201, batchRes.body);
  const batchId = batchRes.json().batchId as string;
  await inject('POST', `/v1/batches/${batchId}/lock`, {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-lock`,
    body: { expectedVersion: 1, physicalOrderConfirmed: true },
  });
  const stage = await inject('POST', `/v1/batches/${batchId}/stage`, {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-stage`,
    body: { expectedVersion: 2, studentIds: [studentId] },
  });
  assert.equal(stage.statusCode, 200, stage.body);
  return {
    visitId,
    batchId,
    dismissalId: stage.json().dismissals[0].dismissalId as string,
    dismissalVersion: stage.json().dismissals[0].version as number,
  };
}

before(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
});

describe('TASK-W1-023 / SEC-001 role gates', () => {
  it('seed roles: admin / verifier / classroom / rcc+pickup distinct', async () => {
    const admin = await inject('GET', '/v1/me', {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
    });
    assert.equal(admin.statusCode, 200);
    assert.deepEqual(admin.json().memberships[0].roles, ['school_admin']);

    const verifier = await inject('GET', '/v1/me', {
      actorId: IDS.userOakVerifier,
      schoolId: IDS.schoolOak,
    });
    assert.equal(verifier.statusCode, 200);
    assert.deepEqual(verifier.json().memberships[0].roles, ['enhanced_verifier']);

    const teacher = await inject('GET', '/v1/me', {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
    });
    assert.deepEqual(teacher.json().memberships[0].roles, ['classroom_staff']);

    const rcc = await inject('GET', '/v1/me', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.ok(rcc.json().memberships[0].roles.includes('rcc_operator'));
    assert.ok(rcc.json().memberships[0].roles.includes('pickup_staff'));
    assert.ok(!rcc.json().memberships[0].roles.includes('enhanced_verifier'));
  });

  it('classroom_staff denied session create (403 ROLE_DENIED)', async () => {
    const res = await inject('POST', '/v1/sessions', {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'w023-class-sess',
      body: {
        schoolId: IDS.schoolOak,
        schoolDate: schoolDateOffset(1),
        mode: 'STANDARD',
        policyRevision: 1,
      },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().code, 'ROLE_DENIED');
  });

  it('classroom_staff denied visit create / batch lock', async () => {
    const sessionId = await openSession(schoolDateOffset(2), 'w023-class-ops');
    const visit = await inject('POST', '/v1/visits', {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'w023-class-visit',
      body: {
        sessionId,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [IDS.studentAlice],
      },
    });
    assert.equal(visit.statusCode, 403);
    assert.equal(visit.json().code, 'ROLE_DENIED');

    // RCC creates resources; classroom cannot lock
    const okVisit = await inject('POST', '/v1/visits', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w023-class-visit-ok',
      body: {
        sessionId,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [IDS.studentAlice],
        queueImmediately: true,
      },
    });
    const batch = await inject('POST', '/v1/batches', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w023-class-batch',
      body: { sessionId, laneId: 'lane-1', visitIds: [okVisit.json().visitId] },
    });
    const lock = await inject('POST', `/v1/batches/${batch.json().batchId}/lock`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'w023-class-lock',
      body: { expectedVersion: 1, physicalOrderConfirmed: true },
    });
    assert.equal(lock.statusCode, 403);
    assert.equal(lock.json().code, 'ROLE_DENIED');
  });

  it('classroom_staff denied handoff and confirm-physical-handoff', async () => {
    const sessionId = await openSession(schoolDateOffset(3), 'w023-class-hand');
    const staged = await stageDismissal(sessionId, IDS.studentAlice, 'w023-class-hand');
    await inject('POST', `/v1/dismissals/${staged.dismissalId}/acknowledge-staging`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'w023-class-hand-ack',
      body: { expectedVersion: staged.dismissalVersion },
    });
    await inject('POST', `/v1/dismissals/${staged.dismissalId}/ready`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'w023-class-hand-ready',
      body: { expectedVersion: staged.dismissalVersion + 1 },
    });

    const handoff = await inject('POST', `/v1/dismissals/${staged.dismissalId}/handoff`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'w023-class-hand-deny',
      body: { expectedVersion: staged.dismissalVersion + 2, visitId: staged.visitId },
    });
    assert.equal(handoff.statusCode, 403);
    assert.equal(handoff.json().code, 'ROLE_DENIED');

    const physical = await inject(
      'POST',
      `/v1/dismissals/${staged.dismissalId}/confirm-physical-handoff`,
      {
        actorId: IDS.userOakTeacher,
        schoolId: IDS.schoolOak,
        idem: 'w023-class-phys-deny',
        body: { expectedVersion: staged.dismissalVersion + 2, releaseCommitId: '00000000-0000-4000-8000-000000000001' },
      },
    );
    assert.equal(physical.statusCode, 403);
    assert.equal(physical.json().code, 'ROLE_DENIED');
  });

  it('classroom_staff and rcc_operator denied Enhanced verification write', async () => {
    const sessionId = await openSession(schoolDateOffset(4), 'w023-ver', 'ENHANCED_SECURITY');
    const visitRes = await inject('POST', '/v1/visits', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w023-ver-visit',
      body: {
        sessionId,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [IDS.studentBob],
      },
    });
    assert.equal(visitRes.statusCode, 201, visitRes.body);
    const visitId = visitRes.json().visitId as string;
    const body = {
      driverPersonId: 'driver-alice-parent',
      approvedMethod: 'staff_visual_id',
      authorizationRevision: 1,
    };

    const classDenied = await inject('POST', `/v1/visits/${visitId}/driver-verifications`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'w023-ver-class',
      body,
    });
    assert.equal(classDenied.statusCode, 403);
    assert.equal(classDenied.json().code, 'ROLE_DENIED');

    const rccDenied = await inject('POST', `/v1/visits/${visitId}/driver-verifications`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w023-ver-rcc',
      body,
    });
    assert.equal(rccDenied.statusCode, 403);
    assert.equal(rccDenied.json().code, 'ROLE_DENIED');

    // Valid observation identity for the positive control; denied-role probes above stay unchanged.
    const pc=db.driver==='sqljs'?'permissions_json':'permissions';
    await db.run(`INSERT INTO guardian_student_relationship(id,tenant_id,school_id,guardian_user_id,student_id,source,${pc},effective_from) VALUES (?,?,?,?,?,'school_roster',?,'2026-01-01T00:00:00.000Z')`,[randomUUID(),IDS.tenant,IDS.schoolOak,IDS.userOakGuardianAvery,IDS.studentBob,db.driver==='sqljs'?JSON.stringify(['view_today','create_delegation']):['view_today','create_delegation']]);
    await db.run(`INSERT INTO visit_party(id,tenant_id,school_id,visit_id,student_id,guardian_user_id,actor_id) VALUES (?,?,?,?,?,?,?)`,[randomUUID(),IDS.tenant,IDS.schoolOak,visitId,IDS.studentBob,IDS.userOakGuardianAvery,IDS.userOakVerifier]);
    const ok = await inject('POST', `/v1/visits/${visitId}/driver-verifications`, {
      actorId: IDS.userOakVerifier,
      schoolId: IDS.schoolOak,
      idem: 'w023-ver-ok',
      body: {...body,driverPersonId:IDS.userOakGuardianAvery},
    });
    assert.equal(ok.statusCode, 201, ok.body);
  });

  it('school_admin can create/start/close; classroom cannot close', async () => {
    const create = await inject('POST', '/v1/sessions', {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'w023-admin-create',
      body: {
        schoolId: IDS.schoolOak,
        schoolDate: schoolDateOffset(5),
        mode: 'STANDARD',
        policyRevision: 1,
      },
    });
    assert.equal(create.statusCode, 201, create.body);
    const sessionId = create.json().sessionId as string;
    const start = await inject('POST', `/v1/sessions/${sessionId}/start`, {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'w023-admin-start',
      body: { expectedVersion: 1 },
    });
    assert.equal(start.statusCode, 200, start.body);
    // P2-131b: start provisions expected rows; this test is the close role gate, not roster completeness.
    await terminalizeSessionDismissals(db, sessionId);

    const classClose = await inject('POST', `/v1/sessions/${sessionId}/close`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'w023-class-close',
      body: { expectedVersion: 2 },
    });
    assert.equal(classClose.statusCode, 403);
    assert.equal(classClose.json().code, 'ROLE_DENIED');

    const close = await inject('POST', `/v1/sessions/${sessionId}/close`, {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'w023-admin-close',
      // P2-042 / P2-041 A2 close body. Empty session: nothing to acknowledge.
      body: {
        expectedVersion: 2,
        reconciliationReportId: '0f0f0f0f-0000-4000-8000-000000000023',
        unresolvedCaseAcknowledgements: [],
      },
    });
    assert.equal(close.statusCode, 200, close.body);
    assert.equal(close.json().session.status, 'closed');
  });

  it('classroom can ack/ready; RCC cannot ack staging', async () => {
    const sessionId = await openSession(schoolDateOffset(6), 'w023-ack');
    const staged = await stageDismissal(sessionId, IDS.studentAlice, 'w023-ack');
    const rccAck = await inject('POST', `/v1/dismissals/${staged.dismissalId}/acknowledge-staging`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w023-rcc-ack',
      body: { expectedVersion: staged.dismissalVersion },
    });
    assert.equal(rccAck.statusCode, 403);
    assert.equal(rccAck.json().code, 'ROLE_DENIED');

    const ack = await inject('POST', `/v1/dismissals/${staged.dismissalId}/acknowledge-staging`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'w023-teacher-ack',
      body: { expectedVersion: staged.dismissalVersion },
    });
    assert.equal(ack.statusCode, 200, ack.body);
  });

  it('cross-school denial still fires before/alongside role checks', async () => {
    const res = await inject('POST', '/v1/sessions', {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolPine,
      idem: 'w023-xschool',
      body: {
        schoolId: IDS.schoolPine,
        schoolDate: schoolDateOffset(7),
        mode: 'STANDARD',
        policyRevision: 1,
      },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().code, 'CROSS_SCHOOL_DENIED');
  });

  it('classroom denied dismissal hold/retain', async () => {
    const sessionId = await openSession(schoolDateOffset(8), 'w023-hold');
    const staged = await stageDismissal(sessionId, IDS.studentBob, 'w023-hold');
    const hold = await inject('POST', `/v1/dismissals/${staged.dismissalId}/hold`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'w023-class-hold',
      body: { expectedVersion: staged.dismissalVersion, reason: 'nope' },
    });
    assert.equal(hold.statusCode, 403);
    assert.equal(hold.json().code, 'ROLE_DENIED');

    const retain = await inject('POST', `/v1/dismissals/${staged.dismissalId}/retain`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'w023-class-retain',
      body: {
        expectedVersion: staged.dismissalVersion,
        reason: 'nope',
        responsibleStaffId: IDS.userOakTeacher,
        safeDisposition: 'office_supervised',
      },
    });
    assert.equal(retain.statusCode, 403);
    assert.equal(retain.json().code, 'ROLE_DENIED');
  });
});
