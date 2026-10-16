/**
 * TASK-P2-029a — pickup-plan change cancellation.
 * Semantics: docs/architecture/PICKUP_PLAN_CHANGE_SEMANTICS.md (cdf8ea1).
 * Synthetic Avery / Casey / Jordan / Riley only. Signed synthetic Bearer.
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
import { outboxPayloads } from './helpers/dbNeutral.js';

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

async function planOf(studentId: string) {
  const res = await inject(
    'GET',
    `/v1/pickup-plans/${studentId}?schoolDate=${SEED_SCHOOL_DATE}`,
    { actorId: IDS.userOakGuardianAvery, schoolId: IDS.schoolOak },
  );
  assert.equal(res.statusCode, 200, res.body);
  return res.json().plan as { planId: string; method: string; version: number };
}

async function createPending(opts: {
  studentId: string;
  idem: string;
  toMethod?: string;
  reason?: string;
  forceCutoffClass?: 'within-cutoff' | 'cutoff-passed-school-review';
  actorId?: string;
}) {
  const res = await inject(
    'POST',
    `/v1/pickup-plans/${opts.studentId}/change-requests`,
    {
      actorId: opts.actorId ?? IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
      idem: opts.idem,
      body: {
        schoolDate: SEED_SCHOOL_DATE,
        toMethod: opts.toMethod ?? 'bus',
        reason: opts.reason ?? 'synthetic bus request',
        forceCutoffClass: opts.forceCutoffClass ?? 'within-cutoff',
      },
    },
  );
  assert.equal(res.statusCode, 201, res.body);
  return res.json() as {
    changeRequest: {
      changeRequestId: string;
      version: number;
      disposition: string;
      reason: string | null;
    };
    plan: { method: string; version: number; planId: string } | null;
  };
}

async function cancel(
  changeRequestId: string,
  opts: {
    actorId?: string;
    schoolId?: string;
    idem: string;
    expectedVersion?: number;
    reason?: string;
    extra?: Record<string, unknown>;
  },
) {
  const body: Record<string, unknown> = { ...(opts.extra ?? {}) };
  if (opts.expectedVersion !== undefined) body.expectedVersion = opts.expectedVersion;
  if (opts.reason !== undefined) body.reason = opts.reason;
  return inject('POST', `/v1/pickup-plan-change-requests/${changeRequestId}/cancel`, {
    actorId: opts.actorId ?? IDS.userOakGuardianAvery,
    schoolId: opts.schoolId ?? IDS.schoolOak,
    idem: opts.idem,
    body,
  });
}

async function outboxFor(changeRequestId: string) {
  return (await outboxPayloads(db, 'pickup-plan-change.cancelled')).filter(
    (p) => p.changeRequestId === changeRequestId,
  );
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

describe('P2-029a cancel pending change request', () => {
  it('guardian cancels own pending request; live plan unchanged; event emitted', async () => {
    const before = await planOf(IDS.studentJordan);
    const created = await createPending({
      studentId: IDS.studentJordan,
      idem: 'p2029a-create-jordan-bus',
      reason: 'switch to bus after cutoff',
    });
    assert.equal(created.changeRequest.disposition, 'pending_school_review');
    assert.equal(created.plan?.method, before.method);
    assert.equal(created.plan?.version, before.version);

    const res = await cancel(created.changeRequest.changeRequestId, {
      idem: 'p2029a-cancel-jordan',
      expectedVersion: created.changeRequest.version,
      reason: 'keeping car pickup',
    });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json();
    assert.equal(body.changeRequest.disposition, 'cancelled');
    assert.equal(body.changeRequest.version, created.changeRequest.version + 1);
    assert.equal(body.changeRequest.reason, 'switch to bus after cutoff');
    assert.equal(body.changeRequest.cancelReason, 'keeping car pickup');
    assert.equal(body.changeRequest.decidedByUserId, IDS.userOakGuardianAvery);
    assert.ok(body.changeRequest.decidedAt);
    assert.equal(body.plan.method, before.method);
    assert.equal(body.plan.version, before.version);
    assert.equal(body.plan.planId, before.planId);
    assert.match(body.policyNote, /not changed/i);
    assert.equal(JSON.stringify(body).includes('bay'), false);

    const after = await planOf(IDS.studentJordan);
    assert.equal(after.method, before.method);
    assert.equal(after.version, before.version);

    const events = await outboxFor(created.changeRequest.changeRequestId);
    assert.equal(events.length, 1);
    const ev = events[0]!;
    assert.equal(ev.disposition, 'cancelled');
    assert.equal(ev.previousDisposition, 'pending_school_review');
    assert.equal(ev.planUnchanged, true);
    assert.equal(ev.actorRole, 'guardian');
    assert.equal(ev.actorId, IDS.userOakGuardianAvery);
    assert.equal(ev.requestedByUserId, IDS.userOakGuardianAvery);
    assert.equal(ev.schoolTimezone, 'America/Chicago');
    assert.equal(ev.cancelReason, 'keeping car pickup');
    assert.equal(ev.reason, 'switch to bus after cutoff');
    assert.equal(ev.expectedVersion, 1);
    assert.equal(ev.version, 2);
    assert.equal(ev.planId, before.planId);
    assert.equal(ev.planVersion, before.version);
    assert.equal(ev.fromMethod, before.method);
    assert.equal(ev.toMethod, 'bus');
    assert.equal('bayId' in ev, false);

    const replay = await cancel(created.changeRequest.changeRequestId, {
      idem: 'p2029a-cancel-jordan',
      expectedVersion: created.changeRequest.version,
      reason: 'keeping car pickup',
    });
    assert.equal(replay.statusCode, 200, replay.body);
    assert.equal(replay.json().changeRequest.disposition, 'cancelled');
    assert.equal((await outboxFor(created.changeRequest.changeRequestId)).length, 1);

    const conflict = await cancel(created.changeRequest.changeRequestId, {
      idem: 'p2029a-cancel-jordan',
      expectedVersion: created.changeRequest.version,
      reason: 'different reason',
    });
    assert.equal(conflict.statusCode, 409, conflict.body);
    assert.equal(conflict.json().code, 'IDEMPOTENCY_CONFLICT');

    const listed = await inject(
      'GET',
      `/v1/pickup-plans/${IDS.studentJordan}/change-requests?schoolDate=${SEED_SCHOOL_DATE}`,
      { actorId: IDS.userOakGuardianAvery, schoolId: IDS.schoolOak },
    );
    assert.equal(listed.statusCode, 200, listed.body);
    const listBody = listed.json();
    assert.equal(listBody.timezone, 'America/Chicago');
    const item = (listBody.changeRequests as Array<Record<string, unknown>>).find(
      (r) => r.changeRequestId === created.changeRequest.changeRequestId,
    );
    assert.ok(item);
    assert.equal(item!.disposition, 'cancelled');
    assert.equal(item!.reason, 'switch to bus after cutoff');
    assert.equal(item!.cancelReason, 'keeping car pickup');
  });

  it('school_admin cancels a pending request; rcc can read cancelled but not cancel', async () => {
    const before = await planOf(IDS.studentRiley);
    const created = await createPending({
      studentId: IDS.studentRiley,
      idem: 'p2029a-create-riley-admin',
      reason: 'riley bus',
    });
    const res = await cancel(created.changeRequest.changeRequestId, {
      actorId: IDS.userOakAdmin,
      idem: 'p2029a-admin-cancel',
      expectedVersion: 1,
      reason: 'school withdrew review',
    });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().changeRequest.disposition, 'cancelled');
    assert.equal(res.json().changeRequest.decidedByUserId, IDS.userOakAdmin);
    assert.equal(res.json().plan.method, before.method);
    assert.equal(res.json().plan.version, before.version);
    const ev = (await outboxFor(created.changeRequest.changeRequestId))[0]!;
    assert.equal(ev.actorRole, 'school_admin');

    const staff = await inject(
      'GET',
      `/v1/pickup-plan-change-requests?schoolDate=${SEED_SCHOOL_DATE}&disposition=cancelled`,
      { actorId: IDS.userOakAdmin, schoolId: IDS.schoolOak },
    );
    assert.equal(staff.statusCode, 200, staff.body);
    assert.equal(staff.json().timezone, 'America/Chicago');
    const ids = (staff.json().changeRequests as Array<{ changeRequestId: string }>).map(
      (r) => r.changeRequestId,
    );
    assert.ok(ids.includes(created.changeRequest.changeRequestId));

    const rccRead = await inject(
      'GET',
      `/v1/pickup-plan-change-requests?disposition=cancelled&studentId=${IDS.studentRiley}`,
      { actorId: IDS.userOakRcc, schoolId: IDS.schoolOak },
    );
    assert.equal(rccRead.statusCode, 200, rccRead.body);
    assert.ok(
      (rccRead.json().changeRequests as Array<{ changeRequestId: string }>).some(
        (r) => r.changeRequestId === created.changeRequest.changeRequestId,
      ),
    );

    const rccCancel = await cancel(created.changeRequest.changeRequestId, {
      actorId: IDS.userOakRcc,
      idem: 'p2029a-rcc-cancel',
      expectedVersion: 2,
    });
    assert.equal(rccCancel.statusCode, 403, rccCancel.body);
    assert.equal(rccCancel.json().code, 'ROLE_DENIED');

    const guardianStaff = await inject('GET', '/v1/pickup-plan-change-requests', {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
    });
    assert.equal(guardianStaff.statusCode, 403, guardianStaff.body);
    assert.equal(guardianStaff.json().code, 'ROLE_DENIED');
  });

  it('allows cancel after cutoff and does not change the live plan', async () => {
    const before = await planOf(IDS.studentJordan);
    const created = await createPending({
      studentId: IDS.studentJordan,
      idem: 'p2029a-create-after-cutoff',
      toMethod: 'walker',
      forceCutoffClass: 'cutoff-passed-school-review',
      reason: 'late walker',
    });
    assert.equal(created.changeRequest.disposition, 'pending_school_review');
    const res = await cancel(created.changeRequest.changeRequestId, {
      idem: 'p2029a-cancel-after-cutoff',
      expectedVersion: 1,
    });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().changeRequest.cancelReason, null);
    assert.equal(res.json().changeRequest.reason, 'late walker');
    const after = await planOf(IDS.studentJordan);
    assert.equal(after.method, before.method);
    assert.equal(after.version, before.version);
  });
});

describe('P2-029a scope denials', () => {
  it('denies missing permission, other guardian, missing relationship, and cross-school', async () => {
    const created = await createPending({
      studentId: IDS.studentJordan,
      idem: 'p2029a-create-scope',
      reason: 'scope fixture',
    });
    const id = created.changeRequest.changeRequestId;

    const casey = await cancel(id, {
      actorId: IDS.userOakGuardianCasey,
      idem: 'p2029a-casey',
      expectedVersion: 1,
    });
    assert.equal(casey.statusCode, 403, casey.body);
    assert.equal(casey.json().code, 'PERMISSION_DENIED');

    const rel = await db.get<{ permissions_json: string; restriction_ref: string | null }>(
      `SELECT permissions_json, restriction_ref FROM guardian_student_relationship WHERE id = ?`,
      [IDS.relCaseyJordan],
    );
    assert.ok(rel);
    await db.run(
      `UPDATE guardian_student_relationship SET permissions_json = ? WHERE id = ?`,
      [JSON.stringify(['view_today', 'request_plan_change']), IDS.relCaseyJordan],
    );
    try {
      // P2-083 (RF-2): while the seed restriction_ref is set, a permitted Casey is refused first with
      // 409 PICKUP_RESTRICTED (no detail). Then clear it to keep the NOT_REQUEST_OWNER coverage.
      const restricted = await cancel(id, {
        actorId: IDS.userOakGuardianCasey,
        idem: 'p2029a-casey-restricted',
        expectedVersion: 1,
      });
      assert.equal(restricted.statusCode, 409, restricted.body);
      assert.equal(restricted.json().code, 'PICKUP_RESTRICTED');
      assert.doesNotMatch(restricted.body, /synthetic-restricted/);
      await db.run(`UPDATE guardian_student_relationship SET restriction_ref = NULL WHERE id = ?`, [IDS.relCaseyJordan]);
      const other = await cancel(id, {
        actorId: IDS.userOakGuardianCasey,
        idem: 'p2029a-casey-owner',
        expectedVersion: 1,
      });
      assert.equal(other.statusCode, 403, other.body);
      assert.equal(other.json().code, 'NOT_REQUEST_OWNER');
    } finally {
      await db.run(
        `UPDATE guardian_student_relationship SET permissions_json = ?, restriction_ref = ? WHERE id = ?`,
        [rel!.permissions_json, rel!.restriction_ref, IDS.relCaseyJordan],
      );
    }

    const alienId = randomUUID();
    await db.run(
      `INSERT INTO pickup_plan_change_request
        (id, tenant_id, school_id, student_id, plan_date, requested_by_user_id,
         from_method, to_method, disposition, cutoff_class, reason, version, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        alienId,
        IDS.tenant,
        IDS.schoolOak,
        IDS.studentAlice,
        SEED_SCHOOL_DATE,
        IDS.userOakGuardianAvery,
        'car',
        'bus',
        'pending_school_review',
        'within-cutoff',
        'unrelated',
        1,
        new Date().toISOString(),
      ],
    );
    const unrelated = await cancel(alienId, {
      idem: 'p2029a-unrelated',
      expectedVersion: 1,
    });
    assert.equal(unrelated.statusCode, 403, unrelated.body);
    assert.equal(unrelated.json().code, 'RELATIONSHIP_REQUIRED');

    const pineId = randomUUID();
    await db.run(
      `INSERT INTO pickup_plan_change_request
        (id, tenant_id, school_id, student_id, plan_date, requested_by_user_id,
         from_method, to_method, disposition, cutoff_class, reason, version, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        pineId,
        IDS.tenant,
        IDS.schoolPine,
        IDS.studentCarol,
        SEED_SCHOOL_DATE,
        IDS.userPineGuardian,
        'car',
        'bus',
        'pending_school_review',
        'within-cutoff',
        'pine',
        1,
        new Date().toISOString(),
      ],
    );
    const cross = await cancel(pineId, {
      actorId: IDS.userOakAdmin,
      idem: 'p2029a-cross-school',
      expectedVersion: 1,
    });
    assert.equal(cross.statusCode, 404, cross.body);
    assert.equal(cross.json().code, 'NOT_FOUND');
    assert.equal(JSON.stringify(cross.json()).includes(pineId), false);

    const still = await db.get<{ disposition: string }>(
      `SELECT disposition FROM pickup_plan_change_request WHERE id = ?`,
      [id],
    );
    assert.equal(still?.disposition, 'pending_school_review');
  });

  it('rejects bay fields', async () => {
    const created = await createPending({
      studentId: IDS.studentRiley,
      idem: 'p2029a-create-bay',
    });
    const res = await cancel(created.changeRequest.changeRequestId, {
      idem: 'p2029a-bay',
      expectedVersion: 1,
      extra: { bayId: 'bay-1' },
    });
    assert.equal(res.statusCode, 400, res.body);
    assert.equal(res.json().code, 'BAY_FORBIDDEN');
  });
});

describe('P2-029a terminal and concurrency', () => {
  it('409 ALREADY_DECIDED for applied, approved, rejected, and cancelled', async () => {
    const applied = await createPending({
      studentId: IDS.studentJordan,
      idem: 'p2029a-create-applied',
      toMethod: 'walker',
      forceCutoffClass: 'within-cutoff',
    });
    assert.equal(applied.changeRequest.disposition, 'applied');
    const appliedPlan = await planOf(IDS.studentJordan);
    const appliedCancel = await cancel(applied.changeRequest.changeRequestId, {
      idem: 'p2029a-cancel-applied',
      expectedVersion: 1,
    });
    assert.equal(appliedCancel.statusCode, 409, appliedCancel.body);
    assert.equal(appliedCancel.json().code, 'ALREADY_DECIDED');
    assert.match(appliedCancel.json().message, /applied/);
    assert.match(appliedCancel.json().message, /version 1/);
    assert.deepEqual(await planOf(IDS.studentJordan), appliedPlan);

    const pendingApprove = await createPending({
      studentId: IDS.studentRiley,
      idem: 'p2029a-create-approve',
      reason: 'approve me',
    });
    const planBeforeApprove = await planOf(IDS.studentRiley);
    const decided = await inject(
      'POST',
      `/v1/pickup-plan-change-requests/${pendingApprove.changeRequest.changeRequestId}/decide`,
      {
        actorId: IDS.userOakAdmin,
        schoolId: IDS.schoolOak,
        idem: 'p2029a-decide-approve',
        body: { decision: 'approve', expectedVersion: 1 },
      },
    );
    assert.equal(decided.statusCode, 200, decided.body);
    assert.equal(decided.json().changeRequest.disposition, 'approved');
    const planAfterApprove = await planOf(IDS.studentRiley);
    assert.equal(planAfterApprove.method, 'bus');
    assert.ok(planAfterApprove.version > planBeforeApprove.version);
    const cancelApproved = await cancel(pendingApprove.changeRequest.changeRequestId, {
      idem: 'p2029a-cancel-approved',
      expectedVersion: 2,
    });
    assert.equal(cancelApproved.statusCode, 409, cancelApproved.body);
    assert.equal(cancelApproved.json().code, 'ALREADY_DECIDED');
    assert.match(cancelApproved.json().message, /approved/);
    assert.deepEqual(await planOf(IDS.studentRiley), planAfterApprove);

    const pendingReject = await createPending({
      studentId: IDS.studentRiley,
      idem: 'p2029a-create-reject',
      reason: 'reject me',
    });
    const planBeforeReject = await planOf(IDS.studentRiley);
    const rejected = await inject(
      'POST',
      `/v1/pickup-plan-change-requests/${pendingReject.changeRequest.changeRequestId}/decide`,
      {
        actorId: IDS.userOakAdmin,
        schoolId: IDS.schoolOak,
        idem: 'p2029a-decide-reject',
        body: { decision: 'reject', expectedVersion: 1, reason: 'no' },
      },
    );
    assert.equal(rejected.statusCode, 200, rejected.body);
    assert.equal(rejected.json().changeRequest.disposition, 'rejected');
    assert.equal(rejected.json().changeRequest.reason, 'no');
    assert.deepEqual(await planOf(IDS.studentRiley), planBeforeReject);
    const cancelRejected = await cancel(pendingReject.changeRequest.changeRequestId, {
      idem: 'p2029a-cancel-rejected',
      expectedVersion: 2,
    });
    assert.equal(cancelRejected.statusCode, 409, cancelRejected.body);
    assert.equal(cancelRejected.json().code, 'ALREADY_DECIDED');
    assert.match(cancelRejected.json().message, /rejected/);
    assert.deepEqual(await planOf(IDS.studentRiley), planBeforeReject);

    const pending = await createPending({
      studentId: IDS.studentJordan,
      idem: 'p2029a-create-double-cancel',
    });
    const first = await cancel(pending.changeRequest.changeRequestId, {
      idem: 'p2029a-double-1',
      expectedVersion: 1,
      reason: 'once',
    });
    assert.equal(first.statusCode, 200, first.body);
    const second = await cancel(pending.changeRequest.changeRequestId, {
      idem: 'p2029a-double-2',
      expectedVersion: 2,
    });
    assert.equal(second.statusCode, 409, second.body);
    assert.equal(second.json().code, 'ALREADY_DECIDED');
    assert.match(second.json().message, /cancelled/);
    assert.match(second.json().message, /version 2/);
  });

  it('409 STALE_VERSION while still pending; missing expectedVersion is 422', async () => {
    const created = await createPending({
      studentId: IDS.studentJordan,
      idem: 'p2029a-create-stale',
    });
    const stale = await cancel(created.changeRequest.changeRequestId, {
      idem: 'p2029a-stale',
      expectedVersion: 9,
    });
    assert.equal(stale.statusCode, 409, stale.body);
    assert.equal(stale.json().code, 'STALE_VERSION');
    assert.match(stale.json().message, /version 1/);
    const row = await db.get<{ disposition: string; version: number }>(
      `SELECT disposition, version FROM pickup_plan_change_request WHERE id = ?`,
      [created.changeRequest.changeRequestId],
    );
    assert.equal(row?.disposition, 'pending_school_review');
    assert.equal(Number(row?.version), 1);
    assert.equal((await outboxFor(created.changeRequest.changeRequestId)).length, 0);

    const missing = await cancel(created.changeRequest.changeRequestId, {
      idem: 'p2029a-missing-version',
    });
    assert.equal(missing.statusCode, 422, missing.body);
    assert.equal(missing.json().code, 'VALIDATION');

    const decideMissing = await inject(
      'POST',
      `/v1/pickup-plan-change-requests/${created.changeRequest.changeRequestId}/decide`,
      {
        actorId: IDS.userOakAdmin,
        schoolId: IDS.schoolOak,
        idem: 'p2029a-decide-missing-version',
        body: { decision: 'approve' },
      },
    );
    assert.equal(decideMissing.statusCode, 422, decideMissing.body);
    assert.equal(decideMissing.json().code, 'VALIDATION');
    const still = await db.get<{ disposition: string }>(
      `SELECT disposition FROM pickup_plan_change_request WHERE id = ?`,
      [created.changeRequest.changeRequestId],
    );
    assert.equal(still?.disposition, 'pending_school_review');
  });

  it('decide wins then cancel does not revert; cancel wins then decide does not apply', async () => {
    const toApprove = await createPending({
      studentId: IDS.studentRiley,
      idem: 'p2029a-race-approve-create',
      toMethod: 'walker',
      forceCutoffClass: 'cutoff-passed-school-review',
      reason: 'late walker review',
    });
    const approved = await inject(
      'POST',
      `/v1/pickup-plan-change-requests/${toApprove.changeRequest.changeRequestId}/decide`,
      {
        actorId: IDS.userOakAdmin,
        schoolId: IDS.schoolOak,
        idem: 'p2029a-race-approve',
        body: { decision: 'approve', expectedVersion: 1 },
      },
    );
    assert.equal(approved.statusCode, 200, approved.body);
    const afterApprove = await planOf(IDS.studentRiley);
    assert.equal(afterApprove.method, 'walker');
    const lateCancel = await cancel(toApprove.changeRequest.changeRequestId, {
      idem: 'p2029a-race-late-cancel',
      expectedVersion: 1,
    });
    assert.equal(lateCancel.statusCode, 409, lateCancel.body);
    assert.equal(lateCancel.json().code, 'ALREADY_DECIDED');
    assert.deepEqual(await planOf(IDS.studentRiley), afterApprove);

    const toCancel = await createPending({
      studentId: IDS.studentJordan,
      idem: 'p2029a-race-cancel-create',
      toMethod: 'bus',
      reason: 'will cancel first',
    });
    const planBefore = await planOf(IDS.studentJordan);
    const cancelled = await cancel(toCancel.changeRequest.changeRequestId, {
      idem: 'p2029a-race-cancel-first',
      expectedVersion: 1,
      reason: 'withdraw',
    });
    assert.equal(cancelled.statusCode, 200, cancelled.body);
    const lateDecide = await inject(
      'POST',
      `/v1/pickup-plan-change-requests/${toCancel.changeRequest.changeRequestId}/decide`,
      {
        actorId: IDS.userOakAdmin,
        schoolId: IDS.schoolOak,
        idem: 'p2029a-race-late-decide',
        body: { decision: 'approve', expectedVersion: 2 },
      },
    );
    assert.equal(lateDecide.statusCode, 409, lateDecide.body);
    assert.equal(lateDecide.json().code, 'ALREADY_DECIDED');
    const planAfter = await planOf(IDS.studentJordan);
    assert.equal(planAfter.method, planBefore.method);
    assert.equal(planAfter.version, planBefore.version);
    assert.notEqual(planAfter.method, 'bus');
  });
});
