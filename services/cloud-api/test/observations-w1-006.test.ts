import {randomUUID} from 'node:crypto';
/**
 * TASK-W1-006: Edge-shaped observation ingest + Enhanced verification write.
 * SIMULATED only. Does not expand RG-011.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { loadFixtureObservations } from '../src/util/fixtureReplay.js';
import type { FastifyInstance } from 'fastify';
import { authHeaders } from './helpers/authHeaders.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

let db: DbClient;
let app: FastifyInstance;

function headers(actorId: string, schoolId: string, idem?: string, sessionId?: string) {
  const extra = sessionId ? { 'x-session-id': sessionId } : undefined;
  return authHeaders(actorId, schoolId, idem, extra);
}

async function inject(
  method: string,
  url: string,
  opts: {
    actorId: string;
    schoolId: string;
    idem?: string;
    sessionId?: string;
    body?: unknown;
  },
) {
  return app.inject({
    method,
    url,
    headers: headers(opts.actorId, opts.schoolId, opts.idem, opts.sessionId),
    payload: opts.body as object | undefined,
  });
}

async function startStandardSession(schoolDate: string, idemPrefix: string) {
  const create = await inject('POST', '/v1/sessions', {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-create`,
    body: {
      schoolId: IDS.schoolOak,
      schoolDate,
      mode: 'STANDARD',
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

before(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
});

describe('W1-006 observation ingest + Enhanced verification (SIMULATED)', () => {
  it('Edge-shaped LPR observation matches seeded plate → persisted + visit detected', async () => {
    const sessionId = await startStandardSession(schoolDateOffset(1), 'w106-match');
    const res = await inject('POST', '/v1/observations', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w106-obs-match',
      body: {
        // session via X-Session-Id (Edge host supply path)
        deviceId: 'sim-lpr-p1p2',
        deviceSequence: 100,
        observedAt: `${schoolDateOffset(1)}T21:00:00.000Z`,
        receivedAt: `${schoolDateOffset(1)}T21:00:00.050Z`,
        laneId: 'L1',
        observationType: 'lpr',
        plateNormalized: 'SYN001',
        plateJurisdiction: 'TX',
        quality: 0.95,
        evidencePointer: 'sim://lpr/sim-lpr-p1p2/SYN001',
        simulationMode: true,
      },
      sessionId,
    });
    assert.equal(res.statusCode, 202, res.body);
    const body = res.json();
    assert.equal(body.duplicate, false);
    assert.equal(body.simulationMode, true);
    assert.equal(body.label, 'SIMULATED');
    assert.equal(body.autoAuthorize, false);
    assert.equal(body.associationConflict, false);
    assert.equal(body.matchedVehicleId, IDS.vehicleOak);
    assert.ok(body.visitId);
    assert.ok(body.receiptId);

    const row = await db.get<{
      plate_jurisdiction: string | null;
      simulation_mode: number;
      quality: number;
      evidence_pointer: string | null;
      visit_id: string | null;
    }>(`SELECT * FROM observation WHERE id = ?`, [body.receiptId]);
    assert.ok(row);
    assert.equal(row.plate_jurisdiction, 'TX');
    assert.equal(Number(row.simulation_mode), 1);
    assert.equal(Number(row.quality), 0.95);
    assert.equal(row.evidence_pointer, 'sim://lpr/sim-lpr-p1p2/SYN001');
    assert.equal(String(row.visit_id), body.visitId);

    const visit = await db.get<{ state: string; vehicle_id: string | null }>(
      `SELECT state, vehicle_id FROM vehicle_visit WHERE id = ?`,
      [body.visitId],
    );
    assert.equal(visit?.state, 'detected');
    assert.equal(String(visit?.vehicle_id), IDS.vehicleOak);
  });

  it('RFID credential match creates/links visit (not driver authorization)', async () => {
    const sessionId = await startStandardSession(schoolDateOffset(2), 'w106-rfid');
    const res = await inject('POST', '/v1/observations', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w106-obs-rfid',
      body: {
        sessionId,
        deviceId: 'sim-rfid-p1p2',
        deviceSequence: 200,
        observedAt: `${schoolDateOffset(2)}T21:00:00.000Z`,
        laneId: 'L1',
        observationType: 'rfid',
        credentialRef: 'TAG-OAK-001',
        quality: 1,
        simulationMode: true,
        evidencePointer: 'sim://rfid/sim-rfid-p1p2/TAG-OAK-001',
      },
    });
    assert.equal(res.statusCode, 202, res.body);
    assert.equal(res.json().matchedVehicleId, IDS.vehicleOak);
    assert.equal(res.json().autoAuthorize, false);
    assert.ok(res.json().visitId);
  });

  it('duplicate deviceId+deviceSequence returns duplicate:true same receipt', async () => {
    const sessionId = await startStandardSession(schoolDateOffset(3), 'w106-dup');
    const payload = {
      sessionId,
      deviceId: 'sim-lpr-p1p2',
      deviceSequence: 42,
      observedAt: `${schoolDateOffset(3)}T21:00:00.000Z`,
      laneId: 'L1',
      observationType: 'lpr',
      plateNormalized: 'SYN001',
      plateJurisdiction: 'TX',
      quality: 0.9,
      simulationMode: true,
    };
    const a = await inject('POST', '/v1/observations', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w106-dup-a',
      body: payload,
    });
    const b = await inject('POST', '/v1/observations', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w106-dup-b',
      body: payload,
    });
    assert.equal(a.statusCode, 202);
    assert.equal(b.statusCode, 202);
    assert.equal(a.json().duplicate, false);
    assert.equal(b.json().duplicate, true);
    assert.equal(a.json().receiptId, b.json().receiptId);
    assert.equal(a.json().visitId, b.json().visitId);
  });

  it('cross-school denial on observation ingest', async () => {
    const sessionId = await startStandardSession(schoolDateOffset(4), 'w106-xschool');
    const res = await inject('POST', '/v1/observations', {
      actorId: IDS.userPineRcc,
      schoolId: IDS.schoolPine,
      idem: 'w106-xschool-obs',
      body: {
        sessionId, // Oak session id — Pine actor must not access
        deviceId: 'sim-lpr-p1p2',
        deviceSequence: 1,
        observedAt: `${schoolDateOffset(4)}T21:00:00.000Z`,
        laneId: 'L1',
        observationType: 'lpr',
        plateNormalized: 'SYN001',
        simulationMode: true,
      },
    });
    assert.equal(res.statusCode, 404);
    assert.equal(res.json().code, 'SESSION_NOT_FOUND');
  });

  it('replays Edge duplicate-reads fixture through batch ingest (SIMULATED)', async () => {
    const sessionId = await startStandardSession(schoolDateOffset(5), 'w106-fixture-dup');
    const observations = loadFixtureObservations('duplicate-reads.json', sessionId);
    assert.ok(observations.length >= 4);
    const res = await inject('POST', '/v1/observations/batch', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w106-batch-dup',
      body: { sessionId, observations },
    });
    assert.equal(res.statusCode, 202, res.body);
    assert.equal(res.json().label, 'SIMULATED');
    const results = res.json().results as Array<{ duplicate: boolean }>;
    assert.equal(results.length, observations.length);
    // Last RFID event reuses deviceSequence 10 on same device → duplicate
    const dupCount = results.filter((r) => r.duplicate).length;
    assert.ok(dupCount >= 1, `expected at least one duplicate receipt, got ${dupCount}`);
    const accepted = results.filter((r) => !r.duplicate).length;
    assert.ok(accepted >= 2);
  });

  it('identification-conflict fixture: mismatch flagged, never auto-authorizes release', async () => {
    const sessionId = await startStandardSession(schoolDateOffset(6), 'w106-conflict');
    const observations = loadFixtureObservations('identification-conflict.json', sessionId);
    const res = await inject('POST', '/v1/observations/batch', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w106-batch-conflict',
      body: { sessionId, observations },
    });
    assert.equal(res.statusCode, 202, res.body);
    const results = res.json().results as Array<{
      associationConflict: boolean;
      autoAuthorize: boolean;
      visitId: string | null;
    }>;
    const conflicted = results.filter((r) => r.associationConflict);
    assert.ok(conflicted.length >= 1, 'expected associationConflict on mismatch');
    for (const r of results) {
      assert.equal(r.autoAuthorize, false);
    }

    // No release_commit may appear from observation alone
    const releases = await db.all<{ c: number }>(
      `SELECT COUNT(*) AS c FROM student_dismissal
       WHERE session_id = ? AND release_commit_id IS NOT NULL`,
      [sessionId],
    );
    assert.equal(Number(releases[0]?.c ?? 0), 0);

    // Visit linked to conflict stays needs_resolution (not treated as authorized)
    const visitIds = [...new Set(results.map((r) => r.visitId).filter(Boolean))];
    for (const vid of visitIds) {
      const visit = await db.get<{ state: string }>(`SELECT state FROM vehicle_visit WHERE id = ?`, [vid]);
      assert.ok(visit);
      assert.notEqual(visit.state, 'exited');
      // Conflict path forces human resolution
      if (conflicted.some((c) => c.visitId === vid)) {
        assert.equal(visit.state, 'needs_resolution');
      }
    }
  });

  it('Enhanced verification write passes the verification gate (handoff then needs a commit, P2-086); Standard rejects verification write', async () => {
    // Standard session rejects verification write
    const stdSession = await startStandardSession(schoolDateOffset(7), 'w106-ver-std');
    const stdVisit = await inject('POST', '/v1/visits', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w106-ver-std-visit',
      body: {
        sessionId: stdSession,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [IDS.studentAlice],
      },
    });
    assert.equal(stdVisit.statusCode, 201, stdVisit.body);
    const denied = await inject(
      'POST',
      `/v1/visits/${stdVisit.json().visitId}/driver-verifications`,
      {
        actorId: IDS.userOakVerifier,
        schoolId: IDS.schoolOak,
        idem: 'w106-ver-std-denied',
        body: {
          driverPersonId: 'driver-alice-parent',
          approvedMethod: 'staff_visual_id',
          authorizationRevision: 1,
        },
      },
    );
    assert.equal(denied.statusCode, 403);
    assert.equal(denied.json().code, 'ENHANCED_ONLY');

    // Enhanced session: write verification then handoff succeeds
    const create = await inject('POST', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w106-ver-enh-create',
      body: {
        schoolId: IDS.schoolOak,
        schoolDate: schoolDateOffset(8),
        mode: 'ENHANCED_SECURITY',
        policyRevision: 1,
      },
    });
    const sessionId = create.json().sessionId as string;
    await inject('POST', `/v1/sessions/${sessionId}/start`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w106-ver-enh-start',
      body: { expectedVersion: 1 },
    });
    const visitRes = await inject('POST', '/v1/visits', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w106-ver-enh-visit',
      body: {
        sessionId,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [IDS.studentAlice],
      },
    });
    assert.equal(visitRes.statusCode, 201, visitRes.body);
    const visitId = visitRes.json().visitId as string;

    // NF-14: the positive observation/verification probe needs a real recorded pickup person.
    const pc=db.driver==='sqljs'?'permissions_json':'permissions';
    await db.run(`INSERT INTO guardian_student_relationship(id,tenant_id,school_id,guardian_user_id,student_id,source,${pc},effective_from) VALUES (?,?,?,?,?,'school_roster',?,'2026-01-01T00:00:00.000Z' /* KEEP: relationship effective_from, not a session schoolDate */)`,[randomUUID(),IDS.tenant,IDS.schoolOak,IDS.userOakGuardianAvery,IDS.studentAlice,db.driver==='sqljs'?JSON.stringify(['view_today','create_delegation']):['view_today','create_delegation']]);
    const arrival=await inject('POST',`/v1/visits/${visitId}/guardian-arrival`,{actorId:IDS.userOakVerifier,schoolId:IDS.schoolOak,idem:'w106-record-person',body:{studentId:IDS.studentAlice,guardianUserId:IDS.userOakGuardianAvery}});
    assert.equal(arrival.statusCode,200,arrival.body);
    const ver = await inject('POST', `/v1/visits/${visitId}/driver-verifications`, {
      actorId: IDS.userOakVerifier,
      schoolId: IDS.schoolOak,
      idem: 'w106-ver-enh-write',
      body: {
        driverPersonId: IDS.userOakGuardianAvery,
        approvedMethod: 'staff_visual_id',
        authorizationRevision: 1,
        evidenceReference: 'sim://verifier/note-1',
      },
    });
    assert.equal(ver.statusCode, 201, ver.body);
    assert.ok(ver.json().verificationId);
    assert.equal(ver.json().inferredFromObservation, false);

    const batchRes = await inject('POST', '/v1/batches', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w106-ver-enh-batch',
      body: { sessionId, laneId: 'lane-1', visitIds: [visitId] },
    });
    await inject('POST', `/v1/batches/${batchRes.json().batchId}/lock`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w106-ver-enh-lock',
      body: { expectedVersion: 1, physicalOrderConfirmed: true },
    });
    const stage = await inject('POST', `/v1/batches/${batchRes.json().batchId}/stage`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w106-ver-enh-stage',
      body: { expectedVersion: 2, studentIds: [IDS.studentAlice] },
    });
    const dismissalId = stage.json().dismissals[0].dismissalId as string;
    await inject('POST', `/v1/dismissals/${dismissalId}/acknowledge-staging`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'w106-ver-enh-ack',
      body: { expectedVersion: 2 },
    });
    await inject('POST', `/v1/dismissals/${dismissalId}/ready`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'w106-ver-enh-ready',
      body: { expectedVersion: 3 },
    });
    const handoff = await inject('POST', `/v1/dismissals/${dismissalId}/handoff`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w106-ver-enh-handoff',
      body: {
        expectedVersion: 4,
        visitId,
        verificationId: ver.json().verificationId,
      },
    });
    // P2-086 (R-1): verification alone no longer enables an Enhanced handoff — a committed
    // reservation for this visit + student is required (spec 05:17 / 18:23). Fail closed, nothing written.
    assert.equal(handoff.statusCode, 403, handoff.body);
    assert.equal(handoff.json().code, 'AUTHORIZATION_INVALID');
  });

  it('sessionId required when neither body nor X-Session-Id present', async () => {
    const res = await inject('POST', '/v1/observations', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w106-nosession',
      body: {
        deviceId: 'sim-lpr-p1p2',
        deviceSequence: 999,
        observedAt: `${schoolDateOffset(1)}T21:00:00.000Z`,
        laneId: 'L1',
        observationType: 'lpr',
        plateNormalized: 'SYN001',
        simulationMode: true,
      },
    });
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().code, 'SESSION_REQUIRED');
  });
});
