/**
 * TASK-P2-103 PF-1 (QA P2-091 dry run J2.02, J2S.02, J3.10): every date/time field on Delegation,
 * PickupPlan and PickupPlanChangeRequest responses is ISO-8601 on every driver.
 * On pg/PGlite, TIMESTAMPTZ/DATE columns come back as JS Date; String(Date) is the server-local
 * "Sun Oct 25 2026 15:28:56 GMT-0500 (Central Daylight Time)" text (same class as the earlier
 * expiresAt bug and the P2-094 Delegation DTO fix 5877e99).
 * Routes: delegations create / list / by-id / revoke; pickup-plans list / detail;
 * change-requests create (applied + pending) / guardian list / school list / decide / cancel.
 * Each body is walked: every *At / windowStart / windowEnd value must be a UTC date-time
 * (toISOString form) and every *Date value YYYY-MM-DD; the DTOs are also validated against
 * openapi.yaml (ajv-formats date / date-time). Authorization unchanged (same actors as P2-029a).
 * Drivers: sqljs + PGlite; RG_TEST_TCP_PG=1 adds a throwaway TCP pg (guarded harness). Synthetic only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';
import { contractErrors } from './helpers/contractSchema.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME_KEY = /(At|^windowStart|^windowEnd)$/;
const DATE_KEY = /Date$/;

/** Walk a JSON body; return every date/time field that is not ISO-8601. */
function nonIso(body: unknown, path = '$'): string[] {
  const bad: string[] = [];
  if (Array.isArray(body)) body.forEach((v, i) => bad.push(...nonIso(v, `${path}[${i}]`)));
  else if (body && typeof body === 'object') {
    for (const [k, v] of Object.entries(body)) {
      const p = `${path}.${k}`;
      if (v !== null && typeof v !== 'object') {
        if (TIME_KEY.test(k) && !ISO.test(String(v))) bad.push(`${p}=${String(v)}`);
        else if (DATE_KEY.test(k) && !DAY.test(String(v))) bad.push(`${p}=${String(v)}`);
      } else bad.push(...nonIso(v, p));
    }
  }
  return bad;
}

