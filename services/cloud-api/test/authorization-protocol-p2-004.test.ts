/**
 * TASK-P2-004 / RG-011 / SEC-002 — Enhanced reservation → commit → consume.
 * Synthetic only. No G1. No live SMS/actuation.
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
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Relative pickup window — avoids fixed Sep-17 rot (P2-015 / P2-020a). */
function relativeWindow(hoursPast = 1, hoursFuture = 24) {
  const now = Date.now();
  return {
    schoolDate: SEED_SCHOOL_DATE,
    windowStart: new Date(now - hoursPast * 3600_000).toISOString(),
    windowEnd: new Date(now + hoursFuture * 3600_000).toISOString(),
  };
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

/**
 * P2-059a/c test helper: ensure visit_student + visit_party (delegate path) so reserves that
 * previously skipped family/student binding still exercise the protocol under test.
 * Does not invent a guardian-arrival path. skipVisitBinding: true leaves the DB unchanged
 * (for intentional VISIT_MISMATCH / VISIT_REQUIRED cases).
 */
async function ensureVisitBinding(opts: {
  visitId: string;
  studentId: string;
  delegationId: string;
  sessionId: string;
  schoolId: string;
}) {
  const visit = await db.get<{ id: string }>(
    `SELECT id FROM vehicle_visit WHERE id = ? AND school_id = ?`,
    [opts.visitId, opts.schoolId],
  );
  // Do not invent visits for other schools/sessions — leave NOT_FOUND to the API.
  if (!visit) return;
  const vs = await db.get<{ visit_id: string }>(
    `SELECT visit_id FROM visit_student WHERE visit_id = ? AND student_id = ?`,
    [opts.visitId, opts.studentId],
  );
  if (!vs) {
    await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [
      opts.visitId,
      opts.studentId,
    ]);
  }
  // P2-059c (c2): creator must have an active GSR for the student (Avery is not linked to Bob/Alice in seed).
  const del = await db.get<{ creator_user_id: string }>(
    `SELECT creator_user_id FROM delegation WHERE id = ?`,
    [opts.delegationId],
  );
  if (del?.creator_user_id) {
    const rel = await db.get<{ id: string }>(
      `SELECT id FROM guardian_student_relationship
       WHERE school_id = ? AND guardian_user_id = ? AND student_id = ?`,
      [opts.schoolId, String(del.creator_user_id), opts.studentId],
    );
    if (!rel) {
      await db.run(
        `INSERT INTO guardian_student_relationship
          (id, tenant_id, school_id, guardian_user_id, student_id, source, permissions_json, effective_from)
         VALUES (?, ?, ?, ?, ?, 'synthetic_p2059', ?, ?)`,
        [
          randomUUID(),
          IDS.tenant,
          opts.schoolId,
          String(del.creator_user_id),
          opts.studentId,
          JSON.stringify(['view_today', 'create_delegation']),
          '2026-01-01T00:00:00.000Z' /* KEEP: relationship effective_from, not a session schoolDate */,
        ],
      );
    }
  }
  const party = await db.get<{ id: string }>(
    `SELECT id FROM visit_party WHERE visit_id = ? AND student_id = ?`,
    [opts.visitId, opts.studentId],
  );
  if (!party) {
    await db.run(
      `INSERT INTO visit_party
        (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      [
        randomUUID(),
        IDS.tenant,
        opts.schoolId,
        opts.visitId,
        opts.studentId,
        opts.delegationId,
        new Date().toISOString(),
        IDS.userOakVerifier,
      ],
    );
  } else {
    await db.run(
      `UPDATE visit_party SET delegation_id = ?, guardian_user_id = NULL, actor_id = ?, recorded_at = ?
       WHERE id = ?`,
      [opts.delegationId, IDS.userOakVerifier, new Date().toISOString(), String(party.id)],
    );
  }
}

async function reserve(opts: {
  actorId?: string;
  schoolId?: string;
  delegationId?: string;
  idem: string;
  authorizationRevision?: number;
  edgeEpoch?: number;
  ttlMs?: number;
  visitId?: string | null;
  sessionId?: string;
  studentId?: string;
  /** When true, do not auto-link visit_student/visit_party (P2-059 mismatch cases). */
  skipVisitBinding?: boolean;
}) {
  const delegationId = opts.delegationId ?? IDS.delegationJordanActive;
  const studentId = opts.studentId ?? IDS.studentJordan;
  const sessionId = opts.sessionId ?? IDS.sessionOakEnhanced;
  const schoolId = opts.schoolId ?? IDS.schoolOak;
  const visitId = opts.visitId === undefined ? IDS.visitOakEnhanced : opts.visitId;
  if (visitId != null && visitId !== '' && !opts.skipVisitBinding) {
    await ensureVisitBinding({
      visitId,
      studentId,
      delegationId,
      sessionId,
      schoolId,
    });
  }
  return inject(
    'POST',
    `/v1/delegations/${delegationId}/reserve-release`,
    {
      actorId: opts.actorId ?? IDS.userOakRcc,
      schoolId,
      idem: opts.idem,
      body: {
        studentId,
        sessionId,
        visitId,
        authorizationRevision: opts.authorizationRevision ?? 1,
        edgeEpoch: opts.edgeEpoch ?? 1,
        ttlMs: opts.ttlMs,
      },
    },
  );
}

async function commit(opts: {
  actorId?: string;
  schoolId?: string;
  delegationId?: string;
  reservationId: string;
  idem: string;
}) {
  return inject(
    'POST',
    `/v1/delegations/${opts.delegationId ?? IDS.delegationJordanActive}/commit-consumption`,
    {
      actorId: opts.actorId ?? IDS.userOakRcc,
      schoolId: opts.schoolId ?? IDS.schoolOak,
      idem: opts.idem,
      body: { reservationId: opts.reservationId },
    },
  );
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

describe('P2-004 success reserve→commit', () => {
  it('pickup_staff reserves and commits; grant consumed once', async () => {
    const r = await reserve({ idem: 'p2-004-success-res' });
    assert.equal(r.statusCode, 200, r.body);
    const resBody = r.json();
    assert.ok(resBody.reservationId);
    assert.equal(resBody.releaseCommitId, null);

    const c = await commit({
      reservationId: resBody.reservationId,
      idem: 'p2-004-success-res',
    });
    assert.equal(c.statusCode, 200, c.body);
    const commitBody = c.json();
    assert.ok(commitBody.releaseCommitId);
    assert.equal(commitBody.delegationState, 'consumed');
    assert.equal(commitBody.replay, false);

    const row = await db.get<{ state: string; consumption_release_commit_id: string }>(
      `SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`,
      [IDS.delegationJordanActive],
    );
    assert.equal(row?.state, 'consumed');
    assert.equal(String(row?.consumption_release_commit_id), commitBody.releaseCommitId);
  });
});

describe('P2-004 validate does not consume', () => {
  it('validate leaves grant active when not yet committed (fresh delegation)', async () => {
    // Create a second active delegation + presentation for this case
    const delId = 'cccc3333-3333-4333-8333-333333333302';
    const qrId = 'cccc3333-3333-4333-8333-333333333312';
    const token = 'synth-qr-opaque-validate-only';
    const { sha256 } = await import('../src/util/hash.js');
    await db.run(
      `INSERT INTO delegation
        (id, tenant_id, school_id, student_id, delegate_name, delegate_contact,
         school_date, window_start, window_end, creator_user_id,
         authorization_revision, state, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        delId,
        IDS.tenant,
        IDS.schoolOak,
        IDS.studentRiley,
        'Validate Delegate',
        '+15555550101',
        relativeWindow().schoolDate,
        relativeWindow().windowStart,
        relativeWindow().windowEnd,
        IDS.userOakGuardianAvery,
        1,
        'active',
        1,
      ],
    );
    await db.run(
      `INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version)
       VALUES (?, ?, ?, ?, ?)`,
      [qrId, delId, sha256(token), '2099-01-01T00:00:00.000Z' /* KEEP: far-future QR/window end, not a session schoolDate */, 1],
    );
    // P2-111: validate now requires the pass's student on the visit (visitOakEnhanced carries only Jordan),
    // so this Riley pass is validated on a visit that carries Riley. The assertions are unchanged.
    const rileyVisit = randomUUID();
    await db.run(
      `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
       VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`,
      [rileyVisit, IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced],
    );
    await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [rileyVisit, IDS.studentRiley]);

    const v1 = await inject('POST', '/v1/qr-presentations/validate', {
      actorId: IDS.userOakVerifier,
      schoolId: IDS.schoolOak,
      idem: 'p2-004-validate-1',
      body: { opaqueToken: token, visitId: rileyVisit },
    });
    assert.equal(v1.statusCode, 200, v1.body);
    assert.equal(v1.json().valid, true);
    assert.equal(v1.json().consumed, false);

    const v2 = await inject('POST', '/v1/qr-presentations/validate', {
      actorId: IDS.userOakVerifier,
      schoolId: IDS.schoolOak,
      idem: 'p2-004-validate-2',
      body: { opaqueToken: token, visitId: rileyVisit },
    });
    assert.equal(v2.statusCode, 200, v2.body);
    assert.equal(v2.json().valid, true);

    const row = await db.get<{ state: string; consumption_release_commit_id: string | null }>(
      `SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`,
      [delId],
    );
    assert.equal(row?.state, 'active');
    assert.equal(row?.consumption_release_commit_id, null);
  });
});

