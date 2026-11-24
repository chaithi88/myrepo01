/**
 * TASK-P2-056 — Security P2-055s fixes (defect fixes, no new policy).
 *  1) NEW-3: GET /v1/dismissals is gated by LIVE_SESSION_READ_ROLES (same set as snapshot and SSE);
 *     guardian and device_adapter get 403 ROLE_DENIED on all three surfaces; staff unchanged.
 *  2) 4a: hold and retain reject custody keys with 422 RESTRICTION_DETAIL_FORBIDDEN and write nothing.
 *  3) NEW-2: secondary approval and resolution proposal compare expectedVersion inside the write
 *     transaction (409 STALE_VERSION, nothing written) when another write lands after the pre-check.
 *  4) A request body over Fastify's 1 MiB bodyLimit returns 413 PAYLOAD_TOO_LARGE, not 500.
 *  5) (rebase onto e4a0513) Malformed or empty JSON returns 400 VALIDATION, not 500, nothing written.
 *  Contract alignment with Architect's P2-048g OpenAPI on main e4a0513 is asserted at the end.
 * P2-059c: reason surfaces are capped at 500 Unicode code points (422 VALIDATION). Synthetic, test-local identities only; the Oak
 * seed and userOakRcc are untouched. RG-016 open, SEC-004 open.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { LIVE_SESSION_READ_ROLES } from '../src/auth/roles.js';
import { authHeaders } from './helpers/authHeaders.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const yaml = require('js-yaml') as { load: (text: string) => any };
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const openapi = yaml.load(fs.readFileSync(path.join(REPO_ROOT, 'packages/contracts/openapi/openapi.yaml'), 'utf8'));
/** Contract ErrorBody: required code, message, requestId (all strings). */
function assertErrorBody(body: Record<string, unknown>) {
  const schema = openapi.components.schemas.ErrorBody;
  for (const k of schema.required as string[]) assert.equal(typeof body[k], 'string', `ErrorBody.${k}`);
}

const ADMIN = '33333333-3333-4333-8333-333333505601'; // school_admin
const PICKUP = '33333333-3333-4333-8333-333333505602'; // pickup_staff (hold/retain actor)
const STAFF = '33333333-3333-4333-8333-333333505603'; // classroom_staff (responsible staff)
const RCC = '33333333-3333-4333-8333-333333505604'; // rcc_operator
const VERIFIER = '33333333-3333-4333-8333-333333505605'; // enhanced_verifier
const GUARDIAN = '33333333-3333-4333-8333-333333505606'; // guardian only
const DEVICE = '33333333-3333-4333-8333-333333505607'; // device_adapter only
const CREATOR = '33333333-3333-4333-8333-333333505608'; // exception_operator
const PROPOSER = '33333333-3333-4333-8333-333333505609'; // exception_operator
const OWNER_A = '33333333-3333-4333-8333-33333350560a'; // exception_operator
const OWNER_D = '33333333-3333-4333-8333-33333350560b'; // exception_operator
const REVIEWER = '33333333-3333-4333-8333-33333350560c'; // exception_operator
const EXOP = '33333333-3333-4333-8333-33333350560d'; // exception_operator (live read)
const CUSTODY_KEYS = ['restrictionDetail', 'custodyNarrative', 'custodyText', 'custodyDetail', 'narrative'];

