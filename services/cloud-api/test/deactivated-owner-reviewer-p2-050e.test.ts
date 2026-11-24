/**
 * TASK-P2-050e — defect fix (Coordinator-approved), not policy.
 * A user whose app_user.deactivated_at is set must not be accepted:
 *  1) as owner-at-create: POST /v1/exceptions ownerUserId -> 422 OWNER_NOT_STAFF (that route's
 *     existing ineligible-owner code), nothing written. Nothing else about owner-at-create changes.
 *     The create-time secondaryReviewerUserId check (422 REVIEWER_NOT_QUALIFIED) uses the same helper.
 *  2) as secondary reviewer: refused at approval (403 ROLE_DENIED, the existing reviewer-eligibility
 *     code), nothing written; an approval by a user deactivated later does not count at resolve
 *     (409 SECONDARY_APPROVAL_INVALID) and the secondary-review read shows reviewerStillEligible=false.
 * Auth already rejects a deactivated actor (401 UNAUTHENTICATED); the data-layer check is tested by
 * calling the service directly with that actor's context.
 * Synthetic, test-local identities only. Nothing added to the Oak seed; userOakRcc unchanged.
 * RG-016 open, SEC-004 open.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';
import type { ActorContext } from '../src/auth/actor.js';
import { approveExceptionSecondary, assertSecondaryApprovalGate } from '../src/services/exceptionsService.js';
import { ApiError } from '../src/util/errors.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const CREATOR = '33333333-3333-4333-8333-333333500e01'; // exception_operator, creates cases
const OWNER_ACTIVE = '33333333-3333-4333-8333-333333500e02'; // exception_operator (P2-059a eligible)
const OWNER_DEACT = '33333333-3333-4333-8333-333333500e03'; // staff, app_user deactivated
const PROPOSER = '33333333-3333-4333-8333-333333500e04'; // exception_operator
const REVIEWER_DEACT = '33333333-3333-4333-8333-333333500e05'; // exception_operator, app_user deactivated
const REVIEWER_LATER = '33333333-3333-4333-8333-333333500e06'; // exception_operator, deactivated after approving
const REVIEWER_OK = '33333333-3333-4333-8333-333333500e07'; // exception_operator, stays active
const RESOLVER = '33333333-3333-4333-8333-333333500e08'; // exception_operator
const ADMIN = '33333333-3333-4333-8333-333333500e09'; // school_admin (sessions)
const REVIEWER_DEACT_ADMIN = '33333333-3333-4333-8333-333333500e0a'; // school_admin, app_user deactivated

/** KEEP: historical deactivation timestamp, not a session/schoolDate. */
const DEACTIVATED_AT = '2026-10-09T12:00:00.000Z';

function ctx(actorId: string, roles = ['exception_operator']): ActorContext {
  return { actorId, tenantId: IDS.tenant, schoolId: IDS.schoolOak, roles, displayName: 'synthetic', membershipVersion: 1 };
}

