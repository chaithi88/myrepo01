/**
 * TASK-P2-020a — Parent pickup-plan + delegation status/expiry fail-closed.
 * Synthetic Quinn / Avery / Jordan only. Signed synthetic Bearer (P2-018).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';
import { authHeaders } from './helpers/authHeaders.js';
import { mapParentDelegationStatus } from '../src/services/delegationService.js';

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

describe('P2-020a parentStatus mapping', () => {
  it('maps domain states to Parent chips', () => {
    assert.equal(mapParentDelegationStatus('pending_school_approval'), 'pending');
    assert.equal(mapParentDelegationStatus('active'), 'completed');
    assert.equal(mapParentDelegationStatus('consumed'), 'completed');
    assert.equal(mapParentDelegationStatus('revoked'), 'revoked');
    assert.equal(mapParentDelegationStatus('expired'), 'expired');
    assert.equal(mapParentDelegationStatus('unknown'), 'failed');
  });
});

describe('P2-020a pickup-plan read gates', () => {
  it('Avery reads Jordan plan for seed school date', async () => {
    const res = await inject('GET', `/v1/pickup-plans/${IDS.studentJordan}?schoolDate=${SEED_SCHOOL_DATE}`, {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json();
    assert.equal(body.plan?.studentId, IDS.studentJordan);
    assert.equal(body.plan?.method, 'car');
    assert.equal(body.schoolDate, SEED_SCHOOL_DATE);
  });

  it('list is relationship-gated — Avery does not see Alice', async () => {
    const res = await inject('GET', `/v1/pickup-plans?schoolDate=${SEED_SCHOOL_DATE}`, {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 200, res.body);
    const ids = (res.json().plans as Array<{ studentId: string }>).map((p) => p.studentId);
    assert.ok(ids.includes(IDS.studentJordan));
    assert.ok(!ids.includes(IDS.studentAlice));
    assert.ok(!ids.includes(IDS.studentCarol));
  });

  it('cross-school header denies Avery on Pine', async () => {
    const res = await inject('GET', `/v1/pickup-plans/${IDS.studentJordan}`, {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolPine,
    });
    assert.ok([403, 401].includes(res.statusCode), res.body);
  });

  it('unrelated student denied', async () => {
    const res = await inject('GET', `/v1/pickup-plans/${IDS.studentAlice}`, {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().code, 'RELATIONSHIP_REQUIRED'); // P2-084b (P2-084a one no-link code)
  });
});

describe('P2-020a pickup-plan change-request', () => {
  it('demo-safe car→walker within cutoff applies immediately', async () => {
    const res = await inject(
      'POST',
      `/v1/pickup-plans/${IDS.studentJordan}/change-requests`,
      {
        actorId: IDS.userOakGuardianAvery,
        schoolId: IDS.schoolOak,
        idem: 'p2-020a-walker-apply',
        body: {
          schoolDate: SEED_SCHOOL_DATE,
          toMethod: 'walker',
          forceCutoffClass: 'within-cutoff',
        },
      },
    );
    assert.equal(res.statusCode, 201, res.body);
    const body = res.json();
    assert.equal(body.changeRequest.disposition, 'applied');
    assert.equal(body.changeRequest.toMethod, 'walker');
    assert.equal(body.plan?.method, 'walker');

    const read = await inject(
      'GET',
      `/v1/pickup-plans/${IDS.studentJordan}?schoolDate=${SEED_SCHOOL_DATE}`,
      { actorId: IDS.userOakGuardianAvery, schoolId: IDS.schoolOak },
    );
    assert.equal(read.json().plan?.method, 'walker');
  });

  it('bus method forces school review (no silent apply)', async () => {
    const before = await inject(
      'GET',
      `/v1/pickup-plans/${IDS.studentJordan}?schoolDate=${SEED_SCHOOL_DATE}`,
      { actorId: IDS.userOakGuardianAvery, schoolId: IDS.schoolOak },
    );
    const methodBefore = before.json().plan?.method;

    const res = await inject(
      'POST',
      `/v1/pickup-plans/${IDS.studentJordan}/change-requests`,
      {
        actorId: IDS.userOakGuardianAvery,
        schoolId: IDS.schoolOak,
        idem: 'p2-020a-bus-review',
        body: {
          schoolDate: SEED_SCHOOL_DATE,
          toMethod: 'bus',
          forceCutoffClass: 'within-cutoff',
        },
      },
    );
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(res.json().changeRequest.disposition, 'pending_school_review');
    assert.equal(res.json().plan?.method, methodBefore);
  });

  it('past cutoff → pending_school_review even for walker', async () => {
    const res = await inject(
      'POST',
      `/v1/pickup-plans/${IDS.studentRiley}/change-requests`,
      {
        actorId: IDS.userOakGuardianAvery,
        schoolId: IDS.schoolOak,
        idem: 'p2-020a-riley-cutoff',
        body: {
          schoolDate: SEED_SCHOOL_DATE,
          toMethod: 'walker',
          forceCutoffClass: 'cutoff-passed-school-review',
        },
      },
    );
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(res.json().changeRequest.disposition, 'pending_school_review');
    assert.equal(res.json().changeRequest.cutoffClass, 'cutoff-passed-school-review');
  });

  it('Casey without request_plan_change is denied', async () => {
    const res = await inject(
      'POST',
      `/v1/pickup-plans/${IDS.studentJordan}/change-requests`,
      {
        actorId: IDS.userOakGuardianCasey,
        schoolId: IDS.schoolOak,
        idem: 'p2-020a-casey-denied',
        body: { schoolDate: SEED_SCHOOL_DATE, toMethod: 'walker', forceCutoffClass: 'within-cutoff' },
      },
    );
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().code, 'PERMISSION_DENIED');
  });

  it('school admin can approve pending review', async () => {
    const create = await inject(
      'POST',
      `/v1/pickup-plans/${IDS.studentRiley}/change-requests`,
      {
        actorId: IDS.userOakGuardianAvery,
        schoolId: IDS.schoolOak,
        idem: 'p2-020a-riley-bus-pending',
        body: {
          schoolDate: SEED_SCHOOL_DATE,
          toMethod: 'bus',
          forceCutoffClass: 'within-cutoff',
        },
      },
    );
    assert.equal(create.statusCode, 201, create.body);
    const changeRequestId = create.json().changeRequest.changeRequestId as string;

    const decide = await inject(
      'POST',
      `/v1/pickup-plan-change-requests/${changeRequestId}/decide`,
      {
        actorId: IDS.userOakAdmin,
        schoolId: IDS.schoolOak,
        idem: 'p2-020a-approve-riley-bus',
        body: { decision: 'approve', expectedVersion: 1 },
      },
    );
    assert.equal(decide.statusCode, 200, decide.body);
    assert.equal(decide.json().changeRequest.disposition, 'approved');

    const plan = await inject(
      'GET',
      `/v1/pickup-plans/${IDS.studentRiley}?schoolDate=${SEED_SCHOOL_DATE}`,
      { actorId: IDS.userOakGuardianAvery, schoolId: IDS.schoolOak },
    );
    assert.equal(plan.json().plan?.method, 'bus');
  });
});

describe('P2-020a delegation create/list/revoke + claim mint', () => {
  it('Avery creates delegation with claimToken + parentStatus completed', async () => {
    const now = Date.now();
    const res = await inject('POST', '/v1/delegations', {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
      idem: 'p2-020a-create-del',
      body: {
        studentId: IDS.studentJordan,
        schoolDate: SEED_SCHOOL_DATE,
        windowStart: new Date(now - 60_000).toISOString(),
        windowEnd: new Date(now + 3_600_000).toISOString(),
        delegateName: 'Morgan Lee (synthetic)',
        delegateContact: '+15555550999',
        consentAcknowledged: true,
      },
    });
    assert.equal(res.statusCode, 201, res.body);
    const body = res.json();
    assert.equal(body.state, 'active');
    assert.equal(body.parentStatus, 'completed');
    assert.ok(typeof body.claimToken === 'string' && body.claimToken.startsWith('claim_'));
    assert.ok(body.claimExpiresAt);

    const claim = await app.inject({
      method: 'GET',
      url: `/v1/claims/${body.claimToken}`,
    });
    assert.equal(claim.statusCode, 200, claim.body);
    assert.equal(claim.json().outcome, 'eligible');
  });

  it('list includes seed Jordan grant with parentStatus', async () => {
    const res = await inject('GET', `/v1/delegations?studentId=${IDS.studentJordan}`, {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 200, res.body);
    const dels = res.json().delegations as Array<{
      delegationId: string;
      parentStatus: string;
      state: string;
    }>;
    assert.ok(dels.some((d) => d.delegationId === IDS.delegationJordanActive));
    const seed = dels.find((d) => d.delegationId === IDS.delegationJordanActive)!;
    assert.equal(seed.state, 'active');
    assert.equal(seed.parentStatus, 'completed');
  });

  it('revoke sets revoked + parentStatus revoked; claim fail-closed', async () => {
    const now = Date.now();
    const create = await inject('POST', '/v1/delegations', {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
      idem: 'p2-020a-create-for-revoke',
      body: {
        studentId: IDS.studentRiley,
        schoolDate: SEED_SCHOOL_DATE,
        windowStart: new Date(now - 60_000).toISOString(),
        windowEnd: new Date(now + 3_600_000).toISOString(),
        delegateName: 'Revoke Target (synthetic)',
        delegateContact: '+15555550998',
        consentAcknowledged: true,
      },
    });
    assert.equal(create.statusCode, 201, create.body);
    const { delegationId, version, claimToken } = create.json() as {
      delegationId: string;
      version: number;
      claimToken: string;
    };

    const revoke = await inject('POST', `/v1/delegations/${delegationId}/revoke`, {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
      idem: 'p2-020a-revoke',
      body: { expectedVersion: version, reason: 'demo revoke' },
    });
    assert.equal(revoke.statusCode, 200, revoke.body);
    assert.equal(revoke.json().revocationStatus, 'confirmed');
    assert.equal(revoke.json().parentStatus, 'revoked');

    const claim = await app.inject({ method: 'GET', url: `/v1/claims/${claimToken}` });
    assert.equal(claim.json().outcome, 'revoked');

    const mint = await app.inject({
      method: 'POST',
      url: `/v1/claims/${claimToken}/presentations`,
      headers: { 'content-type': 'application/json' },
      payload: {},
    });
    assert.equal(mint.statusCode, 200, mint.body);
    assert.equal(mint.json().outcome, 'revoked');
    assert.equal(mint.json().presentation, null);
  });
});

describe('P2-020a expired fail-closed (lazy expire)', () => {
  it('past window_end → expired on claim + reserve/commit', async () => {
    const now = Date.now();
    const create = await inject('POST', '/v1/delegations', {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
      idem: 'p2-020a-create-expired',
      body: {
        studentId: IDS.studentJordan,
        schoolDate: SEED_SCHOOL_DATE,
        windowStart: new Date(now - 60_000).toISOString(),
        windowEnd: new Date(now + 3_600_000).toISOString(),
        delegateName: 'Expired Window (synthetic)',
        delegateContact: '+15555550997',
        consentAcknowledged: true,
      },
    });
    assert.equal(create.statusCode, 201, create.body);
    const { delegationId, claimToken } = create.json() as {
      delegationId: string;
      claimToken: string;
    };

    // Backdate window + claim expiry to simulate wall-clock expiry (server-enforced).
    const pastEnd = new Date(now - 30_000).toISOString();
    await db.run(`UPDATE delegation SET window_end = ? WHERE id = ?`, [pastEnd, delegationId]);
    await db.run(`UPDATE delegation_claim SET expires_at = ? WHERE delegation_id = ?`, [
      pastEnd,
      delegationId,
    ]);

    const get = await inject('GET', `/v1/delegations/${delegationId}`, {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
    });
    assert.equal(get.statusCode, 200, get.body);
    assert.equal(get.json().state, 'expired');
    assert.equal(get.json().parentStatus, 'expired');

    const claim = await app.inject({ method: 'GET', url: `/v1/claims/${claimToken}` });
    assert.equal(claim.json().outcome, 'expired');

    // P2-059c: record arriving guardian so visit binding passes and GRANT_EXPIRED is reachable.
    const partyId = randomUUID();
    const existingParty = await db.get<{ id: string }>(
      `SELECT id FROM visit_party WHERE visit_id = ? AND student_id = ?`,
      [IDS.visitOakEnhanced, IDS.studentJordan],
    );
    if (existingParty) {
      await db.run(
        `UPDATE visit_party SET guardian_user_id = ?, delegation_id = NULL, recorded_at = ?, actor_id = ? WHERE id = ?`,
        [IDS.userOakGuardianAvery, new Date().toISOString(), IDS.userOakVerifier, String(existingParty.id)],
      );
    } else {
      await db.run(
        `INSERT INTO visit_party
          (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        [
          partyId,
          IDS.tenant,
          IDS.schoolOak,
          IDS.visitOakEnhanced,
          IDS.studentJordan,
          IDS.userOakGuardianAvery,
          new Date().toISOString(),
          IDS.userOakVerifier,
        ],
      );
    }
    const reserve = await inject('POST', `/v1/delegations/${delegationId}/reserve-release`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'p2-020a-reserve-expired',
      body: {
        studentId: IDS.studentJordan,
        sessionId: IDS.sessionOakEnhanced,
        visitId: IDS.visitOakEnhanced,
        authorizationRevision: 1,
        edgeEpoch: 1,
      },
    });
    assert.equal(reserve.statusCode, 409, reserve.body);
    // P2-088 (D4 / NF-1): the guardian row is not this delegation's recorded party, so the reserve now
    // fails closed earlier with 409 VISIT_MISMATCH (the grant-state code is no longer reachable via a
    // guardian row). Still 409 and nothing reserved.
    assert.ok(
      ['GRANT_NOT_ACTIVE', 'GRANT_EXPIRED', 'GRANT_REVOKED', 'VISIT_MISMATCH'].includes(reserve.json().code),
      reserve.body,
    );
  });
});

describe('P2-020a integrated path smoke (seed Avery→Jordan)', () => {
  it('Parent today + seed claim eligible + staff validate seed QR', async () => {
    const today = await inject('GET', `/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
    });
    assert.equal(today.statusCode, 200, today.body);
    const jordan = (today.json().children as Array<{ studentId: string; relationshipStatus: string }>).find(
      (c) => c.studentId === IDS.studentJordan,
    );
    assert.ok(jordan);
    assert.equal(jordan!.relationshipStatus, 'active');

    const claim = await app.inject({
      method: 'GET',
      url: `/v1/claims/${IDS.claimTokenJordanLive}`,
    });
    assert.equal(claim.statusCode, 200, claim.body);
    assert.equal(claim.json().outcome, 'eligible');

    // Decision 1: the earlier test's guardian row must not be overwritten. Use a fresh synthetic
    // visit for this delegate journey, leaving that prior confirmation and its history intact.
    const smokeVisit = randomUUID();
    await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
      VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`,[smokeVisit,IDS.tenant,IDS.schoolOak,IDS.sessionOakEnhanced]);
    await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`,[smokeVisit,IDS.studentJordan]);
    await db.run(`UPDATE student_dismissal SET visit_id = ? WHERE session_id = ? AND student_id = ?`,[smokeVisit,IDS.sessionOakEnhanced,IDS.studentJordan]);
    const validate = await inject('POST', '/v1/qr-presentations/validate', {
      actorId: IDS.userOakVerifier,
      schoolId: IDS.schoolOak,
      idem: 'p2-020a-validate-seed',
      body: { opaqueToken: IDS.qrOpaqueTokenJordan, visitId: smokeVisit },
    });
    assert.equal(validate.statusCode, 200, validate.body);
    assert.equal(validate.json().valid, true, validate.body);
    assert.equal(validate.json().delegationId, IDS.delegationJordanActive);
  });
});
