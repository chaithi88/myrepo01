/**
 * TASK-P2-099 part 2 — POST /v1/batches/{id}/lock refuses a batch holding a disassociated visit.
 * stageBatch / authorizeBatchExit already ran assertBatchHasNoDisassociatedVisit (P2-042d/f);
 * lockBatch did not, so a forming batch with a disassociated visit (one that predates the record,
 * or one inserted directly as in Security's P2-045s sequence) could still be locked.
 * Same code (409 VISIT_DISASSOCIATED) and order as stageBatch: scoped batch lookup (404) first,
 * then the disassociation check, then the state/version transition; re-checked inside the write
 * transaction. A refusal writes nothing (batch row, audit, signal, outbox, idempotency record).
 * Roles unchanged: the existing RCC_OPS_ROLES actor (userOakRcc). Synthetic, test-local data only.
 * Drivers: sqljs + pglite by default; RG_P2099_DRIVERS=pg (with RG_QA_PG_ADMIN_URL) adds a
 * throwaway TCP Postgres via the guarded acceptance harness.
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

type Driver = 'sqljs' | 'pglite' | 'pg';
const drivers: Driver[] = (process.env.RG_P2099_DRIVERS ?? 'sqljs,pglite')
  .split(',').map((d) => d.trim()).filter((d): d is Driver => d === 'sqljs' || d === 'pglite' || d === 'pg');

const ADMIN = '33333333-3333-4333-8333-33333334f991'; // test-local school_admin: creates/starts sessions
const RCC = IDS.userOakRcc; // existing rcc_operator; roles not changed

for (const driver of drivers) {
  describe(`P2-099 lockBatch disassociated-visit block (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dropDb: (() => Promise<void>) | null = null;
    let dateSeq = 0;

    const post = (url: string, actorId: string, body: unknown, key = randomUUID(), school = IDS.schoolOak) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actorId, school, key), payload: body as object });
    const count = async (sql: string, params: string[] = []) => Number((await db.get<{ c: number }>(sql, params))?.c ?? 0);

    async function newSession(): Promise<string> {
      dateSeq += 1;
      const c = await post('/v1/sessions', ADMIN, { schoolId: IDS.schoolOak, schoolDate: schoolDateOffset(dateSeq), mode: 'STANDARD', policyRevision: 1 });
      assert.equal(c.statusCode, 201, c.body);
      const sid = c.json().sessionId as string;
      const s = await post(`/v1/sessions/${sid}/start`, ADMIN, { expectedVersion: 1 });
      assert.equal(s.statusCode, 200, s.body);
      return sid;
    }
    async function insertVisit(sid: string): Promise<string> {
      const id = randomUUID();
      await db.run(
        `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
         VALUES (?, ?, ?, ?, 'lane-1', NULL, NULL, 'queued', 2)`,
        [id, IDS.tenant, IDS.schoolOak, sid],
      );
      return id;
    }
    async function disassociate(sid: string, visitId: string) {
      await db.run(
        `INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, prior_vehicle_id, prior_family_id, visit_version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 2)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, sid, visitId, RCC, IDS.vehicleOak, IDS.familyOak],
      );
    }
    async function insertBatch(sid: string, state: string, version: number, visitIds: string[]): Promise<string> {
      const id = randomUUID();
      await db.run(`INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?)`, [id, IDS.tenant, IDS.schoolOak, sid, state, version]);
      for (const [i, v] of visitIds.entries()) await db.run(`INSERT INTO batch_visit (batch_id, visit_id, ordinal) VALUES (?, ?, ?)`, [id, v, i + 1]);
      return id;
    }
    async function snapshot(bid: string) {
      const b = await db.get<{ state: string; version: number }>(`SELECT state, version FROM batch WHERE id = ?`, [bid]);
      return {
        batch: { state: String(b!.state), version: Number(b!.version) },
        batchVisits: await count(`SELECT COUNT(*) AS c FROM batch_visit WHERE batch_id = ?`, [bid]),
        audits: await count(`SELECT COUNT(*) AS c FROM audit_event`),
        signals: await count(`SELECT COUNT(*) AS c FROM signal_command`),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
        idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE target = ?`, [bid]),
        disassociations: await count(`SELECT COUNT(*) AS c FROM visit_disassociation`),
      };
    }

    before(async () => {
      if (driver === 'pg') {
        const harness = '../../../tests/acceptance/tcp-pg-harness.js';
        const { openTcpPgStore } = (await import(harness)) as { openTcpPgStore: () => Promise<{ db: DbClient; info: { dropDatabase: () => Promise<void> } }> };
        const opened = await openTcpPgStore();
        db = opened.db;
        dropDb = opened.info.dropDatabase;
      } else {
        db = driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      }
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-099 admin', ?)`, [ADMIN, `${ADMIN.slice(-8)}@synthetic.invalid`]);
      await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, ADMIN, JSON.stringify(['school_admin'])]);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
      if (dropDb) await dropDb();
    });

    it('control: a forming batch without a disassociated visit locks (200, version +1)', async () => {
      const sid = await newSession();
      const bid = await insertBatch(sid, 'forming', 1, [await insertVisit(sid)]);
      const r = await post(`/v1/batches/${bid}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true });
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.json().state, 'locked');
      assert.equal(Number(r.json().version), 2);
    });

    it('forming batch holding a disassociated visit → 409 VISIT_DISASSOCIATED, nothing written; same-key retry still refused', async () => {
      const sid = await newSession();
      const ok = await insertVisit(sid);
      const dv = await insertVisit(sid);
      await disassociate(sid, dv);
      const bid = await insertBatch(sid, 'forming', 1, [ok, dv]);
      const before = await snapshot(bid);
      const key = randomUUID();
      for (const attempt of [1, 2]) {
        const r = await post(`/v1/batches/${bid}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true }, key);
        assert.equal(r.statusCode, 409, `attempt ${attempt}: ${r.body}`);
        assert.equal(r.json().code, 'VISIT_DISASSOCIATED', `attempt ${attempt}`);
        assert.deepEqual(await snapshot(bid), before, `attempt ${attempt}: refusal wrote something`);
      }
    });

    it('same code and order as stageBatch: disassociation is reported before a stale version or wrong state', async () => {
      const sid = await newSession();
      const dv = await insertVisit(sid);
      await disassociate(sid, dv);
      const forming = await insertBatch(sid, 'forming', 1, [dv]);
      const stale = await post(`/v1/batches/${forming}/lock`, RCC, { expectedVersion: 9, physicalOrderConfirmed: true });
      assert.equal(stale.statusCode, 409, stale.body);
      assert.equal(stale.json().code, 'VISIT_DISASSOCIATED', 'disassociation before STALE_VERSION');
      const dv2 = await insertVisit(sid);
      await disassociate(sid, dv2);
      const locked = await insertBatch(sid, 'locked', 2, [await insertVisit(sid), dv2]);
      const before = await snapshot(locked);
      const lockLocked = await post(`/v1/batches/${locked}/lock`, RCC, { expectedVersion: 2, physicalOrderConfirmed: true });
      const stageLocked = await post(`/v1/batches/${locked}/stage`, RCC, { expectedVersion: 2, studentIds: [IDS.studentAlice] });
      assert.equal(lockLocked.statusCode, 409, lockLocked.body);
      assert.equal(lockLocked.json().code, 'VISIT_DISASSOCIATED', 'disassociation before INVALID_TRANSITION');
      assert.equal(stageLocked.statusCode, lockLocked.statusCode);
      assert.equal(stageLocked.json().code, lockLocked.json().code, 'lock and stage agree');
      assert.deepEqual(await snapshot(locked), before);
    });

    it('scope first: another school\'s actor gets 404 BATCH_NOT_FOUND, not the disassociation detail', async () => {
      const sid = await newSession();
      const dv = await insertVisit(sid);
      await disassociate(sid, dv);
      const bid = await insertBatch(sid, 'forming', 1, [dv]);
      const before = await snapshot(bid);
      const r = await post(`/v1/batches/${bid}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true }, randomUUID(), IDS.schoolPine);
      assert.ok([403, 404].includes(r.statusCode), r.body);
      assert.notEqual(r.json().code, 'VISIT_DISASSOCIATED');
      assert.doesNotMatch(r.body, new RegExp(dv));
      assert.deepEqual(await snapshot(bid), before);
    });

    it('re-checked inside the write transaction: a disassociation recorded after the pre-check still refuses, nothing written', async () => {
      const sid = await newSession();
      const dv = await insertVisit(sid);
      const bid = await insertBatch(sid, 'forming', 1, [dv]);
      const before = await snapshot(bid);
      const origAll = db.all.bind(db);
      const origTx = db.transaction.bind(db);
      let preChecked = false;
      let injected = false;
      const d = db as unknown as { all: typeof db.all; transaction: typeof db.transaction };
      d.all = (async (sql: string, params?: never) => {
        if (/FROM batch_visit WHERE batch_id = \?/.test(sql)) preChecked = true;
        return origAll(sql, params);
      }) as typeof db.all;
      d.transaction = (async (fn: () => Promise<unknown>) => {
        if (preChecked && !injected) {
          injected = true;
          await disassociate(sid, dv); // lands between the pre-check and the write transaction
        }
        return origTx(fn);
      }) as typeof db.transaction;
      try {
        const r = await post(`/v1/batches/${bid}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true });
        assert.equal(injected, true, 'disassociation was injected after the pre-check');
        assert.equal(r.statusCode, 409, r.body);
        assert.equal(r.json().code, 'VISIT_DISASSOCIATED');
      } finally {
        d.all = origAll;
        d.transaction = origTx;
      }
      assert.deepEqual(await snapshot(bid), { ...before, disassociations: before.disassociations + 1 });
    });
  });
}