function parseSse(body: string): Array<{ event: string; data: Record<string, unknown> }> {
  const events: Array<{ event: string; data: Record<string, unknown> }> = [];
  for (const block of body.split('\n\n').map((b) => b.trim()).filter(Boolean)) {
    let event = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length) events.push({ event, data: JSON.parse(dataLines.join('\n')) });
  }
  return events;
}

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-056 Security fixes (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateSeq = 0;
    let exSessionId = '';

    const inject = (method: 'GET' | 'POST', url: string, actorId: string, body?: unknown, idem: string | null = randomUUID()) =>
      app.inject({
        method,
        url,
        headers: authHeaders(actorId, IDS.schoolOak, idem ?? undefined),
        payload: body as object | string | undefined,
      });

    async function insertUser(id: string, roles: string[]) {
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
        id,
        `P2-056 ${roles.join('+')}`,
        `${id.slice(-8)}@synthetic.invalid`,
      ]);
      await db.run(
        `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(roles)],
      );
    }
    async function count(sql: string, params: string[] = []): Promise<number> {
      return Number((await db.get<{ c: number }>(sql, params))?.c ?? 0);
    }
    async function globalCounts() {
      return {
        audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
        idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
        signals: await count(`SELECT COUNT(*) AS c FROM signal_command`),
        approvals: await count(`SELECT COUNT(*) AS c FROM exception_secondary_approval`),
        proposals: await count(`SELECT COUNT(*) AS c FROM exception_resolution_proposal`),
        sessions: await count(`SELECT COUNT(*) AS c FROM dismissal_session`),
      };
    }
    async function newSession(): Promise<string> {
      dateSeq += 1;
      const create = await inject('POST', '/v1/sessions', ADMIN, {
        schoolId: IDS.schoolOak,
        schoolDate: schoolDateOffset(dateSeq),
        mode: 'STANDARD',
        policyRevision: 1,
      });
      assert.equal(create.statusCode, 201, create.body);
      const sessionId = create.json().sessionId as string;
      const start = await inject('POST', `/v1/sessions/${sessionId}/start`, ADMIN, { expectedVersion: 1 });
      assert.equal(start.statusCode, 200, start.body);
      return sessionId;
    }
    async function insertDismissal(sessionId: string, studentId: string, state: string): Promise<string> {
      const id = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version)
         VALUES (?, ?, ?, ?, ?, NULL, ?, 1)`,
        [id, IDS.tenant, IDS.schoolOak, sessionId, studentId, state],
      );
      return id;
    }
    async function storedDismissal(id: string) {
      return db.get<Record<string, unknown>>(
        `SELECT state, version, held_responsible_staff_id, hold_disposition, hold_reason, retain_safe_disposition, retain_responsible_staff_id
         FROM student_dismissal WHERE id = ?`,
        [id],
      );
    }

    async function readSurfaces(sessionId: string, actorId: string) {
      const list = await inject('GET', `/v1/dismissals?sessionId=${sessionId}`, actorId, undefined, null);
      const snap = await inject('GET', `/v1/sessions/${sessionId}/snapshot`, actorId, undefined, null);
      const sse = await inject('GET', `/v1/sessions/${sessionId}/events?maxDurationMs=100`, actorId, undefined, null);
      return { list, snap, sse };
    }

    // ---- exceptions helpers
    async function caseVersion(caseId: string): Promise<number> {
      return Number((await db.get<{ version: number }>(`SELECT version FROM exception_case WHERE id = ?`, [caseId]))?.version);
    }
    async function newCase(owner: string): Promise<string> {
      const res = await inject('POST', '/v1/exceptions', CREATOR, {
        sessionId: exSessionId,
        type: 'custody_restriction',
        severity: 'critical',
        reason: 'Synthetic P2-056 case.',
        ownerUserId: owner,
      });
      assert.equal(res.statusCode, 201, res.body);
      return res.json().exceptionId as string;
    }
    async function propose(caseId: string): Promise<string> {
      const res = await inject('POST', `/v1/exceptions/${caseId}/resolution-proposals`, PROPOSER, {
        expectedVersion: await caseVersion(caseId),
        proposedResolution: 'retain_missing_student',
      });
      assert.equal(res.statusCode, 201, res.body);
      return res.json().proposal.proposalId as string;
    }
    function assignOwner(caseId: string, version: number, ownerUserId: string) {
      return inject('POST', `/v1/exceptions/${caseId}/owner`, ADMIN, {
        expectedVersion: version,
        ownerUserId,
        reason: 'Synthetic P2-056 race reassignment.',
      });
    }
    async function caseState(caseId: string) {
      const c = await db.get<{ version: number; owner_user_id: string; state: string }>(
        `SELECT version, owner_user_id, state FROM exception_case WHERE id = ?`,
        [caseId],
      );
      return {
        version: Number(c?.version),
        owner: String(c?.owner_user_id),
        state: String(c?.state),
        approvals: await count(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [caseId]),
        proposals: await count(`SELECT COUNT(*) AS c FROM exception_resolution_proposal WHERE exception_id = ?`, [caseId]),
        audits: await count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ?`, [caseId]),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event WHERE aggregate_id = ?`, [caseId]),
      };
    }
    /**
     * Security's NEW-2 harness: run `during` once, right before the write transaction of the service
     * function named by `fnRe` opens (after its pre-checks passed), then let the transaction run.
     */
    async function raceBeforeWriteTx<T>(fnRe: RegExp, during: () => Promise<unknown>, run: () => Promise<T>) {
      const orig = db.transaction.bind(db);
      let fired = false;
      let mid: unknown = null;
      db.transaction = (async (fn: () => Promise<unknown>) => {
        if (!fired && fnRe.test(new Error().stack ?? '')) {
          fired = true;
          db.transaction = orig;
          mid = await during();
        }
        return orig(fn);
      }) as DbClient['transaction'];
      try {
        const result = await run();
        return { result, mid, fired };
      } finally {
        db.transaction = orig;
      }
    }

    before(async () => {
      db =
        driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      await insertUser(ADMIN, ['school_admin']);
      await insertUser(PICKUP, ['pickup_staff']);
      await insertUser(STAFF, ['classroom_staff']);
      await insertUser(RCC, ['rcc_operator']);
      await insertUser(VERIFIER, ['enhanced_verifier']);
      await insertUser(GUARDIAN, ['guardian']);
      await insertUser(DEVICE, ['device_adapter']);
      for (const id of [CREATOR, PROPOSER, OWNER_A, OWNER_D, REVIEWER, EXOP]) await insertUser(id, ['exception_operator']);
      app = await buildApp(db);
      await app.ready();
      exSessionId = await newSession();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    // ------------------------------------------------------------------ 1) NEW-3
    it('NEW-3 repro: guardian and device_adapter GET /v1/dismissals → 403 ROLE_DENIED, same as snapshot and SSE', async () => {
      const sid = await newSession();
      const dis = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
      const hold = await inject('POST', `/v1/dismissals/${dis}/hold`, PICKUP, {
        expectedVersion: 1,
        reason: 'P2-056 staff-only hold reason',
        responsibleStaffId: STAFF,
      });
      assert.equal(hold.statusCode, 200, hold.body);
      for (const actor of [GUARDIAN, DEVICE]) {
        const { list, snap, sse } = await readSurfaces(sid, actor);
        for (const [label, res] of [['list', list], ['snapshot', snap], ['sse', sse]] as const) {
          assert.equal(res.statusCode, 403, `${label} ${actor}: ${res.body}`);
          assert.equal(res.json().code, 'ROLE_DENIED', `${label} ${actor}`);
          assert.doesNotMatch(res.body, /staff-only hold reason/);
        }
      }
      // The role check runs before the query-param check, so a guardian learns nothing either way.
      const noParam = await inject('GET', '/v1/dismissals', GUARDIAN, undefined, null);
      assert.equal(noParam.statusCode, 403, noParam.body);
    });

    it('NEW-3: every LIVE_SESSION_READ_ROLES staff role still reads list, snapshot and SSE (200) with identical rows', async () => {
      assert.deepEqual([...LIVE_SESSION_READ_ROLES].sort(), [
        'classroom_staff',
        'enhanced_verifier',
        'exception_operator',
        'pickup_staff',
        'rcc_operator',
        'school_admin',
      ]);
      const sid = await newSession();
      const dis = await insertDismissal(sid, IDS.studentBob, 'ready_for_pickup');
      const hold = await inject('POST', `/v1/dismissals/${dis}/hold`, PICKUP, { expectedVersion: 1, reason: 'parity check', responsibleStaffId: STAFF });
      assert.equal(hold.statusCode, 200, hold.body);
      for (const actor of [ADMIN, RCC, PICKUP, VERIFIER, EXOP]) {
        const { list, snap, sse } = await readSurfaces(sid, actor);
        assert.equal(list.statusCode, 200, list.body);
        assert.equal(snap.statusCode, 200, snap.body);
        assert.equal(sse.statusCode, 200, sse.body);
        const sseSnap = parseSse(sse.body).find((e) => e.event === 'snapshot');
        assert.ok(sseSnap);
        const pick = (rows: Array<Record<string, unknown>>) => rows.find((r) => r.dismissalId === dis);
        const row = pick(list.json().dismissals);
        assert.ok(row, `list row for ${actor}`);
        assert.equal(row.reason, 'parity check');
        assert.deepEqual(pick(snap.json().dismissals), row);
        assert.deepEqual(pick(sseSnap.data.dismissals as Array<Record<string, unknown>>), row);
      }
      // classroom_staff with no classroom assignment: allowed through the gate, scoped to an empty list
      // (pre-existing classroom scoping; unchanged).
      const staff = await readSurfaces(sid, STAFF);
      assert.equal(staff.list.statusCode, 200, staff.list.body);
      assert.equal(staff.snap.statusCode, 200, staff.snap.body);
      assert.equal(staff.sse.statusCode, 200, staff.sse.body);
    });

    // ------------------------------------------------------------------ 2) 4a
    for (const route of ['hold', 'retain'] as const) {
      it(`4a repro: custody keys on POST ${route} → 422 RESTRICTION_DETAIL_FORBIDDEN, nothing written`, async () => {
        const sid = await newSession();
        const dis = await insertDismissal(sid, IDS.studentCarol, 'ready_for_pickup');
        const base =
          route === 'hold'
            ? { expectedVersion: 1, reason: 'synthetic', responsibleStaffId: STAFF }
            : { expectedVersion: 1, reason: 'synthetic', responsibleStaffId: PICKUP, safeDisposition: 'office_supervised' };
        const rowBefore = await storedDismissal(dis);
        const countsBefore = await globalCounts();
        for (const key of CUSTODY_KEYS) {
          const idem = randomUUID();
          const res = await inject('POST', `/v1/dismissals/${dis}/${route}`, PICKUP, { ...base, [key]: 'SYNTHETIC-CUSTODY-SENTINEL' }, idem);
          assert.equal(res.statusCode, 422, `${route} ${key}: ${res.body}`);
          assert.equal(res.json().code, 'RESTRICTION_DETAIL_FORBIDDEN', `${route} ${key}`);
          assert.doesNotMatch(res.body, /SENTINEL/);
          assert.deepEqual(await storedDismissal(dis), rowBefore, `${route} ${key} changed the row`);
          assert.deepEqual(await globalCounts(), countsBefore, `${route} ${key} wrote audit/outbox/idempotency`);
          // The rejected key was not consumed: the same Idempotency-Key with no custody key is not a replay or a conflict.
          assert.equal(await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key = ?`, [idem]), 0);
        }
        // Control: the same body without custody keys succeeds.
        const ok = await inject('POST', `/v1/dismissals/${dis}/${route}`, PICKUP, base);
        assert.equal(ok.statusCode, 200, ok.body);
      });
    }

    // ------------------------------------------------------------------ 3) NEW-2
    it('NEW-2 repro (approval): owner change lands between pre-check and write → 409 STALE_VERSION, nothing written', async () => {
      const caseId = await newCase(OWNER_A);
      const proposalId = await propose(caseId);
      const v = await caseVersion(caseId);
      const { result, mid, fired } = await raceBeforeWriteTx(
        /approveExceptionSecondary/,
        () => assignOwner(caseId, v, OWNER_D),
        async () => {
          const before = await caseState(caseId);
          const res = await inject('POST', `/v1/exceptions/${caseId}/secondary-approvals`, REVIEWER, { expectedVersion: v, proposalId });
          return { before, res };
        },
      );
      assert.equal(fired, true, 'race hook fired');
      assert.equal((mid as { statusCode: number }).statusCode, 200, 'owner change committed in the window');
      assert.equal(result.res.statusCode, 409, result.res.body);
      assert.equal(result.res.json().code, 'STALE_VERSION');
      const after = await caseState(caseId);
      // Only the owner change landed: version v+1, owner D, no approval, one extra audit (the assign).
      assert.equal(after.version, v + 1);
      assert.equal(after.owner, OWNER_D);
      assert.equal(after.approvals, 0);
      assert.equal(after.proposals, result.before.proposals);
      const actions = await db.all<{ action: string }>(
        `SELECT action FROM audit_event WHERE entity_id = ? AND action = 'exception_secondary_approval'`,
        [caseId],
      );
      assert.equal(actions.length, 0, 'no approval audit');
      // Fresh version: the same reviewer now succeeds.
      const ok = await inject('POST', `/v1/exceptions/${caseId}/secondary-approvals`, REVIEWER, { expectedVersion: v + 1, proposalId });
      assert.equal(ok.statusCode, 201, ok.body);
      assert.equal(await caseVersion(caseId), v + 2);
    });

    it('NEW-2 (approval): a caller who became owner in the window still gets 403 SELF_APPROVAL_FORBIDDEN first', async () => {
      const caseId = await newCase(OWNER_A);
      const proposalId = await propose(caseId);
      const v = await caseVersion(caseId);
      const { result } = await raceBeforeWriteTx(
        /approveExceptionSecondary/,
        () => assignOwner(caseId, v, REVIEWER),
        () => inject('POST', `/v1/exceptions/${caseId}/secondary-approvals`, REVIEWER, { expectedVersion: v, proposalId }),
      );
      assert.equal(result.statusCode, 403, result.body);
      assert.equal(result.json().code, 'SELF_APPROVAL_FORBIDDEN');
      assert.equal((await caseState(caseId)).approvals, 0);
    });

    it('NEW-2 repro (proposal): owner change lands between pre-check and write → 409 STALE_VERSION, nothing written', async () => {
      const caseId = await newCase(OWNER_A);
      const v = await caseVersion(caseId);
      const { result, mid, fired } = await raceBeforeWriteTx(
        /proposeExceptionResolution/,
        () => assignOwner(caseId, v, OWNER_D),
        () =>
          inject('POST', `/v1/exceptions/${caseId}/resolution-proposals`, PROPOSER, {
            expectedVersion: v,
            proposedResolution: 'retain_missing_student',
          }),
      );
      assert.equal(fired, true);
      assert.equal((mid as { statusCode: number }).statusCode, 200);
      assert.equal(result.statusCode, 409, result.body);
      assert.equal(result.json().code, 'STALE_VERSION');
      const after = await caseState(caseId);
      assert.equal(after.version, v + 1);
      assert.equal(after.owner, OWNER_D);
      assert.equal(after.proposals, 0, 'no proposal row');
      const svs = await db.all<{ action: string; state_version: number }>(
        `SELECT action, state_version FROM audit_event WHERE entity_id = ? ORDER BY state_version`,
        [caseId],
      );
      assert.equal(svs.filter((r) => r.action === 'exception_resolution_proposal').length, 0, 'no proposal audit');
      // No state_version tie between the owner assignment and a proposal.
      const tie = svs.filter((r) => Number(r.state_version) === v + 1);
      assert.equal(tie.length, 1);
      // Retry at the fresh version succeeds.
      const ok = await inject('POST', `/v1/exceptions/${caseId}/resolution-proposals`, PROPOSER, {
        expectedVersion: v + 1,
        proposedResolution: 'retain_missing_student',
      });
      assert.equal(ok.statusCode, 201, ok.body);
    });

    it('NEW-2 (proposal): a superseding proposal racing an existing approval does not invalidate it at a stale version', async () => {
      const caseId = await newCase(OWNER_A);
      const proposalId = await propose(caseId);
      const v = await caseVersion(caseId);
      const { result } = await raceBeforeWriteTx(
        /proposeExceptionResolution/,
        () => inject('POST', `/v1/exceptions/${caseId}/secondary-approvals`, REVIEWER, { expectedVersion: v, proposalId }),
        () =>
          inject('POST', `/v1/exceptions/${caseId}/resolution-proposals`, PROPOSER, {
            expectedVersion: v,
            proposedResolution: 'retain_missing_student',
          }),
      );
      assert.equal(result.statusCode, 409, result.body);
      assert.equal(result.json().code, 'STALE_VERSION');
      // The approval written in the window is still valid and the original proposal is current.
      assert.equal(await count(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ? AND valid = 1`, [caseId]), 1);
      assert.equal(
        await count(`SELECT COUNT(*) AS c FROM exception_resolution_proposal WHERE exception_id = ? AND superseded_at IS NULL AND id = ?`, [caseId, proposalId]),
        1,
      );
      assert.equal((await caseState(caseId)).proposals, 1);
    });

    // ------------------------------------------------------------------ 4) 413
    it('body over 1 MiB → 413 PAYLOAD_TOO_LARGE (not 500), nothing written', async () => {
      const sid = await newSession();
      const dis = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
      const rowBefore = await storedDismissal(dis);
      const countsBefore = await globalCounts();
      const big = 'x'.repeat(1024 * 1024 + 16);
      for (const [url, actor] of [
        [`/v1/dismissals/${dis}/hold`, PICKUP],
        ['/v1/sessions', ADMIN],
      ] as const) {
        const res = await inject('POST', url, actor, JSON.stringify({ expectedVersion: 1, reason: big }));
        assert.equal(res.statusCode, 413, `${url}: ${res.body.slice(0, 200)}`);
        const json = res.json();
        assert.equal(json.code, 'PAYLOAD_TOO_LARGE');
        assert.equal(typeof json.message, 'string');
        assert.equal(typeof json.requestId, 'string');
      }
      assert.deepEqual(await storedDismissal(dis), rowBefore);
      assert.deepEqual(await globalCounts(), countsBefore);
      for (const res of [await inject('POST', `/v1/dismissals/${dis}/hold`, PICKUP, JSON.stringify({ expectedVersion: 1, reason: big }))]) {
        assertErrorBody(res.json());
      }
      // P2-059c: reason capped at 500 code points → 422 VALIDATION (under the 1 MiB body limit).
      const overReason = await inject('POST', `/v1/dismissals/${dis}/hold`, PICKUP, {
        expectedVersion: 1,
        reason: 'y'.repeat(501),
      });
      assert.equal(overReason.statusCode, 422, overReason.body.slice(0, 200));
      assert.equal(overReason.json().code, 'VALIDATION');
      assert.match(String(overReason.json().message), /500/);
    });

    // ------------------------------------------------------------------ 5) malformed JSON
    it('malformed or empty JSON body → 400 VALIDATION (not 500), nothing written', async () => {
      const sid = await newSession();
      const dis = await insertDismissal(sid, IDS.studentBob, 'ready_for_pickup');
      const caseId = await newCase(OWNER_A);
      const rowBefore = await storedDismissal(dis);
      const caseBefore = await caseState(caseId);
      const countsBefore = await globalCounts();
      const targets: Array<[string, string]> = [
        [`/v1/dismissals/${dis}/hold`, PICKUP],
        [`/v1/dismissals/${dis}/retain`, PICKUP],
        ['/v1/sessions', ADMIN],
        [`/v1/exceptions/${caseId}/resolution-proposals`, PROPOSER],
        [`/v1/exceptions/${caseId}/secondary-approvals`, REVIEWER],
        [`/v1/exceptions/${caseId}/owner`, ADMIN],
      ];
      const bodies = ['{bad', '{"expectedVersion": 1,', '[1, 2', '{"__proto__": {"x": 1}}', ''];
      for (const [url, actor] of targets) {
        for (const raw of bodies) {
          const res = await inject('POST', url, actor, raw);
          assert.equal(res.statusCode, 400, `${url} ${JSON.stringify(raw)}: ${res.body}`);
          assert.equal(res.json().code, 'VALIDATION', `${url} ${JSON.stringify(raw)}`);
          assertErrorBody(res.json());
        }
      }
      assert.deepEqual(await storedDismissal(dis), rowBefore);
      assert.deepEqual(await caseState(caseId), caseBefore);
      assert.deepEqual(await globalCounts(), countsBefore);
      // Control: a well-formed body on the same route still works.
      const ok = await inject('POST', `/v1/dismissals/${dis}/hold`, PICKUP, { expectedVersion: 1 });
      assert.equal(ok.statusCode, 200, ok.body);
    });
  });
}

