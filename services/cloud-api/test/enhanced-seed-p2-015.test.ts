/**
 * TASK-P2-015 — Enhanced seed: Jordan ready for physical-after-consume.
 * Synthetic Oakridge only. No G1. No live SMS/actuation.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';
import { authHeaders } from './helpers/authHeaders.js';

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

before(async () => {
  db = await openCloudDb({
    filePath: null,
    seed: seedSyntheticFixture,
  });
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
});

describe('P2-015 Enhanced seed post-consume / pre-physical readiness', () => {
  it('seed has Jordan ready_for_pickup on Enhanced visit with authz + verification', async () => {
    const dismissal = await db.get<{
      id: string;
      state: string;
      visit_id: string;
      session_id: string;
      release_commit_id: string | null;
      version: number;
    }>(`SELECT * FROM student_dismissal WHERE id = ?`, [IDS.dismissalJordanEnhanced]);
    assert.ok(dismissal);
    assert.equal(dismissal.state, 'ready_for_pickup');
    assert.equal(String(dismissal.visit_id), IDS.visitOakEnhanced);
    assert.equal(String(dismissal.session_id), IDS.sessionOakEnhanced);
    assert.equal(dismissal.release_commit_id, null);

    const grant = await db.get<{ state: string; consumption_release_commit_id: string | null }>(
      `SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`,
      [IDS.delegationJordanActive],
    );
    assert.equal(grant?.state, 'active');
    assert.equal(grant?.consumption_release_commit_id, null);

    const driver = await db.get<{ id: string }>(
      `SELECT id FROM authorized_driver WHERE id = ? AND student_id = ? AND status = 'active'`,
      [IDS.driverJordan, IDS.studentJordan],
    );
    assert.ok(driver);

    const ver = await db.get<{ id: string }>(
      `SELECT id FROM driver_verification WHERE id = ? AND visit_id = ?`,
      [IDS.verificationJordanEnhanced, IDS.visitOakEnhanced],
    );
    assert.ok(ver);

    const listed = await inject('GET', `/v1/dismissals?sessionId=${IDS.sessionOakEnhanced}`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(listed.statusCode, 200, listed.body);
    const jordan = listed.json().dismissals.find(
      (d: { dismissalId: string }) => d.dismissalId === IDS.dismissalJordanEnhanced,
    );
    assert.ok(jordan);
    assert.equal(jordan.state, 'ready_for_pickup');
    assert.equal(jordan.visitId, IDS.visitOakEnhanced);
    assert.equal(jordan.studentId, IDS.studentJordan);

    // Wall-clock regression guard: seeded claim must resolve eligible (not expired/wrong-window).
    const claim = await app.inject({
      method: 'GET',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}`,
    });
    assert.equal(claim.statusCode, 200, claim.body);
    assert.equal(claim.json().outcome, 'eligible');
  });

  it('reserve→commit then handoff → confirm-physical reaches handed_over', async () => {
    // P2-059c: visit_party required (fail-closed without prior QR validate).
    await db.run(
      `INSERT INTO visit_party
        (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      [
        randomUUID(),
        IDS.tenant,
        IDS.schoolOak,
        IDS.visitOakEnhanced,
        IDS.studentJordan,
        IDS.delegationJordanActive,
        new Date().toISOString(),
        IDS.userOakVerifier,
      ],
    );
    const reserve = await inject(
      'POST',
      `/v1/delegations/${IDS.delegationJordanActive}/reserve-release`,
      {
        actorId: IDS.userOakRcc,
        schoolId: IDS.schoolOak,
        idem: 'p2-015-reserve',
        body: {
          studentId: IDS.studentJordan,
          sessionId: IDS.sessionOakEnhanced,
          visitId: IDS.visitOakEnhanced,
          authorizationRevision: 1,
          edgeEpoch: 1,
        },
      },
    );
    assert.equal(reserve.statusCode, 200, reserve.body);
    const reservationId = reserve.json().reservationId;
    assert.ok(reservationId);
    assert.equal(reserve.json().releaseCommitId, null);

    const commit = await inject(
      'POST',
      `/v1/delegations/${IDS.delegationJordanActive}/commit-consumption`,
      {
        actorId: IDS.userOakRcc,
        schoolId: IDS.schoolOak,
        idem: 'p2-015-reserve',
        body: { reservationId },
      },
    );
    assert.equal(commit.statusCode, 200, commit.body);
    assert.ok(commit.json().releaseCommitId);
    assert.equal(commit.json().delegationState, 'consumed');

    // Consume ≠ physical: dismissal still ready; staff authorize then confirm.
    const beforeAuth = await inject('GET', `/v1/dismissals?sessionId=${IDS.sessionOakEnhanced}`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    const ready = beforeAuth
      .json()
      .dismissals.find((d: { dismissalId: string }) => d.dismissalId === IDS.dismissalJordanEnhanced);
    assert.equal(ready.state, 'ready_for_pickup');
    assert.equal(ready.version, 1);

    // P2-101 NF-10: the seeded verification predates the recorded party → no longer accepted.
    const stale = await inject('POST', `/v1/dismissals/${IDS.dismissalJordanEnhanced}/handoff`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'p2-015-handoff-stale-verification',
      body: {
        expectedVersion: ready.version,
        visitId: IDS.visitOakEnhanced,
        verificationId: IDS.verificationJordanEnhanced,
      },
    });
    assert.equal(stale.statusCode, 403, stale.body);
    assert.equal(stale.json().code, 'DRIVER_VERIFICATION_REQUIRED');

    // Verifier re-verifies the driver for the committed party (as teacher-web does after QR validate).
    const ver = await inject('POST', `/v1/visits/${IDS.visitOakEnhanced}/driver-verifications`, {
      actorId: IDS.userOakVerifier,
      schoolId: IDS.schoolOak,
      idem: 'p2-015-verify-after-party',
      body: { driverPersonId: IDS.delegationJordanActive, approvedMethod: 'staff_visual_id', authorizationRevision: 1 },
    });
    assert.equal(ver.statusCode, 201, ver.body);

    const handoff = await inject('POST', `/v1/dismissals/${IDS.dismissalJordanEnhanced}/handoff`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'p2-015-handoff-auth',
      body: {
        expectedVersion: ready.version,
        visitId: IDS.visitOakEnhanced,
        verificationId: ver.json().verificationId,
      },
    });
    assert.equal(handoff.statusCode, 200, handoff.body);
    assert.equal(handoff.json().state, 'release_authorized');
    assert.ok(handoff.json().releaseCommitId);

    const physical = await inject(
      'POST',
      `/v1/dismissals/${IDS.dismissalJordanEnhanced}/confirm-physical-handoff`,
      {
        actorId: IDS.userOakRcc,
        schoolId: IDS.schoolOak,
        idem: 'p2-015-handoff-phys',
        body: {
          expectedVersion: handoff.json().version,
          releaseCommitId: handoff.json().releaseCommitId,
        },
      },
    );
    assert.equal(physical.statusCode, 200, physical.body);
    assert.equal(physical.json().state, 'handed_over');
  });
});
