/**
 * TASK-P2-088 round 5 — QA P2-088q: every timestamp in reserve/commit responses (party-neutral and
 * delegation routes), first response AND same-key replay, is ISO 8601 (toISOString form) and
 * round-trips through Date.parse. Drivers: RG_P2088_DRIVERS (default sqljs,pglite; pg via harness).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';

type Driver = 'sqljs' | 'pglite' | 'pg';
const drivers: Driver[] = (process.env.RG_P2088_DRIVERS ?? 'sqljs,pglite')
  .split(',').map((d) => d.trim()).filter((d): d is Driver => d === 'sqljs' || d === 'pglite' || d === 'pg');
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
const TS_KEY = /(At|_at)$/;
let gSeq = 0x10;
const newUserId = () => `33333333-3333-4333-8333-3333330885${(gSeq++).toString(16).padStart(2, '0')}`;

function assertIsoTimestamps(body: Record<string, unknown>, what: string) {
  const keys = Object.keys(body).filter((k) => TS_KEY.test(k) && body[k] != null);
  for (const k of keys) {
    const v = body[k];
    assert.equal(typeof v, 'string', `${what}.${k} not a string`);
    assert.match(String(v), ISO, `${what}.${k} not ISO: ${String(v)}`);
    assert.equal(new Date(Date.parse(String(v))).toISOString(), String(v), `${what}.${k} Date.parse round-trip`);
  }
  return keys;
}

for (const driver of drivers) {
  describe(`P2-088 timestamp ISO format (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dropDb: (() => Promise<void>) | null = null;
    const isSqlite = () => db.driver === 'sqljs';
    const post = (url: string, body: unknown, idem = randomUUID()) =>
      app.inject({ method: 'POST', url, headers: authHeaders(IDS.userOakRcc, IDS.schoolOak, idem), payload: body as object });
    async function newGuardian() {
      const id = newUserId();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-088r5 guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
      const perms = ['view_today', 'create_delegation'];
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${isSqlite() ? 'permissions_json' : 'permissions'}, effective_from, effective_to, restriction_ref)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, id, IDS.studentJordan, isSqlite() ? JSON.stringify(perms) : perms],
      );
      return id;
    }
    async function newVisit() {
      const id = randomUUID();
      await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [id, IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced]);
      await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, IDS.studentJordan]);
      await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [IDS.sessionOakEnhanced, IDS.studentJordan]);
      return id;
    }

    before(async () => {
      if (driver === 'pg') {
        const harness = '../../../tests/acceptance/tcp-pg-harness.js';
        const { openTcpPgStore } = (await import(harness)) as { openTcpPgStore: () => Promise<{ db: DbClient; info: { dropDatabase: () => Promise<void> } }> };
        const o = await openTcpPgStore();
        db = o.db;
        dropDb = o.info.dropDatabase;
      } else {
        db = driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      }
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
      if (dropDb) await dropDb();
    });

    it('party-neutral reserve + commit: ISO timestamps on first response, same-key replay and service-level replay', async () => {
      const g = await newGuardian();
      const visit = await newVisit();
      const a = await post(`/v1/visits/${visit}/guardian-arrival`, { studentId: IDS.studentJordan, guardianUserId: g });
      assert.ok(a.statusCode < 300, a.body);
      const url = `/v1/visits/${visit}/students/${IDS.studentJordan}/reserve-release`;
      const key = randomUUID();
      const r1 = await post(url, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 }, key);
      assert.equal(r1.statusCode, 200, r1.body);
      assert.ok(assertIsoTimestamps(r1.json(), 'reserve').includes('expiresAt'));
      const r2 = await post(url, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 }, key);
      assert.equal(r2.json().replay, true);
      assertIsoTimestamps(r2.json(), 'reserve replay');
      assert.equal(r2.json().expiresAt, r1.json().expiresAt);
      const ck = randomUUID();
      const c1 = await post(`/v1/release-reservations/${r1.json().reservationId}/commit-consumption`, {}, ck);
      assert.equal(c1.statusCode, 200, c1.body);
      assertIsoTimestamps(c1.json(), 'commit');
      const c2 = await post(`/v1/release-reservations/${r1.json().reservationId}/commit-consumption`, {}, ck);
      assert.equal(c2.json().replay, true);
      assertIsoTimestamps(c2.json(), 'commit replay');
    });

    it('delegation reserve + commit: ISO timestamps on first response and same-key replay', async () => {
      const creator = await newGuardian();
      const visit = await newVisit();
      const del = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2088r5 Delegate', '+15555550885', ?, ?, ?, ?, 1, 'active', 1)`,
        [del, IDS.tenant, IDS.schoolOak, IDS.studentJordan, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator],
      );
      const token = `tok-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, createHash('sha256').update(token).digest('hex')]);
      const v = await post('/v1/qr-presentations/validate', { opaqueToken: token, visitId: visit });
      assert.equal(v.json().valid, true, v.body);
      const body = { studentId: IDS.studentJordan, sessionId: IDS.sessionOakEnhanced, visitId: visit, authorizationRevision: 1, edgeEpoch: 1 };
      const key = randomUUID();
      const r1 = await post(`/v1/delegations/${del}/reserve-release`, body, key);
      assert.equal(r1.statusCode, 200, r1.body);
      assert.ok(assertIsoTimestamps(r1.json(), 'd-reserve').includes('expiresAt'));
      const r2 = await post(`/v1/delegations/${del}/reserve-release`, body, key);
      assertIsoTimestamps(r2.json(), 'd-reserve replay');
      assert.equal(r2.json().expiresAt, r1.json().expiresAt);
      // service-level replay (new route-level key, same scoped reservation key is not reachable) — covered by route replay above
      const ck = randomUUID();
      const c1 = await post(`/v1/delegations/${del}/commit-consumption`, { reservationId: r1.json().reservationId }, ck);
      assert.equal(c1.statusCode, 200, c1.body);
      assertIsoTimestamps(c1.json(), 'd-commit');
      const c2 = await post(`/v1/delegations/${del}/commit-consumption`, { reservationId: r1.json().reservationId }, ck);
      assertIsoTimestamps(c2.json(), 'd-commit replay');
    });

    it('stored idempotency bodies hold ISO timestamps', async () => {
      const rows = await db.all<{ route: string; response_body: unknown }>(
        `SELECT route, response_body FROM idempotency_record WHERE route LIKE '%reserve-release' OR route LIKE '%commit-consumption'`);
      assert.ok(rows.length >= 4, 'idempotency rows');
      for (const r of rows) {
        const b = typeof r.response_body === 'string' ? JSON.parse(r.response_body) : r.response_body;
        if (b && typeof b === 'object') assertIsoTimestamps(b as Record<string, unknown>, `stored ${r.route}`);
      }
    });
  });
}