describe('P2-056 contract alignment (OpenAPI on main e4a0513, P2-048g)', () => {
  it('GET /dismissals is contracted to LIVE_SESSION_READ_ROLES with guardian/device_adapter ROLE_DENIED', () => {
    const op = openapi.paths['/dismissals'].get;
    assert.match(op.description, /LIVE_SESSION_READ_ROLES/);
    for (const r of LIVE_SESSION_READ_ROLES) assert.match(op.description, new RegExp(r));
    assert.match(op.responses['403'].description, /ROLE_DENIED/);
    assert.match(op.responses['403'].description, /guardian/);
    assert.match(op.responses['403'].description, /device_adapter/);
  });
  it('413 PayloadTooLarge (ErrorBody, 1 MiB) is referenced on hold, proposal, approval and owner routes', () => {
    const r = openapi.components.responses.PayloadTooLarge;
    assert.match(r.description, /1048576/);
    assert.equal(r.content['application/json'].schema.$ref, '#/components/schemas/ErrorBody');
    for (const p of [
      '/dismissals/{dismissalId}/hold',
      '/exceptions/{exceptionId}/resolution-proposals',
      '/exceptions/{exceptionId}/secondary-approvals',
      '/exceptions/{exceptionId}/owner',
      '/sessions',
    ]) {
      assert.equal(openapi.paths[p].post.responses['413']?.$ref, '#/components/responses/PayloadTooLarge', p);
    }
  });
  it('hold contracts 422 RESTRICTION_DETAIL_FORBIDDEN for custody keys', () => {
    const op = openapi.paths['/dismissals/{dismissalId}/hold'].post;
    assert.match(JSON.stringify(op), /RESTRICTION_DETAIL_FORBIDDEN/);
  });
});