for (const driver of TEST_DRIVERS) {
  describe(`P2-103 PF-1 ISO-8601 date/time on delegation + pickup-plan DTOs (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    const seen: Array<[string, unknown]> = [];
    const call = async (method: 'GET' | 'POST', url: string, actorId: string, payload?: object) => {
      const r = await app.inject({
        method, url, payload,
        headers: authHeaders(actorId, IDS.schoolOak, method === 'POST' ? randomUUID() : undefined),
      });
      seen.push([`${method} ${url}`, r.json()]);
      return r;
    };
    const assertIso = (what: string, body: unknown) => assert.deepEqual(nonIso(body), [], `${what}: non-ISO fields`);

    before(async () => {
      db = await openTestDb(driver);
      // Give both seeded plans a pickup window so PickupPlan.windowStart/windowEnd are exercised.
      for (const id of [IDS.planJordan, IDS.planRiley]) {
        await db.run(`UPDATE pickup_plan SET window_start = ?, window_end = ? WHERE id = ?`,
          [`${SEED_SCHOOL_DATE}T20:00:00.000Z`, `${SEED_SCHOOL_DATE}T21:15:00.000Z`, id]);
      }
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    it('delegations: create, list, by-id and revoke', async () => {
      const windowStart = `${schoolDateOffset(1)}T21:00:00.000Z`;
      const windowEnd = '2099-12-01T21:40:00.000Z'; // KEEP: far-future window end, not a session schoolDate
      const created = await call('POST', '/v1/delegations', IDS.userOakGuardianAvery, {
        studentId: IDS.studentJordan, schoolDate: schoolDateOffset(1), windowStart, windowEnd,
        delegateName: 'P2103 Delegate', delegateContact: '+15555551031', consentAcknowledged: true,
      });
      assert.equal(created.statusCode, 201, created.body);
      const c = created.json();
      assertIso('create', c);
      assert.equal(c.claimExpiresAt, windowEnd);
      const list = await call('GET', '/v1/delegations', IDS.userOakGuardianAvery);
      assert.equal(list.statusCode, 200, list.body);
      assertIso('list', list.json());
      const byId = await call('GET', `/v1/delegations/${c.delegationId}`, IDS.userOakGuardianAvery);
      assert.equal(byId.statusCode, 200, byId.body);
      assertIso('by-id', byId.json());
      assert.equal(contractErrors('Delegation', byId.json()), null);
      for (const d of list.json().delegations as unknown[]) assert.equal(contractErrors('Delegation', d), null);
      const revoked = await call('POST', `/v1/delegations/${c.delegationId}/revoke`, IDS.userOakGuardianAvery,
        { expectedVersion: Number(c.version), reason: 'P2-103 synthetic revoke' });
      assert.equal(revoked.statusCode, 200, revoked.body);
      assertIso('revoke', revoked.json());
    });

    it('pickup plans: list and detail carry ISO windowStart/windowEnd and YYYY-MM-DD planDate', async () => {
      const list = await call('GET', `/v1/pickup-plans?schoolDate=${SEED_SCHOOL_DATE}`, IDS.userOakGuardianAvery);
      assert.equal(list.statusCode, 200, list.body);
      assertIso('plans list', list.json());
      const plans = list.json().plans as Array<Record<string, unknown>>;
      assert.ok(plans.length >= 1);
      for (const p of plans) {
        assert.equal(p.windowStart, `${SEED_SCHOOL_DATE}T20:00:00.000Z`);
        assert.equal(contractErrors('PickupPlan', p), null);
      }
      const detail = await call('GET', `/v1/pickup-plans/${IDS.studentJordan}?schoolDate=${SEED_SCHOOL_DATE}`, IDS.userOakGuardianAvery);
      assert.equal(detail.statusCode, 200, detail.body);
      assertIso('plan detail', detail.json());
      assert.equal(contractErrors('PickupPlanDetailResponse', detail.json()), null);
    });

    it('change requests: create (pending + applied), guardian list, school list, decide and cancel', async () => {
      const create = (studentId: string, forceCutoffClass: string, toMethod = 'bus') =>
        call('POST', `/v1/pickup-plans/${studentId}/change-requests`, IDS.userOakGuardianAvery,
          { schoolDate: SEED_SCHOOL_DATE, toMethod, reason: 'P2-103 synthetic', forceCutoffClass });
      const pendingJ = await create(IDS.studentJordan, 'cutoff-passed-school-review');
      assert.equal(pendingJ.statusCode, 201, pendingJ.body);
      const pendingR = await create(IDS.studentRiley, 'cutoff-passed-school-review');
      assert.equal(pendingR.statusCode, 201, pendingR.body);
      const cj = pendingJ.json().changeRequest;
      const cr = pendingR.json().changeRequest;

      const decided = await call('POST', `/v1/pickup-plan-change-requests/${cj.changeRequestId}/decide`, IDS.userOakAdmin,
        { decision: 'approve', expectedVersion: Number(cj.version) });
      assert.equal(decided.statusCode, 200, decided.body);
      assert.ok(decided.json().changeRequest.decidedAt, 'decidedAt set on decide');
      const cancelled = await call('POST', `/v1/pickup-plan-change-requests/${cr.changeRequestId}/cancel`, IDS.userOakGuardianAvery,
        { expectedVersion: Number(cr.version), reason: 'P2-103 synthetic cancel' });
      assert.equal(cancelled.statusCode, 200, cancelled.body);
      assert.ok(cancelled.json().changeRequest.decidedAt, 'decidedAt set on cancel');
      const applied = await create(IDS.studentRiley, 'within-cutoff', 'walker');
      assert.equal(applied.statusCode, 201, applied.body);
      assert.ok(applied.json().plan, 'applied change returns the plan');

      const gList = await call('GET', `/v1/pickup-plans/${IDS.studentRiley}/change-requests?schoolDate=${SEED_SCHOOL_DATE}`, IDS.userOakGuardianAvery);
      assert.equal(gList.statusCode, 200, gList.body);
      const sList = await call('GET', `/v1/pickup-plan-change-requests?schoolDate=${SEED_SCHOOL_DATE}`, IDS.userOakAdmin);
      assert.equal(sList.statusCode, 200, sList.body);

      for (const [what, r] of [['create pending', pendingJ], ['decide', decided], ['cancel', cancelled], ['create applied', applied], ['guardian list', gList], ['school list', sList]] as const) {
        const body = r.json();
        assertIso(what, body);
        const crs: unknown[] = body.changeRequest ? [body.changeRequest] : (body.changeRequests ?? []);
        assert.ok(crs.length >= 1, `${what}: has change requests`);
        for (const x of crs) assert.equal(contractErrors('PickupPlanChangeRequest', x), null, what);
        if (body.plan) assert.equal(contractErrors('PickupPlan', body.plan), null, `${what}.plan`);
      }
    });

    it('every recorded body (all routes above) is ISO-8601 throughout', () => {
      assert.ok(seen.length >= 12);
      for (const [what, body] of seen) assertIso(what, body);
    });
  });
}
