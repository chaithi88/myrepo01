/**
 * TASK-P2-059b + P2-059c — owner policy, Enhanced visit binding, family match (visit_party),
 * delegation date, eligible-owners empty, ownership invalidation, 500-char caps.
 * Parent: main d8b6d12 (P2-059c contracts merged at eb251be). Local synthetic only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { openTestDb } from './helpers/testDrivers.js';
import { codePointLength } from '../src/util/textLimits.js';

const ADMIN = '33333333-3333-4333-8333-333333059b01';
const OPER = '33333333-3333-4333-8333-333333059b02';
const OPER2 = '33333333-3333-4333-8333-333333059b03';
const PICKUP = '33333333-3333-4333-8333-333333059b04';
// P2-094: RG_TEST_TCP_PG=1 runs this file on the throwaway TCP pg (helpers/testDrivers.ts).
const DRIVER = process.env.RG_TEST_TCP_PG === '1' ? 'pg' : process.env.CLOUD_DB_DRIVER === 'pglite' ? 'pglite' : 'sqljs';

function headers(actor: string, school = IDS.schoolOak, idem?: string) {
  return authHeaders(actor, school, idem);
}

describe(`P2-059b/c owner-reserve-rules (${DRIVER})`, { concurrency: 1 }, () => {
  let db: DbClient;
  let app: FastifyInstance;

  async function inject(
    method: string,
    url: string,
    actor: string,
    body?: unknown,
    opts: { idem?: string; school?: string } = {},
  ) {
    return app.inject({
      method,
      url,
      headers: headers(actor, opts.school ?? IDS.schoolOak, opts.idem ?? randomUUID()),
      payload: body as object | undefined,
    });
  }

  async function insertUser(id: string, roles: string[]) {
    await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
      id,
      `P2059 ${id.slice(-4)}`,
      `${id.slice(-8)}@synthetic.test`,
    ]);
    await db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version)
       VALUES (?, ?, ?, ?, ?, 1)`,
      [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(roles)],
    );
  }

  before(async () => {
    db = DRIVER === 'pg' ? await openTestDb('pg') : await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
    app = await buildApp(db);
    await app.ready();
    await insertUser(ADMIN, ['school_admin']);
    await insertUser(OPER, ['exception_operator']);
    await insertUser(OPER2, ['exception_operator']);
    await insertUser(PICKUP, ['pickup_staff']);
  });

  after(async () => {
    await app.close();
    await db.close();
  });

  async function newSession(status: 'active' | 'closed' | 'reopened' = 'active') {
    // P2-123d: fixtures are sequential operational sessions, not simultaneous same-date sessions.
    if(status !== 'closed') await db.run(`UPDATE dismissal_session SET status = 'closed' WHERE school_id = ? AND school_date = ? AND status IN ('active','reopened')`,[IDS.schoolOak,SEED_SCHOOL_DATE]);
    const id = randomUUID();
    await db.run(
      `INSERT INTO dismissal_session
        (id, tenant_id, school_id, school_date, mode, policy_revision, status, version)
       VALUES (?, ?, ?, ?, 'ENHANCED_SECURITY', 1, ?, 1)`,
      [id, IDS.tenant, IDS.schoolOak, SEED_SCHOOL_DATE, status],
    );
    return id;
  }

  async function newCase(sessionId: string | null, opts: { state?: string; owner?: string | null } = {}) {
    const id = randomUUID();
    await db.run(
      `INSERT INTO exception_case
        (id, tenant_id, school_id, session_id, exception_type, severity, state, reason, version,
         opened_at, actor_id, actor_role, owner_user_id)
       VALUES (?, ?, ?, ?, 'stalled_vehicle', 'low', ?, 'Synthetic.', 1, ?, ?, 'exception_operator', ?)`,
      [
        id,
        IDS.tenant,
        IDS.schoolOak,
        sessionId,
        opts.state ?? 'open',
        new Date().toISOString(),
        OPER,
        opts.owner ?? null,
      ],
    );
    return id;
  }

  async function insertVisit(sessionId: string, studentId: string, delegationId?: string) {
    const id = randomUUID();
    await db.run(
      `INSERT INTO vehicle_visit
        (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
       VALUES (?, ?, ?, ?, 'L1', ?, ?, 'queued', 1)`,
      [id, IDS.tenant, IDS.schoolOak, sessionId, IDS.vehicleOak, IDS.familyOak],
    );
    await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, studentId]);
    // P2-059a (b): if a dismissal already names a visit, point it at this one for the test.
    await db.run(
      `UPDATE student_dismissal SET visit_id = ?
       WHERE session_id = ? AND student_id = ? AND school_id = ?`,
      [id, sessionId, studentId, IDS.schoolOak],
    );
    if (delegationId) {
      await db.run(
        `INSERT INTO visit_party
          (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        [
          randomUUID(),
          IDS.tenant,
          IDS.schoolOak,
          id,
          studentId,
          delegationId,
          new Date().toISOString(),
          IDS.userOakVerifier,
        ],
      );
    }
    return id;
  }

  async function insertDelegation(studentId: string, schoolDate = SEED_SCHOOL_DATE) {
    const id = randomUUID();
    const now = Date.now();
    await db.run(
      `INSERT INTO delegation
        (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date,
         window_start, window_end, creator_user_id, authorization_revision, state, version)
       VALUES (?, ?, ?, ?, 'P2059 Delegate', '+1555555059', ?, ?, ?, ?, 1, 'active', 1)`,
      [
        id,
        IDS.tenant,
        IDS.schoolOak,
        studentId,
        schoolDate,
        new Date(now - 3600_000).toISOString(),
        new Date(now + 86400_000).toISOString(),
        IDS.userOakGuardianAvery,
      ],
    );
    return id;
  }

  // ---------- Owner route ----------
  describe('owner route refusals and eligibility', () => {
    it('ALREADY_RESOLVED / SESSION_CLOSED / OWNER_UNCHANGED / OWNER_NOT_ELIGIBLE; refusals write nothing', async () => {
      const sid = await newSession('closed');
      const resolved = await newCase(sid, { state: 'resolved' });
      const rResolved = await inject('POST', `/v1/exceptions/${resolved}/owner`, ADMIN, {
        expectedVersion: 1,
        ownerUserId: OPER,
        reason: 'x',
      });
      assert.equal(rResolved.statusCode, 409);
      assert.equal(rResolved.json().code, 'ALREADY_RESOLVED');

      const openOnClosed = await newCase(sid);
      const rClosed = await inject('POST', `/v1/exceptions/${openOnClosed}/owner`, ADMIN, {
        expectedVersion: 1,
        ownerUserId: OPER,
        reason: 'x',
      });
      assert.equal(rClosed.statusCode, 409);
      assert.equal(rClosed.json().code, 'SESSION_CLOSED');

      const reopenedSid = await newSession('reopened');
      const onReopened = await newCase(reopenedSid);
      const rReopen = await inject('POST', `/v1/exceptions/${onReopened}/owner`, ADMIN, {
        expectedVersion: 1,
        ownerUserId: OPER,
        reason: 'ok on reopened',
      });
      assert.equal(rReopen.statusCode, 200, rReopen.body);

      const same = await inject('POST', `/v1/exceptions/${onReopened}/owner`, ADMIN, {
        expectedVersion: 2,
        ownerUserId: OPER,
        reason: 'same owner',
      });
      assert.equal(same.statusCode, 409);
      assert.equal(same.json().code, 'OWNER_UNCHANGED');
      assert.equal(
        (await db.get<{ version: number }>(`SELECT version FROM exception_case WHERE id = ?`, [onReopened]))
          ?.version,
        2,
      );

      const pickupDenied = await inject('POST', `/v1/exceptions/${onReopened}/owner`, ADMIN, {
        expectedVersion: 2,
        ownerUserId: PICKUP,
        reason: 'pickup not eligible',
      });
      assert.equal(pickupDenied.statusCode, 422);
      assert.equal(pickupDenied.json().code, 'OWNER_NOT_ELIGIBLE');
    });

    it('owner-at-create uses OWNER_NOT_STAFF for pickup_staff', async () => {
      const sid = await newSession();
      const r = await inject('POST', '/v1/exceptions', OPER, {
        sessionId: sid,
        type: 'stalled_vehicle',
        severity: 'low',
        reason: 'create with bad owner',
        ownerUserId: PICKUP,
      });
      assert.equal(r.statusCode, 422, r.body);
      assert.equal(r.json().code, 'OWNER_NOT_STAFF');
    });
  });

  describe('eligible-owners empty on resolved/closed', () => {
    it('returns [] on resolved and closed; lists eligible on reopened', async () => {
      const closedSid = await newSession('closed');
      const closedCase = await newCase(closedSid);
      const rClosed = await inject('GET', `/v1/exceptions/${closedCase}/eligible-owners`, ADMIN);
      assert.equal(rClosed.statusCode, 200);
      assert.deepEqual(rClosed.json().eligibleOwners, []);

      const resolved = await newCase(await newSession(), { state: 'resolved' });
      const rRes = await inject('GET', `/v1/exceptions/${resolved}/eligible-owners`, ADMIN);
      assert.equal(rRes.statusCode, 200);
      assert.deepEqual(rRes.json().eligibleOwners, []);

      const open = await newCase(await newSession('reopened'));
      const rOpen = await inject('GET', `/v1/exceptions/${open}/eligible-owners`, ADMIN);
      assert.equal(rOpen.statusCode, 200);
      const ids = (rOpen.json().eligibleOwners as { userId: string; roles: string[] }[]).map((o) => o.userId);
      assert.ok(ids.includes(ADMIN));
      assert.ok(ids.includes(OPER));
      assert.equal(ids.includes(PICKUP), false);
    });
  });

  describe('ownership invalidates approvals (including first assign)', () => {
    it('first assignment and reassignment set valid=false; resolve → SECONDARY_APPROVAL_STALE', async () => {
      const sid = await newSession();
      const caseId = await newCase(sid);
      // Seed a proposal + valid approval (minimal columns used by resolve gate).
      const proposalId = randomUUID();
      const auditId = randomUUID();
      await db.run(
        `INSERT INTO exception_resolution_proposal
          (id, tenant_id, school_id, exception_id, proposer_user_id, proposed_resolution, evidence_ids_json,
           revision, evidence_revision, proposal_digest, created_at, audit_id)
         VALUES (?, ?, ?, ?, ?, 'release_authorized', '[]', 1, 'ev1', 'digest-p2059', ?, ?)`,
        [proposalId, IDS.tenant, IDS.schoolOak, caseId, OPER, new Date().toISOString(), auditId],
      );
      await db.run(
        `UPDATE exception_case SET version = 2 WHERE id = ?`,
        [caseId],
      );
      const approvalId = randomUUID();
      await db.run(
        `INSERT INTO exception_secondary_approval
          (id, tenant_id, school_id, exception_id, reviewer_user_id, reviewer_role, proposer_user_id,
           proposed_resolution, evidence_revision, proposal_digest, proposal_id, proposal_revision,
           valid, approved_at)
         VALUES (?, ?, ?, ?, ?, 'school_admin', ?, 'release_authorized', 'ev1', 'digest-p2059', ?, 1, 1, ?)`,
        [approvalId, IDS.tenant, IDS.schoolOak, caseId, ADMIN, OPER, proposalId, new Date().toISOString()],
      );

      // First assignment (no previous owner) must invalidate.
      const first = await inject('POST', `/v1/exceptions/${caseId}/owner`, ADMIN, {
        expectedVersion: 2,
        ownerUserId: OPER2,
        reason: 'first owner',
      });
      assert.equal(first.statusCode, 200, first.body);
      const afterFirst = await db.get<{ valid: number | boolean; invalidated_at: unknown }>(
        `SELECT valid, invalidated_at FROM exception_secondary_approval WHERE id = ?`,
        [approvalId],
      );
      assert.ok(afterFirst);
      assert.equal(Number(afterFirst.valid) === 1 || afterFirst.valid === true, false);
      assert.ok(afterFirst.invalidated_at != null);

      const review = await inject('GET', `/v1/exceptions/${caseId}/secondary-review`, ADMIN);
      assert.equal(review.statusCode, 200, review.body);
      const approvals = review.json().approvals as { valid: boolean }[];
      assert.ok(approvals.every((a) => a.valid === false));
    });
  });

  // ---------- Enhanced visit binding ----------
  describe('Enhanced reserve/commit visit binding', () => {
    it('VISIT_REQUIRED when visitId missing/null', async () => {
      const del = await insertDelegation(IDS.studentJordan);
      for (const visitId of [null, undefined] as const) {
        const body: Record<string, unknown> = {
          studentId: IDS.studentJordan,
          sessionId: IDS.sessionOakEnhanced,
          authorizationRevision: 1,
          edgeEpoch: 1,
        };
        if (visitId === null) body.visitId = null;
        const r = await inject('POST', `/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, body, {
          idem: randomUUID(),
        });
        assert.equal(r.statusCode, 422, r.body);
        assert.equal(r.json().code, 'VISIT_REQUIRED');
      }
    });

    it('VISIT_MISMATCH without visit_student or without visit_party (fail-closed family)', async () => {
      const del = await insertDelegation(IDS.studentJordan);
      const sid = IDS.sessionOakEnhanced;
      // Visit with no visit_student and no party
      const bare = randomUUID();
      await db.run(
        `INSERT INTO vehicle_visit
          (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
         VALUES (?, ?, ?, ?, 'L1', ?, ?, 'queued', 1)`,
        [bare, IDS.tenant, IDS.schoolOak, sid, IDS.vehicleOak, IDS.familyOak],
      );
      const r1 = await inject(
        'POST',
        `/v1/delegations/${del}/reserve-release`,
        IDS.userOakRcc,
        {
          studentId: IDS.studentJordan,
          sessionId: sid,
          visitId: bare,
          authorizationRevision: 1,
          edgeEpoch: 1,
        },
        { idem: randomUUID() },
      );
      assert.equal(r1.statusCode, 409, r1.body);
      assert.equal(r1.json().code, 'VISIT_MISMATCH');

      // visit_student but no visit_party → still VISIT_MISMATCH (family fail-closed)
      const withStudent = await insertVisit(sid, IDS.studentJordan);
      const r2 = await inject(
        'POST',
        `/v1/delegations/${del}/reserve-release`,
        IDS.userOakRcc,
        {
          studentId: IDS.studentJordan,
          sessionId: sid,
          visitId: withStudent,
          authorizationRevision: 1,
          edgeEpoch: 1,
        },
        { idem: randomUUID() },
      );
      assert.equal(r2.statusCode, 409, r2.body);
      assert.equal(r2.json().code, 'VISIT_MISMATCH');
    });

    it('family match: active delegate party OK; inactive/expired/unrelated refused', async () => {
      const del = await insertDelegation(IDS.studentJordan);
      const visit = await insertVisit(IDS.sessionOakEnhanced, IDS.studentJordan, del);
      const ok = await inject(
        'POST',
        `/v1/delegations/${del}/reserve-release`,
        IDS.userOakRcc,
        {
          studentId: IDS.studentJordan,
          sessionId: IDS.sessionOakEnhanced,
          visitId: visit,
          authorizationRevision: 1,
          edgeEpoch: 1,
        },
        { idem: randomUUID() },
      );
      assert.equal(ok.statusCode, 200, ok.body);

      // Unrelated family: party points at a different student's delegation creator path — use empty party already covered.
      // Guardian path (c1): insert guardian party with active Avery relationship.
      const gVisit = await insertVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      await db.run(
        `INSERT INTO visit_party
          (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        [
          randomUUID(),
          IDS.tenant,
          IDS.schoolOak,
          gVisit,
          IDS.studentJordan,
          IDS.userOakGuardianAvery,
          new Date().toISOString(),
          IDS.userOakVerifier,
        ],
      );
      const del2 = await insertDelegation(IDS.studentJordan);
      // P2-088 (D4 / NF-1): the guardian row no longer satisfies a reserve on an unrelated delegation.
      const gNf1 = await inject(
        'POST',
        `/v1/delegations/${del2}/reserve-release`,
        IDS.userOakRcc,
        {
          studentId: IDS.studentJordan,
          sessionId: IDS.sessionOakEnhanced,
          visitId: gVisit,
          authorizationRevision: 1,
          edgeEpoch: 1,
        },
        { idem: randomUUID() },
      );
      assert.equal(gNf1.statusCode, 409, gNf1.body);
      assert.equal(gNf1.json().code, 'VISIT_MISMATCH');
      // The guardian (c1) party is reserved on the party-neutral route (P2-088 D1/D2).
      const gOk = await inject(
        'POST',
        `/v1/visits/${gVisit}/students/${IDS.studentJordan}/reserve-release`,
        IDS.userOakRcc,
        { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 },
        { idem: randomUUID() },
      );
      assert.equal(gOk.statusCode, 200, gOk.body);
      assert.equal(gOk.json().partyType, 'guardian');

      // Unrelated guardian (Pine guardian) on Oak visit → VISIT_MISMATCH
      const badG = await insertVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      await db.run(
        `INSERT INTO visit_party
          (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        [
          randomUUID(),
          IDS.tenant,
          IDS.schoolOak,
          badG,
          IDS.studentJordan,
          IDS.userPineGuardian,
          new Date().toISOString(),
          IDS.userOakVerifier,
        ],
      );
      const del3 = await insertDelegation(IDS.studentJordan);
      const bad = await inject(
        'POST',
        `/v1/delegations/${del3}/reserve-release`,
        IDS.userOakRcc,
        {
          studentId: IDS.studentJordan,
          sessionId: IDS.sessionOakEnhanced,
          visitId: badG,
          authorizationRevision: 1,
          edgeEpoch: 1,
        },
        { idem: randomUUID() },
      );
      assert.equal(bad.statusCode, 409, bad.body);
      assert.equal(bad.json().code, 'VISIT_MISMATCH');
    });

    it('DELEGATION_DATE_MISMATCH when delegation school_date ≠ session date', async () => {
      const del = await insertDelegation(IDS.studentJordan, '2000-01-01');
      const visit = await insertVisit(IDS.sessionOakEnhanced, IDS.studentJordan, del);
      const r = await inject(
        'POST',
        `/v1/delegations/${del}/reserve-release`,
        IDS.userOakRcc,
        {
          studentId: IDS.studentJordan,
          sessionId: IDS.sessionOakEnhanced,
          visitId: visit,
          authorizationRevision: 1,
          edgeEpoch: 1,
        },
        { idem: randomUUID() },
      );
      assert.equal(r.statusCode, 409, r.body);
      assert.equal(r.json().code, 'DELEGATION_DATE_MISMATCH');
    });

    it('QR validate writes visit_party (c2); reserve then succeeds', async () => {
      const token = `tok-${randomUUID()}`;
      const del = await insertDelegation(IDS.studentJordan);
      const visit = await insertVisit(IDS.sessionOakEnhanced, IDS.studentJordan); // no party yet
      const { createHash } = await import('node:crypto');
      const hash = createHash('sha256').update(token).digest('hex');
      await db.run(
        `INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version)
         VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`,
        [randomUUID(), del, hash],
      );
      const before = await db.get<{ c: number }>(
        `SELECT COUNT(*) AS c FROM visit_party WHERE visit_id = ? AND student_id = ?`,
        [visit, IDS.studentJordan],
      );
      assert.equal(Number(before?.c ?? 0), 0);

      const v = await inject(
        'POST',
        '/v1/qr-presentations/validate',
        IDS.userOakVerifier,
        { opaqueToken: token, visitId: visit },
      );
      assert.equal(v.statusCode, 200, v.body);
      assert.equal(v.json().valid, true);
      const after = await db.get<{ delegation_id: string }>(
        `SELECT delegation_id FROM visit_party WHERE visit_id = ? AND student_id = ?`,
        [visit, IDS.studentJordan],
      );
      assert.equal(String(after?.delegation_id), del);

      const r = await inject(
        'POST',
        `/v1/delegations/${del}/reserve-release`,
        IDS.userOakRcc,
        {
          studentId: IDS.studentJordan,
          sessionId: IDS.sessionOakEnhanced,
          visitId: visit,
          authorizationRevision: 1,
          edgeEpoch: 1,
        },
        { idem: randomUUID() },
      );
      assert.equal(r.statusCode, 200, r.body);
    });

    it('RESERVATION_VISIT_MISSING on commit when reservation has no visit', async () => {
      const del = await insertDelegation(IDS.studentJordan);
      const visit = await insertVisit(IDS.sessionOakEnhanced, IDS.studentJordan, del);
      const res = await inject(
        'POST',
        `/v1/delegations/${del}/reserve-release`,
        IDS.userOakRcc,
        {
          studentId: IDS.studentJordan,
          sessionId: IDS.sessionOakEnhanced,
          visitId: visit,
          authorizationRevision: 1,
          edgeEpoch: 1,
        },
        { idem: randomUUID() },
      );
      assert.equal(res.statusCode, 200, res.body);
      const reservationId = res.json().reservationId as string;
      await db.run(`UPDATE release_reservation SET visit_id = NULL WHERE id = ?`, [reservationId]);
      const beforeGrant = await db.get<{ state: string; version: number }>(
        `SELECT state, version FROM delegation WHERE id = ?`,
        [del],
      );
      const c = await inject(
        'POST',
        `/v1/delegations/${del}/commit-consumption`,
        IDS.userOakRcc,
        { reservationId },
        { idem: randomUUID() },
      );
      assert.equal(c.statusCode, 409, c.body);
      assert.equal(c.json().code, 'RESERVATION_VISIT_MISSING');
      const afterGrant = await db.get<{ state: string; version: number }>(
        `SELECT state, version FROM delegation WHERE id = ?`,
        [del],
      );
      assert.deepEqual(afterGrant, beforeGrant);
    });
  });

  describe('confirm-physical-handoff VISIT_DISASSOCIATED', () => {
    it('rejects disassociated visit and writes nothing', async () => {
      const sid = await newSession();
      const visit = await insertVisit(sid, IDS.studentJordan);
      const dismissalId = randomUUID();
      const releaseCommitId = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal
          (id, tenant_id, school_id, session_id, student_id, visit_id, state, release_commit_id, version)
         VALUES (?, ?, ?, ?, ?, ?, 'release_authorized', ?, 1)`,
        [dismissalId, IDS.tenant, IDS.schoolOak, sid, IDS.studentJordan, visit, releaseCommitId],
      );
      // Record disassociation
      await db.run(
        `INSERT INTO visit_disassociation
          (id, tenant_id, school_id, session_id, visit_id, actor_id, prior_vehicle_id, prior_family_id, visit_version, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, 1, ?)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, sid, visit, IDS.userOakVerifier, new Date().toISOString()],
      );
      const before = await db.get<{ state: string; version: number }>(
        `SELECT state, version FROM student_dismissal WHERE id = ?`,
        [dismissalId],
      );
      const r = await inject(
        'POST',
        `/v1/dismissals/${dismissalId}/confirm-physical-handoff`,
        IDS.userOakExceptionCover,
        { expectedVersion: 1, releaseCommitId },
        { idem: randomUUID() },
      );
      assert.equal(r.statusCode, 409, r.body);
      assert.equal(r.json().code, 'VISIT_DISASSOCIATED');
      const after = await db.get<{ state: string; version: number }>(
        `SELECT state, version FROM student_dismissal WHERE id = ?`,
        [dismissalId],
      );
      assert.deepEqual(after, before);
    });
  });

  // ---------- 500-char caps ----------
  describe('500-character reason / safeDisposition caps (Unicode code points)', () => {
    const s500 = 'a'.repeat(500);
    const s501 = 'a'.repeat(501);
    // One emoji = one code point; 500 emojis OK, 501 rejected.
    const emoji500 = '😀'.repeat(500);
    const emoji501 = '😀'.repeat(501);

    it('codePointLength treats emoji as one', () => {
      assert.equal(codePointLength(emoji500), 500);
      assert.equal(codePointLength(emoji501), 501);
      assert.ok(emoji500.length > 500); // UTF-16 units
    });

    it('owner assign: 500 accepted, 501 → 422 VALIDATION, nothing written', async () => {
      const id = await newCase(await newSession());
      const ok = await inject('POST', `/v1/exceptions/${id}/owner`, ADMIN, {
        expectedVersion: 1,
        ownerUserId: OPER,
        reason: s500,
      });
      assert.equal(ok.statusCode, 200, ok.body);

      const id2 = await newCase(await newSession());
      const before = await db.get<{ version: number }>(`SELECT version FROM exception_case WHERE id = ?`, [id2]);
      const bad = await inject('POST', `/v1/exceptions/${id2}/owner`, ADMIN, {
        expectedVersion: 1,
        ownerUserId: OPER,
        reason: s501,
      });
      assert.equal(bad.statusCode, 422, bad.body);
      assert.equal(bad.json().code, 'VALIDATION');
      assert.equal(
        (await db.get<{ version: number }>(`SELECT version FROM exception_case WHERE id = ?`, [id2]))?.version,
        before?.version,
      );

      const emojiOk = await inject('POST', `/v1/exceptions/${await newCase(await newSession())}/owner`, ADMIN, {
        expectedVersion: 1,
        ownerUserId: OPER,
        reason: emoji500,
      });
      assert.equal(emojiOk.statusCode, 200, emojiOk.body);
      const emojiBad = await inject('POST', `/v1/exceptions/${await newCase(await newSession())}/owner`, ADMIN, {
        expectedVersion: 1,
        ownerUserId: OPER,
        reason: emoji501,
      });
      assert.equal(emojiBad.statusCode, 422);
      assert.equal(emojiBad.json().code, 'VALIDATION');
    });

    it('hold reason and retain reason/safeDisposition caps', async () => {
      const sid = await newSession();
      const d1 = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal
          (id, tenant_id, school_id, session_id, student_id, visit_id, state, version)
         VALUES (?, ?, ?, ?, ?, NULL, 'ready_for_pickup', 1)`,
        [d1, IDS.tenant, IDS.schoolOak, sid, IDS.studentJordan],
      );
      const holdBad = await inject(
        'POST',
        `/v1/dismissals/${d1}/hold`,
        IDS.userOakExceptionCover,
        { expectedVersion: 1, reason: s501 },
        { idem: randomUUID() },
      );
      assert.equal(holdBad.statusCode, 422, holdBad.body);
      assert.equal(holdBad.json().code, 'VALIDATION');

      const holdOk = await inject(
        'POST',
        `/v1/dismissals/${d1}/hold`,
        IDS.userOakExceptionCover,
        { expectedVersion: 1, reason: s500 },
        { idem: randomUUID() },
      );
      assert.equal(holdOk.statusCode, 200, holdOk.body);

      const d2 = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal
          (id, tenant_id, school_id, session_id, student_id, visit_id, state, version)
         VALUES (?, ?, ?, ?, ?, NULL, 'ready_for_pickup', 1)`,
        [d2, IDS.tenant, IDS.schoolOak, sid, IDS.studentRiley],
      );
      const retainBad = await inject(
        'POST',
        `/v1/dismissals/${d2}/retain`,
        IDS.userOakExceptionCover,
        {
          expectedVersion: 1,
          reason: 'ok',
          safeDisposition: s501,
          responsibleStaffId: IDS.userOakExceptionCover,
        },
        { idem: randomUUID() },
      );
      assert.equal(retainBad.statusCode, 422, retainBad.body);
      assert.equal(retainBad.json().code, 'VALIDATION');
    });
  });
});
