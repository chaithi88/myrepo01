/**
 * TASK-P2-042f — Security P2-045s FAIL obs e and related defects (no policy change).
 *  1) POST /v1/visits/{id}/resolve: a rejected resolve (409 INVALID_TRANSITION / VERSION_CONFLICT)
 *     changes nothing (no vehicle/family re-link, no version bump, no audit, no disassociation),
 *     and batch create/stage/authorize-exit stay blocked with no signal command. Security's
 *     P2-045s reproduction sequence, on sql.js and PGlite.
 *  2) VISIT_DISASSOCIATED is keyed on the visit_disassociation record, not empty vehicle/family.
 *  3) B1 secondary-approval gate at exception resolve runs inside the resolve write transaction.
 *  4) Adding a visit already in a batch is 409 VISIT_ALREADY_BATCHED, not 500.
 *  5) Shared single connection: a statement or transaction from another call chain does not
 *     see, join, or roll back with an open transaction (sql.js, PGlite; pg via a fake pool).
 * Synthetic, test-local identities only. Nothing added to the Oak seed; userOakRcc unchanged.
 * Handoff and Enhanced reserve/commit behaviour is untouched (pending a product decision).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { PgStore } from '../src/db/pg-store.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import type { ActorContext } from '../src/auth/actor.js';
import { resolveException } from '../src/services/exceptionsService.js';
import { ApiError } from '../src/util/errors.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const ADMIN = '33333333-3333-4333-8333-33333334f201'; // school_admin: sessions
const CREATOR = '33333333-3333-4333-8333-33333334f202'; // exception_operator: creates the case
const OWNER = '33333333-3333-4333-8333-33333334f203'; // exception_operator: case owner
const PROPOSER = '33333333-3333-4333-8333-33333334f204'; // exception_operator: writes proposal
const REVIEWER = '33333333-3333-4333-8333-33333334f205'; // exception_operator: independent approver
const RESOLVER = '33333333-3333-4333-8333-33333334f206'; // exception_operator: independent resolver
const RCC = IDS.userOakRcc; // existing rcc_operator + pickup_staff; roles not changed

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
const ticks = async (n = 20) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-042f (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateSeq = 0;

    const inject = (method: 'GET' | 'POST', url: string, actorId: string, body?: unknown) =>
      app.inject({ method, url, headers: authHeaders(actorId, IDS.schoolOak, randomUUID()), payload: body as object | undefined });

    async function insertUser(id: string, roles: string[]) {
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
        id,
        `P2-042f ${roles.join('+')}`,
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
    async function insertVisit(sessionId: string, state: string, withVehicle: boolean): Promise<string> {
      const id = randomUUID();
      await db.run(
        `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
         VALUES (?, ?, ?, ?, 'lane-1', ?, ?, ?, 1)`,
        [id, IDS.tenant, IDS.schoolOak, sessionId, withVehicle ? IDS.vehicleOak : null, withVehicle ? IDS.familyOak : null, state],
      );
      return id;
    }
    async function insertBatch(sessionId: string, state: string, version: number, visitIds: string[]): Promise<string> {
      const id = randomUUID();
      await db.run(
        `INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?)`,
        [id, IDS.tenant, IDS.schoolOak, sessionId, state, version],
      );
      for (const [i, v] of visitIds.entries()) {
        await db.run(`INSERT INTO batch_visit (batch_id, visit_id, ordinal) VALUES (?, ?, ?)`, [id, v, i + 1]);
      }
      return id;
    }
    const visitRow = (id: string) =>
      db.get<{ state: string; version: number; vehicle_id: string | null; family_id: string | null }>(
        `SELECT state, version, vehicle_id, family_id FROM vehicle_visit WHERE id = ?`,
        [id],
      );
    async function visitSnapshot(visitId: string, sessionId: string) {
      const row = await visitRow(visitId);
      return {
        row: { state: String(row!.state), version: Number(row!.version), vehicle: row!.vehicle_id ?? null, family: row!.family_id ?? null },
        audits: await count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ?`, [visitId]),
        disassociations: await count(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [visitId]),
        batches: await count(`SELECT COUNT(*) AS c FROM batch WHERE session_id = ?`, [sessionId]),
        signals: await count(`SELECT COUNT(*) AS c FROM signal_command`),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
        idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE target = ?`, [visitId]),
      };
    }
    /** Disassociate a needs_resolution visit with vehicle+family via the real route (Security's setup). */
    async function disassociatedVisit(sessionId: string): Promise<string> {
      const v = await insertVisit(sessionId, 'needs_resolution', true);
      const d = await inject('POST', `/v1/visits/${v}/resolve`, RCC, { expectedVersion: 1, unknown: true });
      assert.equal(d.statusCode, 200, d.body);
      const row = await visitRow(v);
      assert.equal(row?.state, 'queued');
      assert.equal(Number(row?.version), 2);
      assert.equal(row?.vehicle_id ?? null, null);
      return v;
    }
    async function withTrigger(table: string, timing: string, when: string, fn: () => Promise<void>) {
      const name = `p2042f_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
      if (db.driver === 'sqljs') {
        await db.exec(`CREATE TRIGGER ${name} ${timing} ON ${table} WHEN ${when} BEGIN SELECT RAISE(ABORT, 'p2042f forced'); END;`);
      } else {
        await db.exec(`CREATE FUNCTION ${name}_fn() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'p2042f forced'; RETURN NEW; END $$ LANGUAGE plpgsql;`);
        await db.exec(`CREATE TRIGGER ${name} ${timing} ON ${table} FOR EACH ROW WHEN (${when}) EXECUTE FUNCTION ${name}_fn();`);
      }
      try {
        await fn();
      } finally {
        await db.exec(db.driver === 'sqljs' ? `DROP TRIGGER ${name};` : `DROP TRIGGER ${name} ON ${table}; DROP FUNCTION ${name}_fn();`);
      }
    }

    before(async () => {
      db =
        driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      await insertUser(ADMIN, ['school_admin']);
      for (const id of [CREATOR, OWNER, PROPOSER, REVIEWER, RESOLVER]) await insertUser(id, ['exception_operator']);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    // ---------------------------------------------------------------- item 1
    describe('1. rejected visit resolve changes nothing (Security P2-045s obs e)', { concurrency: 1 }, () => {
      it('P2-045s "rebind bypass": queued disassociated visit, correct version + selectedVehicleId → 409 INVALID_TRANSITION, nothing changes, batching stays blocked, no signal', async () => {
        const sid = await newSession();
        const dv = await disassociatedVisit(sid);
        const pre = await inject('POST', '/v1/batches', RCC, { sessionId: sid, laneId: 'lane-1', visitIds: [dv] });
        assert.equal(pre.statusCode, 409, pre.body);
        assert.equal(pre.json().code, 'VISIT_DISASSOCIATED');
        const before = await visitSnapshot(dv, sid);
        assert.equal(before.disassociations, 1);

        const rb = await inject('POST', `/v1/visits/${dv}/resolve`, RCC, { expectedVersion: 2, selectedVehicleId: IDS.vehicleOak });
        assert.equal(rb.statusCode, 409, rb.body);
        assert.equal(rb.json().code, 'INVALID_TRANSITION');
        assert.deepEqual(await visitSnapshot(dv, sid), before, 'rejected resolve must not change visit/audit/disassociation/batch/signal/outbox');

        const create = await inject('POST', '/v1/batches', RCC, { sessionId: sid, laneId: 'lane-1', visitIds: [dv] });
        assert.equal(create.statusCode, 409, create.body);
        assert.equal(create.json().code, 'VISIT_DISASSOCIATED');
        assert.equal(await count(`SELECT COUNT(*) AS c FROM batch WHERE session_id = ?`, [sid]), 0, 'no batch exists, so lock has nothing to act on');

        // Defense in depth for a batch that already holds it (Security inserted one directly).
        const bid = await insertBatch(sid, 'locked', 2, [dv]);
        const signals0 = await count(`SELECT COUNT(*) AS c FROM signal_command`);
        const stage = await inject('POST', `/v1/batches/${bid}/stage`, RCC, { expectedVersion: 2, studentIds: [IDS.studentAlice] });
        assert.equal(stage.statusCode, 409, stage.body);
        assert.equal(stage.json().code, 'VISIT_DISASSOCIATED');
        await db.run(`UPDATE batch SET state = 'staging', version = 3 WHERE id = ?`, [bid]);
        const exit = await inject('POST', `/v1/batches/${bid}/authorize-exit`, RCC, { expectedVersion: 3, staffMovementConfirmation: true });
        assert.equal(exit.statusCode, 409, exit.body);
        assert.equal(exit.json().code, 'VISIT_DISASSOCIATED');
        assert.equal(await count(`SELECT COUNT(*) AS c FROM signal_command`), signals0, 'no signal command written');
        assert.equal(await count(`SELECT COUNT(*) AS c FROM signal_command WHERE batch_id = ?`, [bid]), 0);
        assert.equal((await db.get<{ state: string }>(`SELECT state FROM batch WHERE id = ?`, [bid]))?.state, 'staging');
      });

      it('P2-045s "re-bind attempt": stale expectedVersion + selectedVehicleId → 409 VERSION_CONFLICT, nothing changes', async () => {
        const sid = await newSession();
        const dv = await disassociatedVisit(sid);
        const before = await visitSnapshot(dv, sid);
        const rb = await inject('POST', `/v1/visits/${dv}/resolve`, RCC, { expectedVersion: 999, selectedVehicleId: IDS.vehicleOak });
        assert.equal(rb.statusCode, 409, rb.body);
        assert.equal(rb.json().code, 'VERSION_CONFLICT');
        assert.deepEqual(await visitSnapshot(dv, sid), before);
        const create = await inject('POST', '/v1/batches', RCC, { sessionId: sid, laneId: 'lane-1', visitIds: [dv] });
        assert.equal(create.json().code, 'VISIT_DISASSOCIATED');
      });

      it('stale version on a needs_resolution visit with selectedVehicleId leaves vehicle/family unset', async () => {
        const sid = await newSession();
        const v = await insertVisit(sid, 'needs_resolution', false);
        const before = await visitSnapshot(v, sid);
        const r = await inject('POST', `/v1/visits/${v}/resolve`, RCC, { expectedVersion: 7, selectedVehicleId: IDS.vehicleOak });
        assert.equal(r.statusCode, 409, r.body);
        assert.equal(r.json().code, 'VERSION_CONFLICT');
        assert.deepEqual(await visitSnapshot(v, sid), before);
      });

      it('a forced failure inside the resolve transaction rolls back the vehicle re-link and version bump', async () => {
        const sid = await newSession();
        const v = await insertVisit(sid, 'needs_resolution', false);
        const before = await visitSnapshot(v, sid);
        // Fail on the vehicle/family write, after the state/version UPDATE already ran in the tx.
        await withTrigger('vehicle_visit', 'BEFORE UPDATE', db.driver === 'sqljs' ? 'NEW.vehicle_id IS NOT NULL' : 'NEW.vehicle_id IS NOT NULL', async () => {
          const r = await inject('POST', `/v1/visits/${v}/resolve`, RCC, { expectedVersion: 1, selectedVehicleId: IDS.vehicleOak });
          assert.equal(r.statusCode, 500, r.body);
        });
        assert.deepEqual(await visitSnapshot(v, sid), before);
      });

      it('a valid resolve with selectedVehicleId still links vehicle/family and bumps the version once', async () => {
        const sid = await newSession();
        const v = await insertVisit(sid, 'needs_resolution', false);
        const r = await inject('POST', `/v1/visits/${v}/resolve`, RCC, { expectedVersion: 1, selectedVehicleId: IDS.vehicleOak });
        assert.equal(r.statusCode, 200, r.body);
        const row = await visitRow(v);
        assert.equal(row?.state, 'queued');
        assert.equal(Number(row?.version), 2);
        assert.equal(row?.vehicle_id, IDS.vehicleOak);
        assert.equal(row?.family_id, IDS.familyOak);
        assert.equal(await count(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [v]), 0);
      });
    });

    // ---------------------------------------------------------------- item 2
    describe('2. VISIT_DISASSOCIATED keyed on the disassociation record', { concurrency: 1 }, () => {
      it('a disassociated visit stays blocked even if vehicle/family are repopulated', async () => {
        const sid = await newSession();
        const dv = await disassociatedVisit(sid);
        await db.run(`UPDATE vehicle_visit SET vehicle_id = ?, family_id = ? WHERE id = ?`, [IDS.vehicleOak, IDS.familyOak, dv]);
        const create = await inject('POST', '/v1/batches', RCC, { sessionId: sid, laneId: 'lane-1', visitIds: [dv] });
        assert.equal(create.statusCode, 409, create.body);
        assert.equal(create.json().code, 'VISIT_DISASSOCIATED');
        const bid = await insertBatch(sid, 'locked', 2, [dv]);
        const stage = await inject('POST', `/v1/batches/${bid}/stage`, RCC, { expectedVersion: 2, studentIds: [IDS.studentAlice] });
        assert.equal(stage.json().code, 'VISIT_DISASSOCIATED');
        await db.run(`UPDATE batch SET state = 'staging', version = 3 WHERE id = ?`, [bid]);
        const signals0 = await count(`SELECT COUNT(*) AS c FROM signal_command`);
        const exit = await inject('POST', `/v1/batches/${bid}/authorize-exit`, RCC, { expectedVersion: 3, staffMovementConfirmation: true });
        assert.equal(exit.json().code, 'VISIT_DISASSOCIATED');
        assert.equal(await count(`SELECT COUNT(*) AS c FROM signal_command`), signals0);
      });

      it('a queued visit with no vehicle/family and no disassociation record is not misclassified', async () => {
        const sid = await newSession();
        const v = await insertVisit(sid, 'needs_resolution', false);
        const r = await inject('POST', `/v1/visits/${v}/resolve`, RCC, { expectedVersion: 1 });
        assert.equal(r.statusCode, 200, r.body);
        const row = await visitRow(v);
        assert.equal(row?.state, 'queued');
        assert.equal(row?.vehicle_id ?? null, null);
        const create = await inject('POST', '/v1/batches', RCC, { sessionId: sid, laneId: 'lane-1', visitIds: [v] });
        assert.equal(create.statusCode, 201, create.body);
      });
    });

    // ---------------------------------------------------------------- item 3
    describe('3. B1 gate inside the resolve write transaction', { concurrency: 1 }, () => {
      /**
       * No B1 type has an executable resolution this wave, so the gate is not reachable through
       * the custody/staff_disagreement types. To exercise it, a custody case gets a real stored
       * proposal + independent approval through the routes, then the row is re-typed (SQL) to
       * mismatched_tag_plate with secondary review still required and a case visit, so the
       * executable disassociate_false_observation path runs through the gate.
       */
      async function gatedCase(sid: string) {
        const visitId = await insertVisit(sid, 'needs_resolution', true);
        const c = await inject('POST', '/v1/exceptions', CREATOR, {
          sessionId: sid,
          type: 'custody_restriction',
          severity: 'critical',
          reason: 'Synthetic P2-042f case.',
          ownerUserId: OWNER,
        });
        assert.equal(c.statusCode, 201, c.body);
        const caseId = c.json().exceptionId as string;
        const p = await inject('POST', `/v1/exceptions/${caseId}/resolution-proposals`, PROPOSER, {
          expectedVersion: 1,
          proposedResolution: 'disassociate_false_observation',
        });
        assert.equal(p.statusCode, 201, p.body);
        const a = await inject('POST', `/v1/exceptions/${caseId}/secondary-approvals`, REVIEWER, {
          expectedVersion: 2,
          proposalId: p.json().proposal.proposalId,
        });
        assert.equal(a.statusCode, 201, a.body);
        await db.run(
          `UPDATE exception_case SET exception_type = 'mismatched_tag_plate', visit_id = ?, secondary_reviewer_required = ? WHERE id = ?`,
          [visitId, 1, caseId],
        );
        return { caseId, visitId, version: 3 };
      }
      const resolverCtx: ActorContext = {
        actorId: RESOLVER,
        tenantId: IDS.tenant,
        schoolId: IDS.schoolOak,
        roles: ['exception_operator'],
        displayName: 'synthetic',
        membershipVersion: 1,
      };
      const resolveBody = (v: number) => ({ expectedVersion: v, resolution: 'disassociate_false_observation', reason: 'Synthetic P2-042f.' });
      async function caseSnapshot(caseId: string, visitId: string) {
        const c = await db.get<{ state: string; version: number; resolution: string | null }>(
          `SELECT state, version, resolution FROM exception_case WHERE id = ?`,
          [caseId],
        );
        return {
          c: { state: String(c!.state), version: Number(c!.version), resolution: c!.resolution ?? null },
          visit: await visitRow(visitId).then((r) => ({ state: String(r!.state), version: Number(r!.version), vehicle: r!.vehicle_id ?? null })),
          approvalsValid: await count(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ? AND valid = 1`, [caseId]),
          dis: await count(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [visitId]),
          audits: await count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id IN (?, ?) AND action IN ('exception_resolve','visit_disassociate_observation')`, [caseId, visitId]),
          outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event WHERE aggregate_id = ? AND event_type = 'exception.resolved'`, [caseId]),
        };
      }

      it('the gate reads and the resolve writes run inside one transaction', async () => {
        const sid = await newSession();
        const { caseId, version } = await gatedCase(sid);
        let depth = 0;
        let txCount = 0;
        const log: Array<{ sql: string; tx: number }> = [];
        const spy: DbClient = {
          driver: db.driver,
          exec: (sql) => db.exec(sql),
          run: (sql, p) => (log.push({ sql, tx: depth > 0 ? txCount : 0 }), db.run(sql, p)),
          get: (sql, p) => (log.push({ sql, tx: depth > 0 ? txCount : 0 }), db.get(sql, p)),
          all: (sql, p) => (log.push({ sql, tx: depth > 0 ? txCount : 0 }), db.all(sql, p)),
          transaction: async (fn) => {
            if (depth === 0) txCount += 1;
            depth += 1;
            try {
              return await db.transaction(fn);
            } finally {
              depth -= 1;
            }
          },
          close: () => db.close(),
        };
        const out = await resolveException(spy, resolverCtx, caseId, resolveBody(version));
        assert.equal(out.exception.status, 'resolved');
        const gateReads = log.filter((l) => /FROM exception_secondary_approval/.test(l.sql));
        const proposalReads = log.filter((l) => /FROM exception_resolution_proposal/.test(l.sql));
        const resolveWrite = log.filter((l) => /UPDATE exception_case\s+SET state = 'resolved'/.test(l.sql));
        assert.ok(gateReads.length > 0 && proposalReads.length > 0 && resolveWrite.length === 1);
        const txIds = new Set([...gateReads, ...proposalReads, ...resolveWrite].map((l) => l.tx));
        assert.equal(txIds.size, 1, `gate and write in different scopes: ${[...txIds]}`);
        assert.notEqual([...txIds][0], 0, 'gate ran outside a transaction');
        assert.equal(txCount, 1);
      });

      it('an approval invalidation racing the resolve cannot land between gate check and write', async () => {
        const sid = await newSession();
        const { caseId, visitId, version } = await gatedCase(sid);
        const go = deferred();
        // Competitor runs in its own call chain (registered here, outside the resolve).
        const order: string[] = [];
        const competitor = go.promise.then(async () => {
          await db.run(`UPDATE exception_secondary_approval SET valid = 0 WHERE exception_id = ?`, [caseId]);
          order.push('invalidated');
          return 'invalidated';
        });
        let fired = false;
        const hooked: DbClient = {
          driver: db.driver,
          exec: (sql) => db.exec(sql),
          run: async (sql, p) => {
            const res = await db.run(sql, p);
            if (/UPDATE exception_case\s+SET state = 'resolved'/.test(sql)) order.push('resolve-write');
            return res;
          },
          get: (sql, p) => db.get(sql, p),
          all: async (sql, p) => {
            const rows = await db.all(sql, p);
            if (!fired && /FROM exception_secondary_approval/.test(sql)) {
              fired = true;
              order.push('gate-check');
              go.resolve();
              await ticks(); // give the competitor every chance to interleave
            }
            return rows;
          },
          transaction: (fn) => db.transaction(fn),
          close: () => db.close(),
        };
        const res = await resolveException(hooked, resolverCtx, caseId, resolveBody(version));
        assert.equal(await competitor, 'invalidated');
        assert.equal(res.exception.status, 'resolved');
        assert.deepEqual(order, ['gate-check', 'resolve-write', 'invalidated']);
        // The invalidation was serialized after the commit; it did not slip in before the write.
        const snap = await caseSnapshot(caseId, visitId);
        assert.equal(snap.c.state, 'resolved');
        assert.equal(snap.approvalsValid, 0);
      });

      it('after invalidation, resolve is rejected with SECONDARY_APPROVAL_STALE and nothing changes', async () => {
        const sid = await newSession();
        const { caseId, visitId, version } = await gatedCase(sid);
        await db.run(`UPDATE exception_secondary_approval SET valid = 0 WHERE exception_id = ?`, [caseId]);
        const before = await caseSnapshot(caseId, visitId);
        const r = await inject('POST', `/v1/exceptions/${caseId}/resolve`, RESOLVER, resolveBody(version));
        assert.equal(r.statusCode, 409, r.body);
        assert.equal(r.json().code, 'SECONDARY_APPROVAL_STALE');
        assert.deepEqual(await caseSnapshot(caseId, visitId), before);
      });

      it('a forced failure after the gate passes rolls back the gate-protected resolve entirely', async () => {
        const sid = await newSession();
        const { caseId, visitId, version } = await gatedCase(sid);
        const before = await caseSnapshot(caseId, visitId);
        await withTrigger('audit_event', 'BEFORE INSERT', `NEW.action = 'exception_resolve'`, async () => {
          const r = await inject('POST', `/v1/exceptions/${caseId}/resolve`, RESOLVER, resolveBody(version));
          assert.equal(r.statusCode, 500, r.body);
        });
        assert.deepEqual(await caseSnapshot(caseId, visitId), before, 'no case, visit, disassociation, audit, or outbox change');
        const ok = await inject('POST', `/v1/exceptions/${caseId}/resolve`, RESOLVER, resolveBody(version));
        assert.equal(ok.statusCode, 200, ok.body);
      });
    });

    // ---------------------------------------------------------------- item 4
    describe('4. visit already in a batch → 409 VISIT_ALREADY_BATCHED', { concurrency: 1 }, () => {
      it('second batch for the same visit, Security sequence (visit placed in a batch while queued), and duplicate ids', async () => {
        const sid = await newSession();
        const v1 = await insertVisit(sid, 'queued', true);
        const a = await inject('POST', '/v1/batches', RCC, { sessionId: sid, laneId: 'lane-1', visitIds: [v1] });
        assert.equal(a.statusCode, 201, a.body);
        const batches0 = await count(`SELECT COUNT(*) AS c FROM batch WHERE session_id = ?`, [sid]);
        const b = await inject('POST', '/v1/batches', RCC, { sessionId: sid, laneId: 'lane-1', visitIds: [v1] });
        assert.equal(b.statusCode, 409, b.body);
        assert.equal(b.json().code, 'VISIT_ALREADY_BATCHED');

        const v2 = await insertVisit(sid, 'queued', true);
        await insertBatch(sid, 'locked', 2, [v2]);
        const c = await inject('POST', '/v1/batches', RCC, { sessionId: sid, laneId: 'lane-1', visitIds: [v2] });
        assert.equal(c.statusCode, 409, c.body);
        assert.equal(c.json().code, 'VISIT_ALREADY_BATCHED');

        const v3 = await insertVisit(sid, 'queued', true);
        const d = await inject('POST', '/v1/batches', RCC, { sessionId: sid, laneId: 'lane-1', visitIds: [v3, v3] });
        assert.equal(d.statusCode, 409, d.body);
        assert.equal(d.json().code, 'VISIT_ALREADY_BATCHED');
        assert.equal((await visitRow(v3))?.state, 'queued', 'failed create rolled back');
        assert.equal(await count(`SELECT COUNT(*) AS c FROM batch WHERE session_id = ?`, [sid]), batches0 + 1, 'only the directly inserted batch was added');
      });
    });

    // ---------------------------------------------------------------- item 5
    describe('5. shared connection: other call chains do not see, join, or roll back with an open tx', { concurrency: 1 }, () => {
      it('outside reads/writes/transactions wait for the open transaction and are independent of its rollback', async () => {
        await db.exec(`CREATE TABLE IF NOT EXISTS p2042f_probe (id TEXT PRIMARY KEY)`);
        const inserted = deferred();
        const release = deferred();
        const t1 = db.transaction(async () => {
          await db.run(`INSERT INTO p2042f_probe (id) VALUES ('t1-uncommitted')`);
          // nested call in the same call chain still joins
          await db.transaction(async () => {
            await db.run(`INSERT INTO p2042f_probe (id) VALUES ('t1-nested')`);
          });
          inserted.resolve();
          await release.promise;
          throw new Error('t1 rollback');
        });
        await inserted.promise;
        const settled: string[] = [];
        const reader = db.get<{ id: string }>(`SELECT id FROM p2042f_probe WHERE id = 't1-uncommitted'`).finally(() => settled.push('reader'));
        const writer = db.run(`INSERT INTO p2042f_probe (id) VALUES ('outside-write')`).finally(() => settled.push('writer'));
        const t2 = db
          .transaction(async () => {
            await db.run(`INSERT INTO p2042f_probe (id) VALUES ('t2-commit')`);
          })
          .finally(() => settled.push('t2'));
        await ticks(50);
        assert.deepEqual(settled, [], 'nothing from another call chain ran while t1 was open');
        release.resolve();
        await assert.rejects(t1, /t1 rollback/);
        assert.equal(await reader, undefined, 'reader never saw uncommitted t1 state');
        await writer;
        await t2;
        const ids = (await db.all<{ id: string }>(`SELECT id FROM p2042f_probe ORDER BY id`)).map((r) => String(r.id));
        assert.deepEqual(ids, ['outside-write', 't2-commit'], 'outside write and t2 survived t1 rollback; t1 rows gone');
        await db.exec(`DROP TABLE p2042f_probe`);
      });

      it('concurrent API requests during an open transaction complete correctly afterwards', async () => {
        const sid = await newSession();
        const v = await insertVisit(sid, 'needs_resolution', true);
        const release = deferred();
        const opened = deferred();
        const t1 = db.transaction(async () => {
          await db.run(`UPDATE vehicle_visit SET lane_id = 'lane-x' WHERE id = ?`, [v]);
          opened.resolve();
          await release.promise;
          throw new Error('rollback');
        });
        await opened.promise;
        const req = inject('POST', `/v1/visits/${v}/resolve`, RCC, { expectedVersion: 1, unknown: true });
        await ticks(50);
        release.resolve();
        await assert.rejects(t1);
        const r = await req;
        assert.equal(r.statusCode, 200, r.body);
        const row = await db.get<{ lane_id: string; version: number }>(`SELECT lane_id, version FROM vehicle_visit WHERE id = ?`, [v]);
        assert.equal(row?.lane_id, 'lane-1', 't1 rolled back alone');
        assert.equal(Number(row?.version), 2, 'request committed independently');
      });
    });
  });
}