for (const driver of TEST_DRIVERS) {
  describe(`P2-050e deactivated owner-at-create and secondary reviewer (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let sessionId = '';

    const inject = (method: 'GET' | 'POST', url: string, actorId: string, body?: unknown) =>
      app.inject({ method, url, headers: authHeaders(actorId, IDS.schoolOak, randomUUID()), payload: body as object | undefined });

    async function insertUser(id: string, roles: string[], deactivatedAt: string | null = null) {
      await db.run(`INSERT INTO app_user (id, display_name, email, deactivated_at) VALUES (?, ?, ?, ?)`, [
        id,
        `P2-050e ${roles.join('+')}`,
        `${id.slice(-8)}@synthetic.invalid`,
        deactivatedAt,
      ]);
      // Membership stays active: only app_user.deactivated_at is set (the P2-050e gap).
      await db.run(
        `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(roles)],
      );
    }

    async function setUserDeactivated(id: string, at: string | null) {
      await db.run(`UPDATE app_user SET deactivated_at = ? WHERE id = ?`, [at, id]);
    }

    async function count(sql: string, params: unknown[] = []): Promise<number> {
      const row = await db.get<{ c: number }>(sql, params as string[]);
      return Number(row?.c ?? 0);
    }

    async function version(caseId: string): Promise<number> {
      const row = await db.get<{ version: number }>(`SELECT version FROM exception_case WHERE id = ?`, [caseId]);
      return Number(row?.version);
    }

    async function globalCounts() {
      return {
        cases: await count(`SELECT COUNT(*) AS c FROM exception_case`),
        audits: await count(`SELECT COUNT(*) AS c FROM audit_event`),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
        approvals: await count(`SELECT COUNT(*) AS c FROM exception_secondary_approval`),
      };
    }

    async function snapshot(caseId: string) {
      const c = await db.get<{ version: number; owner_user_id: string | null; state: string }>(
        `SELECT version, owner_user_id, state FROM exception_case WHERE id = ?`,
        [caseId],
      );
      return {
        version: Number(c?.version),
        owner: c?.owner_user_id == null ? null : String(c.owner_user_id),
        state: String(c?.state),
        approvals: await count(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [caseId]),
        audits: await count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ?`, [caseId]),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event WHERE aggregate_id = ?`, [caseId]),
      };
    }

    async function newCase(extra: Record<string, unknown> = {}) {
      return inject('POST', '/v1/exceptions', CREATOR, {
        sessionId,
        type: 'custody_restriction',
        severity: 'critical',
        reason: 'Synthetic P2-050e case.',
        ...extra,
      });
    }

    async function newCaseId(): Promise<string> {
      const res = await newCase();
      assert.equal(res.statusCode, 201, res.body);
      return res.json().exceptionId as string;
    }

    async function propose(caseId: string): Promise<string> {
      const res = await inject('POST', `/v1/exceptions/${caseId}/resolution-proposals`, PROPOSER, {
        expectedVersion: await version(caseId),
        proposedResolution: 'retain_missing_student',
      });
      assert.equal(res.statusCode, 201, res.body);
      return res.json().proposal.proposalId as string;
    }

    async function approve(caseId: string, proposalId: string, actorId: string) {
      return inject('POST', `/v1/exceptions/${caseId}/secondary-approvals`, actorId, {
        expectedVersion: await version(caseId),
        proposalId,
      });
    }

    async function gate(caseId: string) {
      // The resolve route runs this gate inside its write transaction; mirror that here.
      await db.transaction(() => assertSecondaryApprovalGate(db, ctx(RESOLVER), caseId, 'retain_missing_student'));
    }

    async function expectGate(caseId: string, code: string) {
      await assert.rejects(gate(caseId), (err: unknown) => err instanceof ApiError && err.code === code);
    }

    async function review(caseId: string) {
      const read = await inject('GET', `/v1/exceptions/${caseId}/secondary-review`, RESOLVER);
      assert.equal(read.statusCode, 200, read.body);
      return read.json();
    }

    before(async () => {
      db =
        await openTestDb(driver);
      for (const id of [CREATOR, PROPOSER, REVIEWER_LATER, REVIEWER_OK, RESOLVER]) await insertUser(id, ['exception_operator']);
      await insertUser(OWNER_ACTIVE, ['exception_operator']);
      await insertUser(OWNER_DEACT, ['exception_operator'], DEACTIVATED_AT);
      await insertUser(REVIEWER_DEACT, ['exception_operator'], DEACTIVATED_AT);
      await insertUser(REVIEWER_DEACT_ADMIN, ['school_admin'], DEACTIVATED_AT);
      await insertUser(ADMIN, ['school_admin']);
      app = await buildApp(db);
      await app.ready();
      const create = await inject('POST', '/v1/sessions', ADMIN, {
        schoolId: IDS.schoolOak,
        schoolDate: schoolDateOffset(1),
        mode: 'STANDARD',
        policyRevision: 1,
      });
      assert.equal(create.statusCode, 201, create.body);
      sessionId = create.json().sessionId as string;
      const start = await inject('POST', `/v1/sessions/${sessionId}/start`, ADMIN, { expectedVersion: 1 });
      assert.equal(start.statusCode, 200, start.body);
    });

    after(async () => {
      await app.close();
      await db.close();
    });

    it('create with a deactivated owner -> 422 OWNER_NOT_STAFF, nothing written', async () => {
      const before = await globalCounts();
      const res = await newCase({ ownerUserId: OWNER_DEACT });
      assert.equal(res.statusCode, 422, res.body);
      assert.equal(res.json().code, 'OWNER_NOT_STAFF');
      assert.deepEqual(await globalCounts(), before, 'rejected create wrote something');
      assert.equal(await count(`SELECT COUNT(*) AS c FROM exception_case WHERE owner_user_id = ?`, [OWNER_DEACT]), 0);
    });

    it('create with an active owner is unchanged (201, in_progress, owner set); omitted owner stays open/null', async () => {
      const res = await newCase({ ownerUserId: OWNER_ACTIVE });
      assert.equal(res.statusCode, 201, res.body);
      assert.equal(res.json().ownerUserId, OWNER_ACTIVE);
      assert.equal(res.json().status, 'in_progress');
      const none = await newCase();
      assert.equal(none.statusCode, 201, none.body);
      assert.equal(none.json().ownerUserId, null);
      assert.equal(none.json().status, 'open');
    });

    it('create with a deactivated secondaryReviewerUserId -> 422 REVIEWER_NOT_QUALIFIED, nothing written', async () => {
      const before = await globalCounts();
      const res = await newCase({ secondaryReviewerUserId: REVIEWER_DEACT });
      assert.equal(res.statusCode, 422, res.body);
      assert.equal(res.json().code, 'REVIEWER_NOT_QUALIFIED');
      assert.deepEqual(await globalCounts(), before);
      const ok = await newCase({ secondaryReviewerUserId: REVIEWER_OK });
      assert.equal(ok.statusCode, 201, ok.body);
    });

    it('owner deactivated after a successful create: a new create naming them is refused (eligibility is live)', async () => {
      const temp = '33333333-3333-4333-8333-333333500e0b';
      await insertUser(temp, ['exception_operator']);
      const ok = await newCase({ ownerUserId: temp });
      assert.equal(ok.statusCode, 201, ok.body);
      await setUserDeactivated(temp, DEACTIVATED_AT);
      const before = await globalCounts();
      const res = await newCase({ ownerUserId: temp });
      assert.equal(res.statusCode, 422, res.body);
      assert.equal(res.json().code, 'OWNER_NOT_STAFF');
      assert.deepEqual(await globalCounts(), before);
    });

    it('deactivated reviewer: auth rejects over HTTP (401); at the data layer approval -> 403 ROLE_DENIED, nothing written', async () => {
      const caseId = await newCaseId();
      const proposalId = await propose(caseId);
      const before = await snapshot(caseId);
      const http = await approve(caseId, proposalId, REVIEWER_DEACT);
      assert.equal(http.statusCode, 401, http.body);
      assert.deepEqual(await snapshot(caseId), before);
      for (const [id, roles] of [
        [REVIEWER_DEACT, ['exception_operator']],
        [REVIEWER_DEACT_ADMIN, ['school_admin']],
      ] as const) {
        await assert.rejects(
          approveExceptionSecondary(db, ctx(id, [...roles]), caseId, { expectedVersion: await version(caseId), proposalId }),
          (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'ROLE_DENIED',
        );
        assert.deepEqual(await snapshot(caseId), before, `${id} approval changed state`);
      }
      await expectGate(caseId, 'SECONDARY_APPROVAL_REQUIRED');
      // An active independent reviewer is unaffected.
      const ok = await approve(caseId, proposalId, REVIEWER_OK);
      assert.equal(ok.statusCode, 201, ok.body);
      await gate(caseId);
    });

    it('approve, then deactivate the reviewer, then resolve -> SECONDARY_APPROVAL_INVALID; read shows not eligible', async () => {
      const caseId = await newCaseId();
      const proposalId = await propose(caseId);
      const ok = await approve(caseId, proposalId, REVIEWER_LATER);
      assert.equal(ok.statusCode, 201, ok.body);
      await gate(caseId);
      const pre = await review(caseId);
      const apPre = pre.approvals.find((x: { reviewerUserId: string }) => x.reviewerUserId === REVIEWER_LATER);
      assert.equal(apPre.reviewerStillEligible, true);
      assert.equal(pre.approvedForCurrentRevision, true);

      await setUserDeactivated(REVIEWER_LATER, DEACTIVATED_AT);
      const before = await snapshot(caseId);
      await expectGate(caseId, 'SECONDARY_APPROVAL_INVALID');
      assert.deepEqual(await snapshot(caseId), before, 'rejected gate changed state');
      const post = await review(caseId);
      const ap = post.approvals.find((x: { reviewerUserId: string }) => x.reviewerUserId === REVIEWER_LATER);
      assert.equal(ap.valid, true, 'the approval row itself is untouched');
      assert.equal(ap.reviewerStillEligible, false);
      assert.equal(post.approvedForCurrentRevision, false);

      // A different active reviewer can still approve, and the gate then passes.
      const other = await approve(caseId, proposalId, REVIEWER_OK);
      assert.equal(other.statusCode, 201, other.body);
      await gate(caseId);
      await setUserDeactivated(REVIEWER_LATER, null);
    });

    it('reactivating the user restores eligibility (computed live, nothing persisted by the read)', async () => {
      const caseId = await newCaseId();
      const proposalId = await propose(caseId);
      const ok = await approve(caseId, proposalId, REVIEWER_LATER);
      assert.equal(ok.statusCode, 201, ok.body);
      await setUserDeactivated(REVIEWER_LATER, DEACTIVATED_AT);
      await expectGate(caseId, 'SECONDARY_APPROVAL_INVALID');
      await setUserDeactivated(REVIEWER_LATER, null);
      await gate(caseId);
      const read = await review(caseId);
      assert.equal(read.approvedForCurrentRevision, true);
    });

    it('existing separation still holds: proposer -> 403 SELF_APPROVAL_FORBIDDEN', async () => {
      const caseId = await newCaseId();
      const proposalId = await propose(caseId);
      const res = await approve(caseId, proposalId, PROPOSER);
      assert.equal(res.statusCode, 403, res.body);
      assert.equal(res.json().code, 'SELF_APPROVAL_FORBIDDEN');
    });
  });
}