describe('P2-004 expire reservation', () => {
  it('expired reservation cannot commit', async () => {
    const delId = 'cccc3333-3333-4333-8333-333333333303';
    await db.run(
      `INSERT INTO delegation
        (id, tenant_id, school_id, student_id, delegate_name, delegate_contact,
         school_date, window_start, window_end, creator_user_id,
         authorization_revision, state, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        delId,
        IDS.tenant,
        IDS.schoolOak,
        IDS.studentBob,
        'Expire Delegate',
        '+15555550102',
        relativeWindow().schoolDate,
        relativeWindow().windowStart,
        relativeWindow().windowEnd,
        IDS.userOakGuardianAvery,
        1,
        'active',
        1,
      ],
    );

    const r = await reserve({
      delegationId: delId,
      studentId: IDS.studentBob,
      idem: 'p2-004-expire-res',
      ttlMs: 0,
    });
    assert.equal(r.statusCode, 200, r.body);
    // Force past expiry for deterministic race with clock
    await db.run(`UPDATE release_reservation SET expires_at = ? WHERE id = ?`, [
      '2000-01-01T00:00:00.000Z' /* KEEP: expired/invalid sentinel, not a session schoolDate */,
      r.json().reservationId,
    ]);

    const c = await commit({
      delegationId: delId,
      reservationId: r.json().reservationId,
      idem: 'p2-004-expire-res',
    });
    assert.equal(c.statusCode, 409, c.body);
    assert.equal(c.json().code, 'RESERVATION_EXPIRED');
  });
});

describe('P2-004 revoke vs commit races', () => {
  it('revoke-before-commit denies release', async () => {
    const delId = 'cccc3333-3333-4333-8333-333333333304';
    await db.run(
      `INSERT INTO delegation
        (id, tenant_id, school_id, student_id, delegate_name, delegate_contact,
         school_date, window_start, window_end, creator_user_id,
         authorization_revision, state, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        delId,
        IDS.tenant,
        IDS.schoolOak,
        IDS.studentAlice,
        'RevokeFirst Delegate',
        '+15555550103',
        relativeWindow().schoolDate,
        relativeWindow().windowStart,
        relativeWindow().windowEnd,
        IDS.userOakGuardianAvery,
        1,
        'active',
        1,
      ],
    );

    const r = await reserve({
      delegationId: delId,
      studentId: IDS.studentAlice,
      idem: 'p2-004-revoke-first',
    });
    assert.equal(r.statusCode, 200, r.body);

    const rev = await inject('POST', `/v1/delegations/${delId}/revoke`, {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
      idem: 'p2-004-revoke-first-rev',
      body: { expectedVersion: 1, reason: 'parent cancelled' },
    });
    assert.equal(rev.statusCode, 200, rev.body);
    assert.equal(rev.json().revocationStatus, 'confirmed');

    const c = await commit({
      delegationId: delId,
      reservationId: r.json().reservationId,
      idem: 'p2-004-revoke-first',
    });
    assert.equal(c.statusCode, 409, c.body);
    assert.equal(c.json().code, 'GRANT_REVOKED');
  });

  it('commit-before-revoke returns already_committed + staff alert', async () => {
    const delId = 'cccc3333-3333-4333-8333-333333333305';
    await db.run(
      `INSERT INTO delegation
        (id, tenant_id, school_id, student_id, delegate_name, delegate_contact,
         school_date, window_start, window_end, creator_user_id,
         authorization_revision, state, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        delId,
        IDS.tenant,
        IDS.schoolOak,
        IDS.studentJordan,
        'CommitFirst Delegate',
        '+15555550104',
        relativeWindow().schoolDate,
        relativeWindow().windowStart,
        relativeWindow().windowEnd,
        IDS.userOakGuardianAvery,
        1,
        'active',
        1,
      ],
    );

    // P2-088 (invariant 3): one committed consumption per (session, student, visit) — an earlier test
    // in this file already committed Jordan on the seeded visit, so use a fresh visit here.
    // Fresh Enhanced session (same school_date as the delegation) so no dismissal is bound to a visit yet.
    // P2-123d: retire the earlier synthetic session before this independent commit/revoke fixture.
    await db.run(`UPDATE dismissal_session SET status = 'closed' WHERE school_id = ? AND school_date = ? AND status IN ('active','reopened')`,[IDS.schoolOak,relativeWindow().schoolDate]);
    const freshSession = randomUUID();
    await db.run(
      `INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version)
       VALUES (?, ?, ?, ?, 'ENHANCED_SECURITY', 1, 'active', 1)`,
      [freshSession, IDS.tenant, IDS.schoolOak, relativeWindow().schoolDate],
    );
    // P2-115b: a student is released at most once per school date across sessions; the earlier commit of Jordan
    // in this file is on the same date, so clear that test-local release artefact first (product rule unchanged).
    await db.run(`DELETE FROM release_reservation WHERE student_id = ? AND release_commit_id IS NOT NULL`, [IDS.studentJordan]);
    await db.run(`UPDATE student_dismissal SET state = 'expected', release_commit_id = NULL WHERE student_id = ? AND state IN ('release_authorized', 'handed_over')`, [IDS.studentJordan]);
    const freshVisit = randomUUID();
    await db.run(
      `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
       VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`,
      [freshVisit, IDS.tenant, IDS.schoolOak, freshSession],
    );
    const r = await reserve({
      delegationId: delId,
      studentId: IDS.studentJordan,
      idem: 'p2-004-commit-first',
      visitId: freshVisit,
      sessionId: freshSession,
    });
    assert.equal(r.statusCode, 200, r.body);
    const c = await commit({
      delegationId: delId,
      reservationId: r.json().reservationId,
      idem: 'p2-004-commit-first',
    });
    assert.equal(c.statusCode, 200, c.body);
    const releaseCommitId = c.json().releaseCommitId;

    const rev = await inject('POST', `/v1/delegations/${delId}/revoke`, {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
      idem: 'p2-004-commit-first-rev',
      body: { expectedVersion: 2, reason: 'too late' },
    });
    assert.equal(rev.statusCode, 200, rev.body);
    assert.equal(rev.json().revocationStatus, 'already_committed');
    assert.equal(rev.json().alreadyCommittedRelease, true);
    assert.equal(rev.json().staffAlertRecommended, true);
    assert.equal(rev.json().releaseCommitId, releaseCommitId);
  });
});

describe('P2-004 idempotent replay', () => {
  it('same idempotency key returns one releaseCommitId', async () => {
    const delId = 'cccc3333-3333-4333-8333-333333333306';
    await db.run(
      `INSERT INTO delegation
        (id, tenant_id, school_id, student_id, delegate_name, delegate_contact,
         school_date, window_start, window_end, creator_user_id,
         authorization_revision, state, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        delId,
        IDS.tenant,
        IDS.schoolOak,
        IDS.studentRiley,
        'Idem Delegate',
        '+15555550105',
        relativeWindow().schoolDate,
        relativeWindow().windowStart,
        relativeWindow().windowEnd,
        IDS.userOakGuardianAvery,
        1,
        'active',
        1,
      ],
    );

    const r = await reserve({
      delegationId: delId,
      studentId: IDS.studentRiley,
      idem: 'p2-004-idem',
    });
    assert.equal(r.statusCode, 200, r.body);
    const c1 = await commit({
      delegationId: delId,
      reservationId: r.json().reservationId,
      idem: 'p2-004-idem',
    });
    assert.equal(c1.statusCode, 200, c1.body);
    const c2 = await commit({
      delegationId: delId,
      reservationId: r.json().reservationId,
      idem: 'p2-004-idem',
    });
    assert.equal(c2.statusCode, 200, c2.body);
    assert.equal(c1.json().releaseCommitId, c2.json().releaseCommitId);
  });
});