describe('P2-042f item 5 (pg adapter, fake pool)', () => {
  it('outside queries use the pool, concurrent transactions get their own client, nested joins', async () => {
    const log: string[] = [];
    let next = 0;
    const fakePool = {
      connect: async () => {
        const id = `c${++next}`;
        return {
          query: async (text: string) => {
            log.push(`${id}:${text.split(/\s+/)[0]}`);
            return { rows: [] };
          },
          release: () => log.push(`${id}:release`),
        };
      },
      query: async (text: string) => {
        log.push(`pool:${text.split(/\s+/)[0]}`);
        return { rows: [] };
      },
      end: async () => {},
    };
    const Ctor = PgStore as unknown as new (pool: unknown) => DbClient;
    const store = new Ctor(fakePool);
    const opened = deferred();
    const release = deferred();
    const t1 = store.transaction(async () => {
      await store.run(`INSERT INTO a VALUES (1)`);
      await store.transaction(async () => {
        await store.run(`UPDATE a SET x = 1`);
      });
      opened.resolve();
      await release.promise;
      throw new Error('t1 rollback');
    });
    await opened.promise;
    await store.get(`SELECT 1`);
    await store.transaction(async () => {
      await store.run(`DELETE FROM b`);
    });
    release.resolve();
    await assert.rejects(t1, /t1 rollback/);
    assert.deepEqual(log, [
      'c1:BEGIN',
      'c1:INSERT',
      'c1:UPDATE',
      'pool:SELECT',
      'c2:BEGIN',
      'c2:DELETE',
      'c2:COMMIT',
      'c2:release',
      'c1:ROLLBACK',
      'c1:release',
    ]);
  });

  it('error type sanity', () => {
    assert.ok(new ApiError(409, 'VISIT_ALREADY_BATCHED', 'x') instanceof Error);
  });
});
