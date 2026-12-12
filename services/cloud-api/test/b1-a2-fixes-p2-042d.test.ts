/**
 * TASK-P2-042d — Security P2-042c follow-ups (no new policy).
 *  a) B1: approver approves a server-stored proposal written by someone else; separation from
 *     proposer, case creator, case owner, and the resolver.
 *  b) B1: server-owned evidence revision; client revision rejected; stale approval rejected at resolve.
 *  c) Ordering: 403 SELF_APPROVAL_FORBIDDEN before 409 NO_ELIGIBLE_REVIEWER.
 *  e) A disassociated visit with no vehicle/family is not batchable or releasable.
 *  f) A2: close/reopen integrity checks run in the write transaction; a forced failure rolls back.
 *  Migration 0014 is additive on Postgres.
 * Synthetic, test-local identities only. Nothing added to the Oak seed; userOakRcc unchanged.
 * retain_missing_student stays non-executable. RG-016 open.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import type { ActorContext } from '../src/auth/actor.js';
import { assertSecondaryApprovalGate } from '../src/services/exceptionsService.js';
import { ApiError } from '../src/util/errors.js';
import { reuseOrInsertDismissal, terminalizeSessionDismissals } from './helpers/startProvisionedRows.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');
const MIGRATION_0014 = fs.readFileSync(
  path.join(REPO_ROOT, 'database/migrations/0014_p2_042d_b1_resolution_proposal.sql'),
  'utf8',
);

const CREATOR = '33333333-3333-4333-8333-33333334d201'; // exception_operator, creates the case
const OWNER = '33333333-3333-4333-8333-33333334d202'; // exception_operator, case owner
const PROPOSER = '33333333-3333-4333-8333-33333334d203'; // exception_operator, writes the proposal
const REVIEWER = '33333333-3333-4333-8333-33333334d204'; // exception_operator, independent approver
const RESOLVER = '33333333-3333-4333-8333-33333334d205'; // exception_operator, independent resolver
const ADMIN = '33333333-3333-4333-8333-33333334d206'; // school_admin, session close/reopen
const RECON_ID = '0f0f0f0f-0000-4000-8000-00000004d201';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// Consecutive six-day span after the seed date, never equal to the seeded active session.
const DATE_1 = schoolDateOffset(1);
const DATE_2 = schoolDateOffset(2);
const DATE_3 = schoolDateOffset(3);
const DATE_4 = schoolDateOffset(4);
const DATE_5 = schoolDateOffset(5);
const DATE_6 = schoolDateOffset(6);

function ctx(actorId: string, roles = ['exception_operator']): ActorContext {
  return { actorId, tenantId: IDS.tenant, schoolId: IDS.schoolOak, roles, displayName: 'synthetic', membershipVersion: 1 };
}

async function expectCode(fn: () => Promise<unknown>, code: string) {
  await assert.rejects(fn, (err: unknown) => err instanceof ApiError && err.code === code);
}

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-042d (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;

    const inject = (method: 'GET' | 'POST', url: string, actorId: string, body?: unknown) =>
      app.inject({ method, url, headers: authHeaders(actorId, IDS.schoolOak, randomUUID()), payload: body as object | undefined });

    async function insertUser(id: string, roles: string[]) {
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
        id,
        `P2-042d ${roles.join('+')}`,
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

    async function newSession(schoolDate: string): Promise<string> {
      const create = await inject('POST', '/v1/sessions', ADMIN, {
        schoolId: IDS.schoolOak,
        schoolDate,
        mode: 'STANDARD',
        policyRevision: 1,
      });
      assert.equal(create.statusCode, 201, create.body);
      const sessionId = create.json().sessionId as string;
      const start = await inject('POST', `/v1/sessions/${sessionId}/start`, ADMIN, { expectedVersion: 1 });
      assert.equal(start.statusCode, 200, start.body);
      await terminalizeSessionDismissals(db, sessionId);
      return sessionId;
    }

    async function newCustodyCase(sessionId: string, creator = CREATOR, owner = OWNER): Promise<string> {
      const res = await inject('POST', '/v1/exceptions', creator, {
        sessionId,
        type: 'custody_restriction',
        severity: 'critical',
        reason: 'Synthetic P2-042d case.',
        ownerUserId: owner,
      });
      assert.equal(res.statusCode, 201, res.body);
      return res.json().exceptionId as string;
    }

    async function propose(caseId: string, expectedVersion: number, actorId = PROPOSER) {
      const res = await inject('POST', `/v1/exceptions/${caseId}/resolution-proposals`, actorId, {
        expectedVersion,
        proposedResolution: 'retain_missing_student',
      });
      assert.equal(res.statusCode, 201, res.body);
      return res.json().proposal as { proposalId: string; revision: number; evidenceRevision: string; proposerUserId: string };
    }

    const approve = (caseId: string, expectedVersion: number, proposalId: string, actorId: string, extra: Record<string, unknown> = {}) =>
      inject('POST', `/v1/exceptions/${caseId}/secondary-approvals`, actorId, { expectedVersion, proposalId, ...extra });

    let sessionId = '';

    before(async () => {
      db =
        driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      for (const id of [CREATOR, OWNER, PROPOSER, REVIEWER, RESOLVER]) await insertUser(id, ['exception_operator']);
      await insertUser(ADMIN, ['school_admin']);
      app = await buildApp(db);
      await app.ready();
      sessionId = await newSession(DATE_1);
    });

    after(async () => {
      await app.close();
      await db.close();
    });

    // ---- obs a: proposal stored server-side with its proposer; separation ----
    describe('B1 separation (obs a)', { concurrency: 1 }, () => {
      let caseId = '';
      let proposalId = '';

      it('proposal is stored with its proposer; only exception_operator may propose', async () => {
        caseId = await newCustodyCase(sessionId);
        for (const actorId of [ADMIN, IDS.userOakRcc]) {
          const denied = await inject('POST', `/v1/exceptions/${caseId}/resolution-proposals`, actorId, {
            expectedVersion: 1,
            proposedResolution: 'retain_missing_student',
          });
          assert.equal(denied.statusCode, 403, denied.body);
          assert.equal(denied.json().code, 'ROLE_DENIED');
        }
        const p = await propose(caseId, 1);
        proposalId = p.proposalId;
        assert.equal(p.proposerUserId, PROPOSER);
        const row = await db.get<{ proposer_user_id: string; proposed_resolution: string; revision: number }>(
          `SELECT proposer_user_id, proposed_resolution, revision FROM exception_resolution_proposal WHERE id = ?`,
          [proposalId],
        );
        assert.equal(row?.proposer_user_id, PROPOSER);
        assert.equal(row?.proposed_resolution, 'retain_missing_student');
        assert.equal(Number(row?.revision), 1);
      });

      it('approver cannot author or edit the proposal (proposedResolution/proposerUserId/proposalDigest rejected)', async () => {
        for (const [key, value] of [
          ['proposedResolution', 'reconcile_duplicate_visit'],
          ['proposerUserId', REVIEWER],
          ['proposalDigest', 'x'],
        ] as const) {
          const res = await approve(caseId, 2, proposalId, REVIEWER, { [key]: value });
          assert.equal(res.statusCode, 422, `${key}: ${res.body}`);
          assert.equal(res.json().code, 'PROPOSAL_SERVER_OWNED');
        }
      });

      it('approver = proposer → 403 SELF_APPROVAL_FORBIDDEN', async () => {
        const res = await approve(caseId, 2, proposalId, PROPOSER);
        assert.equal(res.statusCode, 403, res.body);
        assert.equal(res.json().code, 'SELF_APPROVAL_FORBIDDEN');
        assert.match(res.json().message, /proposer/);
      });

      it('approver = case creator → 403 SELF_APPROVAL_FORBIDDEN', async () => {
        const res = await approve(caseId, 2, proposalId, CREATOR);
        assert.equal(res.statusCode, 403, res.body);
        assert.equal(res.json().code, 'SELF_APPROVAL_FORBIDDEN');
        assert.match(res.json().message, /creator/);
      });

      it('approver = case owner → 403 SELF_APPROVAL_FORBIDDEN', async () => {
        const res = await approve(caseId, 2, proposalId, OWNER);
        assert.equal(res.statusCode, 403, res.body);
        assert.equal(res.json().code, 'SELF_APPROVAL_FORBIDDEN');
        assert.match(res.json().message, /owner/);
        assert.equal(await count(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [caseId]), 0);
      });

      it('independent reviewer approves; resolver = approver is rejected at resolve; an independent resolver passes the gate', async () => {
        const res = await approve(caseId, 2, proposalId, REVIEWER);
        assert.equal(res.statusCode, 201, res.body);
        assert.equal(res.json().approval.proposalId, proposalId);
        assert.equal(res.json().approval.proposerUserId, PROPOSER);
        await expectCode(() => assertSecondaryApprovalGate(db, ctx(REVIEWER), caseId, 'retain_missing_student'), 'RESOLVER_IS_APPROVER');
        await assertSecondaryApprovalGate(db, ctx(RESOLVER), caseId, 'retain_missing_student');
        // The route still does not resolve this type (C3 unsupported; retain stays blocked).
        const resolve = await inject('POST', `/v1/exceptions/${caseId}/resolve`, RESOLVER, {
          expectedVersion: 3,
          resolution: 'retain_missing_student',
          reason: 'synthetic attempt',
        });
        assert.equal(resolve.statusCode, 422, resolve.body);
        assert.equal(resolve.json().code, 'RESOLUTION_NOT_ALLOWED');
      });

      it('if the approver later becomes the case owner, the approval no longer counts at resolve', async () => {
        await db.run(`UPDATE exception_case SET owner_user_id = ? WHERE id = ?`, [REVIEWER, caseId]);
        try {
          await expectCode(() => assertSecondaryApprovalGate(db, ctx(RESOLVER), caseId, 'retain_missing_student'), 'SECONDARY_APPROVAL_INVALID');
        } finally {
          await db.run(`UPDATE exception_case SET owner_user_id = ? WHERE id = ?`, [OWNER, caseId]);
        }
      });
    });

    // ---- obs b: server-owned evidence revision ----
    describe('B1 server-owned evidence revision (obs b)', { concurrency: 1 }, () => {
      let caseId = '';

      it('client-supplied evidenceRevision is rejected on proposal and on approval', async () => {
        caseId = await newCustodyCase(sessionId);
        const onProposal = await inject('POST', `/v1/exceptions/${caseId}/resolution-proposals`, PROPOSER, {
          expectedVersion: 1,
          proposedResolution: 'retain_missing_student',
          evidenceRevision: 'client-rev-1',
        });
        assert.equal(onProposal.statusCode, 422, onProposal.body);
        assert.equal(onProposal.json().code, 'EVIDENCE_REVISION_SERVER_OWNED');
        const p = await propose(caseId, 1);
        const onApproval = await approve(caseId, 2, p.proposalId, REVIEWER, { evidenceRevision: p.evidenceRevision });
        assert.equal(onApproval.statusCode, 422, onApproval.body);
        assert.equal(onApproval.json().code, 'EVIDENCE_REVISION_SERVER_OWNED');
        const evidence = await inject('POST', `/v1/exceptions/${caseId}/resolution-proposals`, PROPOSER, {
          expectedVersion: 2,
          proposedResolution: 'retain_missing_student',
          evidenceIds: ['ev-1'],
        });
        assert.equal(evidence.statusCode, 422, evidence.body);
        assert.equal(evidence.json().code, 'EVIDENCE_REGISTRY_UNAVAILABLE');
      });

      it('a changed proposal increments the server revision; the prior approval is stale at resolve and cannot be re-used', async () => {
        const first = await db.get<{ id: string; revision: number; evidence_revision: string }>(
          `SELECT id, revision, evidence_revision FROM exception_resolution_proposal WHERE exception_id = ?`,
          [caseId],
        );
        assert.equal(Number(first?.revision), 1);
        assert.equal(first?.evidence_revision, 'r1:evidence:none');
        const ok = await approve(caseId, 2, String(first!.id), REVIEWER);
        assert.equal(ok.statusCode, 201, ok.body);
        assert.equal(ok.json().approval.proposalRevision, 1);
        await assertSecondaryApprovalGate(db, ctx(RESOLVER), caseId, 'retain_missing_student');

        const second = await propose(caseId, 3);
        assert.equal(second.revision, 2);
        assert.equal(second.evidenceRevision, 'r2:evidence:none');
        const prior = await db.get<{ valid: number; invalidated_at: unknown }>(
          `SELECT valid, invalidated_at FROM exception_secondary_approval WHERE exception_id = ?`,
          [caseId],
        );
        assert.equal(Number(prior?.valid), 0);
        assert.ok(prior?.invalidated_at);
        await expectCode(() => assertSecondaryApprovalGate(db, ctx(RESOLVER), caseId, 'retain_missing_student'), 'SECONDARY_APPROVAL_STALE');
        const reuse = await approve(caseId, 4, String(first!.id), REVIEWER);
        assert.equal(reuse.statusCode, 409, reuse.body);
        assert.equal(reuse.json().code, 'PROPOSAL_SUPERSEDED');
        const fresh = await approve(caseId, 4, second.proposalId, REVIEWER);
        assert.equal(fresh.statusCode, 201, fresh.body);
        assert.equal(fresh.json().approval.evidenceRevision, 'r2:evidence:none');
        await assertSecondaryApprovalGate(db, ctx(RESOLVER), caseId, 'retain_missing_student');
      });

      it('a tampered stored proposal (resolution edited in place) fails the digest check', async () => {
        await db.run(
          `UPDATE exception_resolution_proposal SET proposed_resolution = 'reconcile_duplicate_visit'
           WHERE exception_id = ? AND superseded_at IS NULL`,
          [caseId],
        );
        await expectCode(
          () => assertSecondaryApprovalGate(db, ctx(RESOLVER), caseId, 'reconcile_duplicate_visit'),
          'SECONDARY_APPROVAL_INVALID',
        );
      });
    });

    // ---- obs c: ordering ----
    it('self-approval with no other eligible reviewer returns 403 SELF_APPROVAL_FORBIDDEN, not 409', async () => {
      const caseId = await newCustodyCase(sessionId, PROPOSER, PROPOSER);
      const p = await propose(caseId, 1);
      const members = await db.all<{ user_id: string; roles_json: unknown }>(
        `SELECT user_id, roles_json FROM membership WHERE school_id = ? AND deactivated_at IS NULL`,
        [IDS.schoolOak],
      );
      const others = members
        .filter((m) => /exception_operator|school_admin/.test(typeof m.roles_json === 'string' ? m.roles_json : JSON.stringify(m.roles_json)))
        .map((m) => String(m.user_id))
        .filter((id) => id !== PROPOSER);
      const now = new Date().toISOString();
      for (const id of others) {
        await db.run(`UPDATE membership SET deactivated_at = ? WHERE user_id = ? AND school_id = ?`, [now, id, IDS.schoolOak]);
      }
      try {
        const res = await approve(caseId, 2, p.proposalId, PROPOSER);
        assert.equal(res.statusCode, 403, res.body);
        assert.equal(res.json().code, 'SELF_APPROVAL_FORBIDDEN');
      } finally {
        for (const id of others) {
          await db.run(`UPDATE membership SET deactivated_at = NULL WHERE user_id = ? AND school_id = ?`, [id, IDS.schoolOak]);
        }
      }
    });

    // ---- obs f: A2 atomicity ----
    describe('A2 close/reopen roll back on a forced failure (obs f)', { concurrency: 1 }, () => {
      let sid = '';
      let caseId = '';

      async function snapshot() {
        const s = await db.get<{ status: string; version: number }>(`SELECT status, version FROM dismissal_session WHERE id = ?`, [sid]);
        return {
          status: String(s?.status),
          version: Number(s?.version),
          reports: await db.all(`SELECT id, report_json FROM session_closure_report WHERE session_id = ? ORDER BY id`, [sid]),
          audits: await count(
            `SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ? AND action IN ('session_close','session_reopen')`,
            [sid],
          ),
          outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event WHERE aggregate_id = ?`, [sid]),
          caseState: (await db.get<{ state: string }>(`SELECT state FROM exception_case WHERE id = ?`, [caseId]))?.state,
        };
      }

      async function withTrigger(kind: 'raise' | 'mutate', table: string, timing: string, when: string, mutateSql: string, fn: () => Promise<void>) {
        const name = `p2042d_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
        if (db.driver === 'sqljs') {
          const action = kind === 'raise' ? `SELECT RAISE(ABORT, 'p2042d forced failure');` : `${mutateSql};`;
          await db.exec(`CREATE TRIGGER ${name} ${timing} ON ${table} WHEN ${when} BEGIN ${action} END;`);
        } else {
          const action = kind === 'raise' ? `RAISE EXCEPTION 'p2042d forced failure';` : `${mutateSql};`;
          await db.exec(`CREATE FUNCTION ${name}_fn() RETURNS trigger AS $$ BEGIN ${action} RETURN NEW; END $$ LANGUAGE plpgsql;`);
          await db.exec(`CREATE TRIGGER ${name} ${timing} ON ${table} FOR EACH ROW WHEN (${when}) EXECUTE FUNCTION ${name}_fn();`);
        }
        try {
          await fn();
        } finally {
          await db.exec(db.driver === 'sqljs' ? `DROP TRIGGER ${name};` : `DROP TRIGGER ${name} ON ${table}; DROP FUNCTION ${name}_fn();`);
        }
      }

      const closeBody = () => ({
        reconciliationReportId: RECON_ID,
        unresolvedCaseAcknowledgements: [
          { caseId, reasonForRemainingOpen: 'Owner follows up', nextFollowUp: 'Next school day' },
        ],
      });

      it('setup', async () => {
        sid = await newSession(DATE_2);
        const created = await inject('POST', '/v1/exceptions', CREATOR, {
          sessionId: sid,
          type: 'unknown_tag',
          severity: 'low',
          reason: 'Synthetic P2-042d A2 case.',
          ownerUserId: OWNER,
        });
        assert.equal(created.statusCode, 201, created.body);
        caseId = created.json().exceptionId;
      });

      it('close: failing outbox write (after session, report, audit writes) rolls everything back', async () => {
        const before = await snapshot();
        await withTrigger('raise', 'outbox_event', 'BEFORE INSERT', `NEW.event_type = 'session.closed'`, '', async () => {
          const res = await inject('POST', `/v1/sessions/${sid}/close`, ADMIN, { expectedVersion: before.version, ...closeBody() });
          assert.equal(res.statusCode, 500, res.body);
        });
        assert.deepEqual(await snapshot(), before);
      });

      it('close: failing audit write rolls back the session update', async () => {
        const before = await snapshot();
        await withTrigger('raise', 'audit_event', 'BEFORE INSERT', `NEW.action = 'session_close'`, '', async () => {
          const res = await inject('POST', `/v1/sessions/${sid}/close`, ADMIN, { expectedVersion: before.version, ...closeBody() });
          assert.equal(res.statusCode, 500, res.body);
        });
        assert.deepEqual(await snapshot(), before);
      });

      it('close: post-write integrity failure (exception state changed) returns 500 and rolls back, including the change', async () => {
        const before = await snapshot();
        await withTrigger(
          'mutate',
          'dismissal_session',
          'AFTER UPDATE',
          `NEW.status = 'closed'`,
          `UPDATE exception_case SET state = 'deferred' WHERE id = '${caseId}'`,
          async () => {
            const res = await inject('POST', `/v1/sessions/${sid}/close`, ADMIN, { expectedVersion: before.version, ...closeBody() });
            assert.equal(res.statusCode, 500, res.body);
            assert.equal(res.json().code, 'INTERNAL');
          },
        );
        assert.deepEqual(await snapshot(), before);
      });

      it('close succeeds once nothing is forced', async () => {
        const before = await snapshot();
        const res = await inject('POST', `/v1/sessions/${sid}/close`, ADMIN, { expectedVersion: before.version, ...closeBody() });
        assert.equal(res.statusCode, 200, res.body);
        const after = await snapshot();
        assert.equal(after.status, 'closed');
        assert.equal(after.reports.length, 1);
      });

      it('reopen: failing audit write rolls back', async () => {
        const before = await snapshot();
        await withTrigger('raise', 'audit_event', 'BEFORE INSERT', `NEW.action = 'session_reopen'`, '', async () => {
          const res = await inject('POST', `/v1/sessions/${sid}/reopen`, ADMIN, { expectedVersion: before.version, reason: 'Reconciliation found a late correction' });
          assert.equal(res.statusCode, 500, res.body);
        });
        assert.deepEqual(await snapshot(), before);
      });

      it('reopen: post-write integrity failure (closure report rewritten) returns 500 and rolls back the rewrite', async () => {
        const before = await snapshot();
        await withTrigger(
          'mutate',
          'dismissal_session',
          'AFTER UPDATE',
          `NEW.status = 'reopened'`,
          `UPDATE session_closure_report SET report_json = '{}' WHERE session_id = '${sid}'`,
          async () => {
            const res = await inject('POST', `/v1/sessions/${sid}/reopen`, ADMIN, { expectedVersion: before.version, reason: 'Reconciliation found a late correction' });
            assert.equal(res.statusCode, 500, res.body);
            assert.equal(res.json().code, 'INTERNAL');
          },
        );
        assert.deepEqual(await snapshot(), before);
        const res = await inject('POST', `/v1/sessions/${sid}/reopen`, ADMIN, { expectedVersion: before.version, reason: 'Reconciliation found a late correction' });
        assert.equal(res.statusCode, 200, res.body);
      });
    });

    // ---- obs e: disassociated visit not batchable / releasable ----
    describe('disassociated visit excluded from batching and release (obs e)', { concurrency: 1 }, () => {
      let sid = '';
      let disVisit = '';

      async function insertVisit(state: string, withVehicle: boolean): Promise<string> {
        const id = randomUUID();
        await db.run(
          `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
           VALUES (?, ?, ?, ?, 'lane-1', ?, ?, ?, 1)`,
          [id, IDS.tenant, IDS.schoolOak, sid, withVehicle ? IDS.vehicleOak : null, withVehicle ? IDS.familyOak : null, state],
        );
        return id;
      }

      it('a disassociated queued visit without vehicle/family is rejected from a new batch', async () => {
        sid = await newSession(DATE_3);
        disVisit = await insertVisit('needs_resolution', true);
        const resolved = await inject('POST', `/v1/visits/${disVisit}/resolve`, IDS.userOakRcc, { expectedVersion: 1, unknown: true });
        assert.equal(resolved.statusCode, 200, resolved.body);
        assert.equal(resolved.json().disassociated, true);
        const row = await db.get<{ state: string; vehicle_id: string | null; family_id: string | null }>(
          `SELECT state, vehicle_id, family_id FROM vehicle_visit WHERE id = ?`,
          [disVisit],
        );
        assert.equal(row?.state, 'queued');
        assert.equal(row?.vehicle_id, null);
        assert.equal(row?.family_id, null);
        const batchesBefore = await count(`SELECT COUNT(*) AS c FROM batch WHERE session_id = ?`, [sid]);
        const res = await inject('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [disVisit] });
        assert.equal(res.statusCode, 409, res.body);
        assert.equal(res.json().code, 'VISIT_DISASSOCIATED');
        assert.equal(await count(`SELECT COUNT(*) AS c FROM batch WHERE session_id = ?`, [sid]), batchesBefore);
        const after = await db.get<{ state: string }>(`SELECT state FROM vehicle_visit WHERE id = ?`, [disVisit]);
        assert.equal(after?.state, 'queued');
      });

      it('control: an ordinary queued visit with vehicle and family is still batchable', async () => {
        const ok = await insertVisit('queued', true);
        const res = await inject('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [ok] });
        assert.equal(res.statusCode, 201, res.body);
      });

      it('release path: a batch already holding such a visit cannot be staged or exit-authorized; no signal command', async () => {
        const batchId = randomUUID();
        await db.run(
          `INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', 'staging', 3)`,
          [batchId, IDS.tenant, IDS.schoolOak, sid],
        );
        await db.run(`INSERT INTO batch_visit (batch_id, visit_id, ordinal) VALUES (?, ?, 1)`, [batchId, disVisit]);
        const signalsBefore = await count(`SELECT COUNT(*) AS c FROM signal_command`);
        const exit = await inject('POST', `/v1/batches/${batchId}/authorize-exit`, IDS.userOakRcc, {
          expectedVersion: 3,
          staffMovementConfirmation: true,
        });
        assert.equal(exit.statusCode, 409, exit.body);
        assert.equal(exit.json().code, 'VISIT_DISASSOCIATED');
        const stage = await inject('POST', `/v1/batches/${batchId}/stage`, IDS.userOakRcc, { expectedVersion: 3, studentIds: [IDS.studentAlice] });
        assert.equal(stage.statusCode, 409, stage.body);
        assert.equal(stage.json().code, 'VISIT_DISASSOCIATED');
        assert.equal(await count(`SELECT COUNT(*) AS c FROM signal_command`), signalsBefore);
        const b = await db.get<{ state: string; version: number }>(`SELECT state, version FROM batch WHERE id = ?`, [batchId]);
        assert.equal(b?.state, 'staging');
        assert.equal(Number(b?.version), 3);
      });
    });

    // ---- item 6: approval state readable after reload ----
    it('GET /v1/exceptions/{id}/secondary-review shows proposal, revision, approvals, and invalidation after a change', async () => {
      const caseId = await newCustodyCase(sessionId);
      const review = async (actorId = IDS.userOakRcc) => {
        const res = await inject('GET', `/v1/exceptions/${caseId}/secondary-review`, actorId);
        assert.equal(res.statusCode, 200, res.body);
        return res.json();
      };
      let r = await review();
      assert.equal(r.currentProposal, null);
      assert.deepEqual(r.approvals, []);
      assert.equal(r.approvedForCurrentRevision, false);
      assert.equal(r.authorizesResolution, false);

      const p1 = await propose(caseId, 1);
      const ok = await approve(caseId, 2, p1.proposalId, REVIEWER);
      assert.equal(ok.statusCode, 201, ok.body);
      r = await review();
      assert.equal(r.currentProposal.proposalId, p1.proposalId);
      assert.equal(r.currentProposal.proposerUserId, PROPOSER);
      assert.equal(r.currentProposal.proposedResolution, 'retain_missing_student');
      assert.equal(r.currentProposal.revision, 1);
      assert.equal(r.approvals.length, 1);
      assert.equal(r.approvals[0].reviewerUserId, REVIEWER);
      assert.equal(r.approvals[0].proposalRevision, 1);
      assert.equal(r.approvals[0].valid, true);
      assert.equal(r.approvals[0].invalidatedAt, null);
      assert.equal(r.approvedForCurrentRevision, true);

      const p2 = await propose(caseId, 3);
      r = await review(); // a fresh read, as after an RCC reload
      assert.equal(r.currentProposal.proposalId, p2.proposalId);
      assert.equal(r.currentProposal.revision, 2);
      assert.equal(r.proposalHistory.length, 2);
      assert.ok(r.proposalHistory[0].supersededAt);
      assert.equal(r.approvals[0].valid, false);
      assert.equal(r.approvals[0].boundToCurrentRevision, false);
      assert.ok(r.approvals[0].invalidatedAt);
      assert.equal(r.approvedForCurrentRevision, false);
      const pickup = await inject('GET', `/v1/exceptions/${caseId}/secondary-review`, IDS.userOakTeacher);
      assert.equal(pickup.statusCode, 403, pickup.body);
    });

    // ---- P2-041c: VERSION_REQUIRED on close, reopen, secondary approvals ----
    it('VERSION_REQUIRED (409) when expectedVersion is omitted on close, reopen, and secondary approvals', async () => {
      const sid = await newSession(DATE_4);
      const close = await inject('POST', `/v1/sessions/${sid}/close`, ADMIN, {
        reconciliationReportId: RECON_ID,
        unresolvedCaseAcknowledgements: [],
      });
      assert.equal(close.statusCode, 409, close.body);
      assert.equal(close.json().code, 'VERSION_REQUIRED');
      const reopen = await inject('POST', `/v1/sessions/${sid}/reopen`, ADMIN, { reason: 'Reconciliation found a late correction' });
      assert.equal(reopen.statusCode, 409, reopen.body);
      assert.equal(reopen.json().code, 'VERSION_REQUIRED');
      const caseId = await newCustodyCase(sid);
      const p = await propose(caseId, 1);
      const approval = await inject('POST', `/v1/exceptions/${caseId}/secondary-approvals`, REVIEWER, { proposalId: p.proposalId });
      assert.equal(approval.statusCode, 409, approval.body);
      assert.equal(approval.json().code, 'VERSION_REQUIRED');
    });

    // ---- item 7: reconciliation computed at close on authoritative rows ----
    describe('A2 reconciliation is computed at close; a client-typed reconciliationReportId cannot bypass it (item 7)', { concurrency: 1 }, () => {
      it('unreconciled visit blocks close regardless of the client id; nothing changes', async () => {
        const sid = await newSession(DATE_5);
        const visitId = randomUUID();
        await db.run(
          `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
           VALUES (?, ?, ?, ?, 'lane-1', ?, ?, 'queued', 1)`,
          [visitId, IDS.tenant, IDS.schoolOak, sid, IDS.vehicleOak, IDS.familyOak],
        );
        for (const reconciliationReportId of [RECON_ID, randomUUID()]) {
          const res = await inject('POST', `/v1/sessions/${sid}/close`, ADMIN, {
            expectedVersion: 2,
            reconciliationReportId,
            unresolvedCaseAcknowledgements: [],
          });
          assert.equal(res.statusCode, 409, res.body);
          assert.equal(res.json().code, 'RECONCILIATION_INCOMPLETE');
        }
        const s = await db.get<{ status: string; version: number }>(`SELECT status, version FROM dismissal_session WHERE id = ?`, [sid]);
        assert.equal(s?.status, 'active');
        assert.equal(Number(s?.version), 2);
        assert.equal(await count(`SELECT COUNT(*) AS c FROM session_closure_report WHERE session_id = ?`, [sid]), 0);
        await db.run(`UPDATE vehicle_visit SET state = 'cancelled' WHERE id = ?`, [visitId]);
        const ok = await inject('POST', `/v1/sessions/${sid}/close`, ADMIN, {
          expectedVersion: 2,
          reconciliationReportId: randomUUID(),
          unresolvedCaseAcknowledgements: [],
        });
        assert.equal(ok.statusCode, 200, ok.body);
      });

      it('an open batch blocks close regardless of the client id', async () => {
        const sid = await newSession(DATE_6);
        await db.run(
          `INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', 'forming', 1)`,
          [randomUUID(), IDS.tenant, IDS.schoolOak, sid],
        );
        const res = await inject('POST', `/v1/sessions/${sid}/close`, ADMIN, {
          expectedVersion: 2,
          reconciliationReportId: randomUUID(),
          unresolvedCaseAcknowledgements: [],
        });
        assert.equal(res.statusCode, 409, res.body);
        assert.equal(res.json().code, 'RECONCILIATION_INCOMPLETE');
        assert.equal(await count(`SELECT COUNT(*) AS c FROM session_closure_report WHERE session_id = ?`, [sid]), 0);
      });
    });

    if (driver === 'pglite') {
      describe('migration 0014 is additive on Postgres', { concurrency: 1 }, () => {
        it('no drops, rewrites, or NOT NULL columns added to existing tables; IF NOT EXISTS everywhere', () => {
          const code = MIGRATION_0014.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
          assert.equal(/\bDROP\b|\bTRUNCATE\b|\bDELETE\s+FROM\b|\bUPDATE\s+\w+\s+SET\b|\bRENAME\b|ALTER\s+COLUMN/i.test(code), false);
          const adds = [...code.matchAll(/ADD COLUMN IF NOT EXISTS\s+\w+\s+([^;]+);/gi)];
          assert.equal(adds.length, 2);
          for (const m of adds) assert.equal(/NOT NULL/i.test(m[1]!), false, `nullable column expected: ${m[0]}`);
          assert.equal(/ADD COLUMN(?! IF NOT EXISTS)/i.test(code), false);
          const creates = [...code.matchAll(/CREATE (UNIQUE )?(TABLE|INDEX)\s+(IF NOT EXISTS\s+)?/gi)];
          assert.equal(creates.length, 2);
          for (const c of creates) assert.ok(c[3], `CREATE without IF NOT EXISTS: ${c[0]}`);
        });

        it('applies twice onto a pre-0014 database without touching existing rows', async () => {
          const approvalsBefore = await db.all(
            `SELECT id, valid, proposal_digest FROM exception_secondary_approval ORDER BY id`,
          );
          const casesBefore = await db.all(`SELECT id, state, version FROM exception_case ORDER BY id`);
          await db.exec(`
            DROP TABLE IF EXISTS exception_resolution_proposal;
            CREATE TABLE exception_secondary_approval_pre AS SELECT * FROM exception_secondary_approval;
            ALTER TABLE exception_secondary_approval DROP COLUMN proposal_id;
            ALTER TABLE exception_secondary_approval DROP COLUMN proposal_revision;
          `);
          await db.exec(MIGRATION_0014);
          await db.exec(MIGRATION_0014);
          const cols = await db.all<{ column_name: string; is_nullable: string }>(
            `SELECT column_name, is_nullable FROM information_schema.columns
             WHERE table_name = 'exception_secondary_approval' AND column_name IN ('proposal_id','proposal_revision')
             ORDER BY column_name`,
          );
          assert.deepEqual(cols.map((c) => [c.column_name, c.is_nullable]), [
            ['proposal_id', 'YES'],
            ['proposal_revision', 'YES'],
          ]);
          assert.equal(await count(`SELECT COUNT(*) AS c FROM exception_resolution_proposal`), 0);
          assert.deepEqual(
            await db.all(`SELECT id, valid, proposal_digest FROM exception_secondary_approval ORDER BY id`),
            approvalsBefore,
          );
          assert.deepEqual(await db.all(`SELECT id, state, version FROM exception_case ORDER BY id`), casesBefore);
          await db.exec(`DROP TABLE exception_secondary_approval_pre;`);
        });
      });
    }
  });
}