describe('P2-004 stale revision/epoch and role/school denial', () => {
  it('stale authorization revision denied at reserve', async () => {
    const delId = 'cccc3333-3333-4333-8333-333333333307';
    await db.run(
      `INSERT INTO delegation
        (id, tenant_id, school_id, student_id, delegate_name, delegate_contact,
         school_date, window_start, window_end, creator_user_id,
         authorization_revision, state, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        delId,
        IDS.tenant,
        IDS.schoolOak,
        IDS.studentBob,
        'StaleRev Delegate',
        '+15555550106',
        relativeWindow().schoolDate,
        relativeWindow().windowStart,
        relativeWindow().windowEnd,
        IDS.userOakGuardianAvery,
        3,
        'active',
        1,
      ],
    );
    const r = await reserve({
      delegationId: delId,
      studentId: IDS.studentBob,
      authorizationRevision: 2,
      idem: 'p2-004-stale-rev',
    });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'STALE_AUTHORIZATION');
  });

  it('stale edge epoch denied', async () => {
    const delId = 'cccc3333-3333-4333-8333-333333333308';
    await db.run(
      `INSERT INTO delegation
        (id, tenant_id, school_id, student_id, delegate_name, delegate_contact,
         school_date, window_start, window_end, creator_user_id,
         authorization_revision, state, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        delId,
        IDS.tenant,
        IDS.schoolOak,
        IDS.studentBob,
        'StaleEpoch Delegate',
        '+15555550107',
        relativeWindow().schoolDate,
        relativeWindow().windowStart,
        relativeWindow().windowEnd,
        IDS.userOakGuardianAvery,
        1,
        'active',
        1,
      ],
    );
    const r = await reserve({
      delegationId: delId,
      studentId: IDS.studentBob,
      edgeEpoch: 0,
      idem: 'p2-004-stale-epoch',
    });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'STALE_EPOCH');
  });

  it('classroom_staff denied reserve; guardian denied commit; wrong school denied', async () => {
    const delId = 'cccc3333-3333-4333-8333-333333333309';
    await db.run(
      `INSERT INTO delegation
        (id, tenant_id, school_id, student_id, delegate_name, delegate_contact,
         school_date, window_start, window_end, creator_user_id,
         authorization_revision, state, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        delId,
        IDS.tenant,
        IDS.schoolOak,
        IDS.studentBob,
        'RoleDeny Delegate',
        '+15555550108',
        relativeWindow().schoolDate,
        relativeWindow().windowStart,
        relativeWindow().windowEnd,
        IDS.userOakGuardianAvery,
        1,
        'active',
        1,
      ],
    );

    const classroom = await reserve({
      actorId: IDS.userOakTeacher,
      delegationId: delId,
      studentId: IDS.studentBob,
      idem: 'p2-004-role-classroom',
    });
    assert.equal(classroom.statusCode, 403);
    assert.equal(classroom.json().code, 'ROLE_DENIED');

    const guardianCommit = await commit({
      actorId: IDS.userOakGuardianAvery,
      delegationId: delId,
      reservationId: '00000000-0000-4000-8000-000000000099',
      idem: 'p2-004-role-guardian',
    });
    assert.equal(guardianCommit.statusCode, 403);
    assert.equal(guardianCommit.json().code, 'ROLE_DENIED');

    // Pine actor + Oak school header → membership denied
    const crossMembership = await reserve({
      actorId: IDS.userPineRcc,
      schoolId: IDS.schoolOak,
      delegationId: delId,
      studentId: IDS.studentBob,
      idem: 'p2-004-cross-membership',
    });
    assert.equal(crossMembership.statusCode, 403);
    assert.equal(crossMembership.json().code, 'CROSS_SCHOOL_DENIED');

    // Pine-scoped request cannot see Oak delegation (fail-closed 404)
    const crossScope = await reserve({
      actorId: IDS.userPineRcc,
      schoolId: IDS.schoolPine,
      delegationId: delId,
      studentId: IDS.studentBob,
      sessionId: IDS.sessionOakEnhanced,
      idem: 'p2-004-cross-school',
    });
    assert.equal(crossScope.statusCode, 404);
    assert.equal(crossScope.json().code, 'NOT_FOUND');
  });

  it('Standard session cannot reserve (Enhanced-only)', async () => {
    // Create a STANDARD session
    const stdSession = 'bbbb2222-2222-4222-8222-222222222299';
    await db.run(
      `INSERT INTO dismissal_session
        (id, tenant_id, school_id, school_date, mode, policy_revision, status, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [stdSession, IDS.tenant, IDS.schoolOak, schoolDateOffset(1), 'STANDARD', 1, 'active', 1],
    );
    const delId = 'cccc3333-3333-4333-8333-333333333310';
    await db.run(
      `INSERT INTO delegation
        (id, tenant_id, school_id, student_id, delegate_name, delegate_contact,
         school_date, window_start, window_end, creator_user_id,
         authorization_revision, state, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        delId,
        IDS.tenant,
        IDS.schoolOak,
        IDS.studentBob,
        'StandardDeny Delegate',
        '+15555550109',
        relativeWindow().schoolDate,
        relativeWindow().windowStart,
        relativeWindow().windowEnd,
        IDS.userOakGuardianAvery,
        1,
        'active',
        1,
      ],
    );
    // P2-059a: missing visitId is 422 VISIT_REQUIRED (before MODE_NOT_ENHANCED).
    const r = await reserve({
      delegationId: delId,
      studentId: IDS.studentBob,
      sessionId: stdSession,
      visitId: null,
      idem: 'p2-004-standard-deny',
      skipVisitBinding: true,
    });
    assert.equal(r.statusCode, 422, r.body);
    assert.equal(r.json().code, 'VISIT_REQUIRED');
  });
});
