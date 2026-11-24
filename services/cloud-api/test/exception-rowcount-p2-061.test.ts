/**
 * TASK-P2-061 — Security P2-058s NEW-4 / NEW-5 / NEW-6 (defect fixes, no new policy, frozen codes).
 *  NEW-4: exception proposal, secondary approval and owner writes require the guarded
 *         `UPDATE exception_case ... WHERE version = ?` to touch exactly one row (P2-058 D-1).
 *         0 rows → 409 STALE_VERSION and the whole transaction rolls back (no proposal/approval
 *         row, no audit, no outbox, no idempotency success).
 *         Simulated deterministically: a hook makes a competing commit land on the case row just
 *         before the guarded UPDATE executes, so it matches 0 rows (what a blocked UPDATE sees on
 *         Postgres READ COMMITTED). Before the fix the version read-back saw the competitor's
 *         nextVersion and the write passed.
 *  NEW-5: retain with a number/object/array/boolean responsibleStaffId → 422
 *         RESPONSIBLE_STAFF_INVALID; non-string reason/safeDisposition → 422 VALIDATION (was 500).
 *  NEW-6: covered by the pg concurrency probe (evidence); here, proposal revision collisions cannot
 *         occur because the case CAS runs before the revision is computed.
 * Synthetic, test-local identities only. RG-016 open, SEC-004 open.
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

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const U = (n: string) => `33333333-3333-4333-8333-3333335061${n}`;
const ADMIN = U('01');
const PICKUP = U('02');
const STAFF = U('03');
const CREATOR = U('04');
const PROPOSER = U('05');
const OWNER_A = U('06');
const OWNER_B = U('07');
const REVIEWER = U('08');

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-061 exception row-count + retain types (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateSeq = 0;
    let exSessionId = '';

    const inject = (method: 'GET' | 'POST', url: string, actorId: string, body?: unknown, idem = randomUUID()) =>
      app.inject({ method, url, headers: authHeaders(actorId, IDS.schoolOak, idem), payload: body as object | undefined });
    const count = async (sql: string, params: string[] = []) => Number((await db.get<{ c: number }>(sql, params))?.c ?? 0);
    async function insertUser(id: string, roles: string[]) {
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, `P2-061 ${roles.join('+')}`, `${id.slice(-8)}@synthetic.invalid`]);
      await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [
        randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(roles),
      ]);
    }
    async function newSession(): Promise<string> {
      dateSeq += 1;
      const create = await inject('POST', '/v1/sessions', ADMIN, { schoolId: IDS.schoolOak, schoolDate: schoolDateOffset(dateSeq), mode: 'STANDARD', policyRevision: 1 });
      assert.equal(create.statusCode, 201, create.body);
      const sid = create.json().sessionId as string;
      const start = await inject('POST', `/v1/sessions/${sid}/start`, ADMIN, { expectedVersion: 1 });
      assert.equal(start.statusCode, 200, start.body);
      return sid;
    }
    const caseVersion = async (id: string) => Number((await db.get<{ version: number }>(`SELECT version FROM exception_case WHERE id = ?`, [id]))?.version);
    async function newCase(owner: string): Promise<string> {
      const res = await inject('POST', '/v1/exceptions', CREATOR, {
        sessionId: exSessionId, type: 'custody_restriction', severity: 'critical', reason: 'Synthetic P2-061 case.', ownerUserId: owner,
      });
      assert.equal(res.statusCode, 201, res.body);
      return res.json().exceptionId as string;
    }
    async function propose(caseId: string): Promise<string> {
      const res = await inject('POST', `/v1/exceptions/${caseId}/resolution-proposals`, PROPOSER, {
        expectedVersion: await caseVersion(caseId), proposedResolution: 'retain_missing_student',
      });
      assert.equal(res.statusCode, 201, res.body);
      return res.json().proposal.proposalId as string;
    }
    async function snapshot(caseId: string) {
      return {
        audits: await count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ?`, [caseId]),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event WHERE aggregate_id = ?`, [caseId]),
        proposals: await count(`SELECT COUNT(*) AS c FROM exception_resolution_proposal WHERE exception_id = ?`, [caseId]),
        approvals: await count(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [caseId]),
        idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
      };
    }
    const dupAuditVersions = async (caseId: string) =>
      count(`SELECT COUNT(*) AS c FROM (SELECT state_version FROM audit_event WHERE entity_id = ? GROUP BY state_version HAVING COUNT(*) > 1) d`, [caseId]);

    /**
     * Make the guarded exception_case UPDATE (matched by sqlRe) see 0 rows: right before it runs,
     * apply `competitor` (a committed-looking competing write on the same row), then run it.
     */
    async function zeroRowAt<T>(sqlRe: RegExp, competitor: () => Promise<unknown>, run: () => Promise<T>) {
      const orig = db.run.bind(db);
      let fired = false;
      db.run = (async (sql: string, params?: unknown[]) => {
        if (!fired && sqlRe.test(sql)) {
          fired = true;
          await competitor();
        }
        return orig(sql, params as never);
      }) as DbClient['run'];
      try {
        return { result: await run(), fired: () => fired };
      } finally {
        db.run = orig;
      }
    }
    const CAS_VERSION = /UPDATE exception_case SET version = \?/;
    const CAS_OWNER = /UPDATE exception_case SET owner_user_id = \?, version = \?/;
    const bump = (caseId: string, setOwner?: string) => () =>
      setOwner
        ? db.run(`UPDATE exception_case SET version = version + 1, owner_user_id = ? WHERE id = ?`, [setOwner, caseId])
        : db.run(`UPDATE exception_case SET version = version + 1 WHERE id = ?`, [caseId]);

    before(async () => {
      db = driver === 'sqljs'
        ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
        : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      await insertUser(ADMIN, ['school_admin']);
      await insertUser(PICKUP, ['pickup_staff']);
      await insertUser(STAFF, ['classroom_staff']);
      for (const id of [CREATOR, PROPOSER, OWNER_A, OWNER_B, REVIEWER]) await insertUser(id, ['exception_operator']);
      app = await buildApp(db);
      await app.ready();
      exSessionId = await newSession();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    it('NEW-4 proposal: 0-row case CAS → 409 STALE_VERSION, full rollback', async () => {
      const caseId = await newCase(OWNER_A);
      const v = await caseVersion(caseId);
      const before = await snapshot(caseId);
      const { result, fired } = await zeroRowAt(CAS_VERSION, bump(caseId), () =>
        inject('POST', `/v1/exceptions/${caseId}/resolution-proposals`, PROPOSER, { expectedVersion: v, proposedResolution: 'retain_missing_student' }));
      assert.ok(fired());
      assert.equal(result.statusCode, 409, result.body);
      assert.equal(result.json().code, 'STALE_VERSION');
      // The simulated competitor's bump is the only change (it ran inside the rolled-back tx on
      // in-process drivers, so the version is back to v); nothing from the loser remains.
      assert.deepEqual(await snapshot(caseId), before);
      assert.equal(await dupAuditVersions(caseId), 0);
    });

    it('NEW-4 secondary approval: 0-row case CAS → 409 STALE_VERSION, full rollback', async () => {
      const caseId = await newCase(OWNER_A);
      const proposalId = await propose(caseId);
      const v = await caseVersion(caseId);
      const before = await snapshot(caseId);
      const { result, fired } = await zeroRowAt(CAS_VERSION, bump(caseId), () =>
        inject('POST', `/v1/exceptions/${caseId}/secondary-approvals`, REVIEWER, { expectedVersion: v, proposalId }));
      assert.ok(fired());
      assert.equal(result.statusCode, 409, result.body);
      assert.equal(result.json().code, 'STALE_VERSION');
      assert.deepEqual(await snapshot(caseId), before);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ? AND valid = 1`, [caseId]), 0);
    });

    it('NEW-4 owner: 0-row owner CAS (competitor assigned the same owner) → 409 STALE_VERSION, full rollback', async () => {
      const caseId = await newCase(OWNER_A);
      const v = await caseVersion(caseId);
      const before = await snapshot(caseId);
      const { result, fired } = await zeroRowAt(CAS_OWNER, bump(caseId, OWNER_B), () =>
        inject('POST', `/v1/exceptions/${caseId}/owner`, ADMIN, { expectedVersion: v, ownerUserId: OWNER_B, reason: 'Synthetic P2-061 reassignment.' }));
      assert.ok(fired());
      assert.equal(result.statusCode, 409, result.body);
      assert.equal(result.json().code, 'STALE_VERSION');
      assert.deepEqual(await snapshot(caseId), before);
    });

    it('NEW-4 controls: the same writes without a competitor succeed', async () => {
      const caseId = await newCase(OWNER_A);
      const proposalId = await propose(caseId);
      const ok = await inject('POST', `/v1/exceptions/${caseId}/secondary-approvals`, REVIEWER, { expectedVersion: await caseVersion(caseId), proposalId });
      assert.equal(ok.statusCode, 201, ok.body);
      const own = await inject('POST', `/v1/exceptions/${caseId}/owner`, ADMIN, { expectedVersion: await caseVersion(caseId), ownerUserId: OWNER_B, reason: 'Synthetic P2-061.' });
      assert.equal(own.statusCode, 200, own.body);
      assert.equal(await dupAuditVersions(caseId), 0);
    });

    it('NEW-6 sequential proposal|proposal at one version: loser 409 STALE_VERSION, never 500', async () => {
      const caseId = await newCase(OWNER_A);
      const v = await caseVersion(caseId);
      const rs = await Promise.all([0, 1].map(() =>
        inject('POST', `/v1/exceptions/${caseId}/resolution-proposals`, PROPOSER, { expectedVersion: v, proposedResolution: 'retain_missing_student' })));
      const codes = rs.map((r) => r.statusCode).sort();
      assert.deepEqual(codes, [201, 409], rs.map((r) => r.body).join(' | '));
      assert.equal(await dupAuditVersions(caseId), 0);
    });

    for (const [label, value] of [['number', 12345], ['object', { id: STAFF }], ['array', [STAFF]], ['boolean', true]] as const) {
      it(`NEW-5 retain responsibleStaffId ${label} → 422 RESPONSIBLE_STAFF_INVALID, nothing written`, async () => {
        const sid = await newSession();
        const dis = randomUUID();
        await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, NULL, 'held', 1)`,
          [dis, IDS.tenant, IDS.schoolOak, sid, IDS.studentAlice]);
        const audits = await count(`SELECT COUNT(*) AS c FROM audit_event`);
        const idem = await count(`SELECT COUNT(*) AS c FROM idempotency_record`);
        const r = await inject('POST', `/v1/dismissals/${dis}/retain`, PICKUP, { expectedVersion: 1, reason: 'Synthetic', responsibleStaffId: value, safeDisposition: 'office' });
        assert.equal(r.statusCode, 422, r.body);
        assert.equal(r.json().code, 'RESPONSIBLE_STAFF_INVALID');
        assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event`), audits);
        assert.equal(await count(`SELECT COUNT(*) AS c FROM idempotency_record`), idem);
        const row = await db.get<{ state: string; version: number }>(`SELECT state, version FROM student_dismissal WHERE id = ?`, [dis]);
        assert.equal(String(row?.state), 'held');
        assert.equal(Number(row?.version), 1);
      });
    }

    for (const field of ['reason', 'safeDisposition'] as const) {
      it(`NEW-5 retain non-string ${field} → 422 VALIDATION (not 500)`, async () => {
        const sid = await newSession();
        const dis = randomUUID();
        await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, NULL, 'held', 1)`,
          [dis, IDS.tenant, IDS.schoolOak, sid, IDS.studentAlice]);
        const body = { expectedVersion: 1, reason: 'Synthetic', responsibleStaffId: STAFF, safeDisposition: 'office', [field]: { x: 1 } };
        const r = await inject('POST', `/v1/dismissals/${dis}/retain`, PICKUP, body);
        assert.equal(r.statusCode, 422, r.body);
        assert.equal(r.json().code, 'VALIDATION');
      });
    }

    it('NEW-5 hold non-string reason → 422 VALIDATION (not 500)', async () => {
      const sid = await newSession();
      const dis = randomUUID();
      await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, NULL, 'ready_for_pickup', 1)`,
        [dis, IDS.tenant, IDS.schoolOak, sid, IDS.studentAlice]);
      const r = await inject('POST', `/v1/dismissals/${dis}/hold`, PICKUP, { expectedVersion: 1, reason: 42 });
      assert.equal(r.statusCode, 422, r.body);
      assert.equal(r.json().code, 'VALIDATION');
    });
  });
}
