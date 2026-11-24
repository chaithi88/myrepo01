/**
 * TASK-P2-048d — Security NEW-1 (high priority). No new policy.
 * An approver may not be anyone who was the case owner at the time the current proposal was
 * created or at any time after (Chandra's rule: ownership never allows approving one's own
 * secondary review). Past owners come from the exception_owner_assign audit history plus the
 * create-time owner. Checked at approval (403 SELF_APPROVAL_FORBIDDEN, nothing written) and at
 * resolve (SECONDARY_APPROVAL_INVALID). Existing codes only.
 * Synthetic, test-local identities only. Nothing added to the Oak seed; userOakRcc unchanged.
 * retain_missing_student stays non-executable. RG-016 open, SEC-004 open.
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
import type { ActorContext } from '../src/auth/actor.js';
import { assertSecondaryApprovalGate } from '../src/services/exceptionsService.js';
import { ApiError } from '../src/util/errors.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const CREATOR = '33333333-3333-4333-8333-3333334d4801'; // exception_operator, creates cases
const O1 = '33333333-3333-4333-8333-3333334d4802'; // exception_operator, owner
const O2 = '33333333-3333-4333-8333-3333334d4803'; // exception_operator, owner
const O3 = '33333333-3333-4333-8333-3333334d4804'; // exception_operator, owner
const PROPOSER = '33333333-3333-4333-8333-3333334d4805'; // exception_operator
const REVIEWER = '33333333-3333-4333-8333-3333334d4806'; // exception_operator
const RESOLVER = '33333333-3333-4333-8333-3333334d4807'; // exception_operator
const ADMIN = '33333333-3333-4333-8333-3333334d4808'; // school_admin (sessions, owner assignment)

function ctx(actorId: string, roles = ['exception_operator']): ActorContext {
  return { actorId, tenantId: IDS.tenant, schoolId: IDS.schoolOak, roles, displayName: 'synthetic', membershipVersion: 1 };
}

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-048d past-owner approval separation (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let sessionId = '';

    const inject = (method: 'GET' | 'POST', url: string, actorId: string, body?: unknown) =>
      app.inject({ method, url, headers: authHeaders(actorId, IDS.schoolOak, randomUUID()), payload: body as object | undefined });

    async function insertUser(id: string, roles: string[]) {
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
        id,
        `P2-048d ${roles.join('+')}`,
        `${id.slice(-8)}@synthetic.invalid`,
      ]);
      await db.run(
        `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(roles)],
      );
    }

    async function count(sql: string, params: unknown[] = []): Promise<number> {
      const row = await db.get<{ c: number }>(sql, params as string[]);
      return Number(row?.c ?? 0);
    }

    async function version(caseId: string): Promise<number> {
      const row = await db.get<{ version: number }>(`SELECT version FROM exception_case WHERE id = ?`, [caseId]);
      return Number(row?.version);
    }

    async function newCase(owner: string): Promise<string> {
      const res = await inject('POST', '/v1/exceptions', CREATOR, {
        sessionId,
        type: 'custody_restriction',
        severity: 'critical',
        reason: 'Synthetic P2-048d case.',
        ownerUserId: owner,
      });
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

    async function assignOwner(caseId: string, actorId: string, ownerUserId: string) {
      const res = await inject('POST', `/v1/exceptions/${caseId}/owner`, actorId, {
        expectedVersion: await version(caseId),
        ownerUserId,
        reason: 'Synthetic P2-048d reassignment.',
      });
      assert.equal(res.statusCode, 200, res.body);
      assert.equal(res.json().assignment.newOwnerUserId, ownerUserId);
    }

    async function approve(caseId: string, proposalId: string, actorId: string) {
      return inject('POST', `/v1/exceptions/${caseId}/secondary-approvals`, actorId, {
        expectedVersion: await version(caseId),
        proposalId,
      });
    }

    async function gate(caseId: string, resolverId = RESOLVER) {
      // The resolve route runs this gate inside its write transaction; mirror that here.
      await db.transaction(() => assertSecondaryApprovalGate(db, ctx(resolverId), caseId, 'retain_missing_student'));
    }

    async function expectGate(caseId: string, code: string) {
      await assert.rejects(gate(caseId), (err: unknown) => err instanceof ApiError && err.code === code);
    }

    async function snapshot(caseId: string) {
      const c = await db.get<{ version: number; owner_user_id: string; state: string }>(
        `SELECT version, owner_user_id, state FROM exception_case WHERE id = ?`,
        [caseId],
      );
      return {
        version: Number(c?.version),
        owner: String(c?.owner_user_id),
        state: String(c?.state),
        approvals: await count(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [caseId]),
        validApprovals: await count(
          `SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ? AND valid = 1`,
          [caseId],
        ),
        audits: await count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ?`, [caseId]),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event WHERE aggregate_id = ?`, [caseId]),
      };
    }

    before(async () => {
      db =
        driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      for (const id of [CREATOR, O1, O2, O3, PROPOSER, REVIEWER, RESOLVER]) await insertUser(id, ['exception_operator']);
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

    it('Security NEW-1 repro: owner reassigns the case away, then approves → 403 SELF_APPROVAL_FORBIDDEN, nothing written', async () => {
      const caseId = await newCase(O1);
      const proposalId = await propose(caseId);
      // The owner (an exception_operator) hands the case to someone else...
      await assignOwner(caseId, O1, O2);
      const before = await snapshot(caseId);
      assert.equal(before.owner, O2);
      // ...and then tries to approve the secondary review of their own case.
      const res = await approve(caseId, proposalId, O1);
      assert.equal(res.statusCode, 403, res.body);
      assert.equal(res.json().code, 'SELF_APPROVAL_FORBIDDEN');
      assert.match(res.json().message, /owner/);
      assert.deepEqual(await snapshot(caseId), before, 'rejected approval changed state');
      assert.equal(before.approvals, 0);
      // Resolve gate: there is still no approval to count.
      await expectGate(caseId, 'SECONDARY_APPROVAL_REQUIRED');
      // An independent reviewer is unaffected.
      const ok = await approve(caseId, proposalId, REVIEWER);
      assert.equal(ok.statusCode, 201, ok.body);
      await gate(caseId);
    });

    it('owner at proposal time who reassigned before approving (owner taken from audit history) → 403', async () => {
      const caseId = await newCase(O1);
      await assignOwner(caseId, ADMIN, O2); // before the proposal: O2 owns at proposal time
      const proposalId = await propose(caseId);
      await assignOwner(caseId, ADMIN, O3); // after the proposal
      const before = await snapshot(caseId);
      const res = await approve(caseId, proposalId, O2);
      assert.equal(res.statusCode, 403, res.body);
      assert.equal(res.json().code, 'SELF_APPROVAL_FORBIDDEN');
      assert.deepEqual(await snapshot(caseId), before);
      // Current owner still forbidden (existing behavior).
      const cur = await approve(caseId, proposalId, O3);
      assert.equal(cur.statusCode, 403, cur.body);
      assert.equal(cur.json().code, 'SELF_APPROVAL_FORBIDDEN');
      assert.deepEqual(await snapshot(caseId), before);
    });

    it('legacy: create-time owner with no assignment audit before the proposal counts as owner from case creation → 403', async () => {
      const caseId = await newCase(O1);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ? AND action = 'exception_owner_assign'`, [caseId]), 0);
      const proposalId = await propose(caseId);
      await assignOwner(caseId, ADMIN, O2);
      const res = await approve(caseId, proposalId, O1);
      assert.equal(res.statusCode, 403, res.body);
      assert.equal(res.json().code, 'SELF_APPROVAL_FORBIDDEN');
    });

    it('approve, then become owner, then ownership moves away → resolve gate SECONDARY_APPROVAL_STALE (P2-059c invalidation)', async () => {
      const caseId = await newCase(O1);
      const proposalId = await propose(caseId);
      const ok = await approve(caseId, proposalId, REVIEWER);
      assert.equal(ok.statusCode, 201, ok.body);
      await gate(caseId);
      // P2-059c: any ownership change invalidates still-valid approvals.
      await assignOwner(caseId, ADMIN, REVIEWER);
      await expectGate(caseId, 'SECONDARY_APPROVAL_STALE');
      const read = await inject('GET', `/v1/exceptions/${caseId}/secondary-review`, RESOLVER);
      assert.equal(read.statusCode, 200, read.body);
      const a = read.json().approvals.find((x: { reviewerUserId: string }) => x.reviewerUserId === REVIEWER);
      assert.equal(a.valid, false);
      assert.ok(a.invalidatedAt != null);
      assert.equal(read.json().approvedForCurrentRevision, false);
      // A different independent reviewer can still approve and the gate then passes.
      const other = await approve(caseId, proposalId, O3);
      assert.equal(other.statusCode, 201, other.body);
      await gate(caseId);
    });

    it('an owner only BEFORE the current proposal was created (never after) may approve', async () => {
      const caseId = await newCase(O1);
      await assignOwner(caseId, ADMIN, O2);
      await assignOwner(caseId, ADMIN, O3);
      const proposalId = await propose(caseId);
      for (const pastOwner of [O1, O2]) {
        const read = await inject('GET', `/v1/exceptions/${caseId}/secondary-review`, RESOLVER);
        assert.equal(read.statusCode, 200, read.body);
        const res = await approve(caseId, proposalId, pastOwner);
        assert.equal(res.statusCode, 201, `${pastOwner}: ${res.body}`);
      }
      await gate(caseId);
    });

    it('a new proposal resets the window: a past owner is forbidden for the old proposal but may approve the new one', async () => {
      const caseId = await newCase(O1);
      const p1 = await propose(caseId);
      await assignOwner(caseId, ADMIN, O2);
      const denied = await approve(caseId, p1, O1);
      assert.equal(denied.statusCode, 403, denied.body);
      assert.equal(denied.json().code, 'SELF_APPROVAL_FORBIDDEN');
      const p2 = await propose(caseId);
      const ok = await approve(caseId, p2, O1);
      assert.equal(ok.statusCode, 201, ok.body);
      await gate(caseId);
      // The current owner is still forbidden on the new proposal.
      const cur = await approve(caseId, p2, O2);
      assert.equal(cur.statusCode, 403, cur.body);
      assert.equal(cur.json().code, 'SELF_APPROVAL_FORBIDDEN');
    });

    it('legacy rows without state_version fall back to timestamps and still forbid a post-proposal owner', async () => {
      const caseId = await newCase(O1);
      const proposalId = await propose(caseId);
      await assignOwner(caseId, ADMIN, O2);
      await db.run(`UPDATE audit_event SET state_version = NULL WHERE entity_id = ?`, [caseId]);
      const res = await approve(caseId, proposalId, O1);
      assert.equal(res.statusCode, 403, res.body);
      assert.equal(res.json().code, 'SELF_APPROVAL_FORBIDDEN');
    });

    it('proposer / creator separation and role gates are unchanged', async () => {
      const caseId = await newCase(O1);
      const proposalId = await propose(caseId);
      for (const [actorId, why] of [
        [PROPOSER, /proposer/],
        [CREATOR, /creator/],
        [O1, /owner/],
      ] as const) {
        const res = await approve(caseId, proposalId, actorId);
        assert.equal(res.statusCode, 403, res.body);
        assert.equal(res.json().code, 'SELF_APPROVAL_FORBIDDEN');
        assert.match(res.json().message, why);
      }
      const rcc = await approve(caseId, proposalId, IDS.userOakRcc);
      assert.equal(rcc.statusCode, 403, rcc.body);
      assert.equal(rcc.json().code, 'ROLE_DENIED');
      const ok = await approve(caseId, proposalId, REVIEWER);
      assert.equal(ok.statusCode, 201, ok.body);
      await assert.rejects(
        db.transaction(() => assertSecondaryApprovalGate(db, ctx(REVIEWER), caseId, 'retain_missing_student')),
        (err: unknown) => err instanceof ApiError && err.code === 'RESOLVER_IS_APPROVER',
      );
      await gate(caseId);
    });
  });
}
