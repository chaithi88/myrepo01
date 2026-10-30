/**
 * TASK-P2-088 round 3 — NF-4 race, NF-5 scoped reserve key, NF-7 audit state_version.
 * NF-4: N rounds of truly concurrent commit-consumption of ONE reservation. On TCP pg the two requests
 * go through two separate PgStore pools (separate connections); on sql.js / PGlite (single connection)
 * the requests are fired concurrently and serialized by the store. Every round: exactly one 200, one
 * 409 ALREADY_CONSUMED, one release_commit_id, one release.commit audit row.
 * Drivers: RG_P2088_DRIVERS (default sqljs,pglite; pg needs RG_QA_PG_ADMIN_URL). Local synthetic only.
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
const ROUNDS = Number(process.env.RG_P2088_RACE_ROUNDS ?? 25);
// P2-117b (QA P2-108g F2): the counter is shared by every driver leg, so it must not run out of digits. The old
// 2-hex-digit form reached 0x100 on the 3rd leg and produced a 13-char last group (not a uuid). Keep the file tag
// '0881' and give the counter 8 hex digits, so the last group stays 12 lower-case hex chars and ids stay unique
// across legs (one shared counter). Fail loud rather than ever emit a non-canonical id.
let gSeq = 0x10;
const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const newUserId = () => {
  const id = `33333333-3333-4333-8333-0881${(gSeq++).toString(16).padStart(8, '0')}`;
  if (!CANONICAL_UUID.test(id)) throw new Error(`P2-117b: test id generator produced a non-canonical uuid: ${id}`);
  return id;
};

for (const driver of drivers) {
  describe(`P2-088 round 3 NF-4/5/7 (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let db2: DbClient | null = null;
    let app: FastifyInstance;
    let app2: FastifyInstance;
    let dropDb: (() => Promise<void>) | null = null;
    const isSqlite = () => db.driver === 'sqljs';
    const postOn = (a: FastifyInstance, url: string, actor: string, body: unknown, idem = randomUUID()) =>
      a.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, idem), payload: body as object });
    const post = (url: string, actor: string, body: unknown, idem?: string) => postOn(app, url, actor, body, idem);

    async function newGuardian() {
      const id = newUserId();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-088r3 guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${isSqlite() ? 'permissions_json' : 'permissions'}, effective_from, effective_to, restriction_ref)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, id, IDS.studentJordan, isSqlite() ? JSON.stringify(['view_today', 'create_delegation']) : ['view_today', 'create_delegation']],
      );
      return id;
    }
    async function newVisit(students = [IDS.studentJordan]) {
      const id = randomUUID();
      await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [id, IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced]);
      for (const s of students) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, s]);
      await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id IN (${students.map(() => '?').join(',')})`, [IDS.sessionOakEnhanced, ...students]);
      return id;
    }
    async function guardianVisit() {
      const g = await newGuardian();
      const visit = await newVisit();
      const a = await post(`/v1/visits/${visit}/guardian-arrival`, IDS.userOakRcc, { studentId: IDS.studentJordan, guardianUserId: g });
      assert.ok(a.statusCode === 200 || a.statusCode === 201, a.body);
      return visit;
    }
    async function delegateVisit() {
      const creator = await newGuardian();
      const visit = await newVisit();
      const del = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2088r3 Delegate', '+15555550881', ?, ?, ?, ?, 1, 'active', 1)`,
        [del, IDS.tenant, IDS.schoolOak, IDS.studentJordan, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator],
      );
      const token = `tok-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, createHash('sha256').update(token).digest('hex')]);
      const v = await post('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: visit });
      assert.equal(v.json().valid, true, v.body);
      return { visit, del };
    }
    async function newStaff() {
      const staff2 = newUserId();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-088r3 staff', ?)`, [staff2, `${staff2.slice(-8)}@synthetic.invalid`]);
      const rcc = await db.get<Record<string, unknown>>(`SELECT * FROM membership WHERE user_id = ? AND school_id = ? LIMIT 1`, [IDS.userOakRcc, IDS.schoolOak]);
      assert.ok(rcc, 'rcc membership');
      const cols = Object.keys(rcc!).filter((c) => c !== 'id' && c !== 'user_id');
      await db.run(`INSERT INTO membership (id, user_id, ${cols.join(', ')}) VALUES (?, ?, ${cols.map(() => '?').join(', ')})`,
        [randomUUID(), staff2, ...cols.map((c) => { const v = rcc![c]; return v != null && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v) ? JSON.stringify(v) : v; }) as never[]]);
      return staff2;
    }
    const vReserve = (visit: string, idem?: string, actor = IDS.userOakRcc, student = IDS.studentJordan) =>
      post(`/v1/visits/${visit}/students/${student}/reserve-release`, actor, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 }, idem);
    const auditCount = async (rid: string, action: string) =>
      Number((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ? AND action = ?`, [rid, action]))?.c ?? 0);

    before(async () => {
      if (driver === 'pg') {
        const harness = '../../../tests/acceptance/tcp-pg-harness.js';
        const { openTcpPgStore } = (await import(harness)) as { openTcpPgStore: () => Promise<{ db: DbClient; info: { database: string; dropDatabase: () => Promise<void> } }> };
        const opened = await openTcpPgStore();
        db = opened.db;
        dropDb = opened.info.dropDatabase;
        const u = new URL(String(process.env.RG_QA_PG_ADMIN_URL));
        u.pathname = `/${opened.info.database}`;
        db2 = await openCloudDb({ driver: 'pg', databaseUrl: u.toString() }); // second pool = separate connections
      } else {
        db = driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      }
      app = await buildApp(db);
      await app.ready();
      if (db2) {
        app2 = await buildApp(db2);
        await app2.ready();
      } else {
        app2 = app;
      }
    });
    after(async () => {
      if (db2) { await app2.close(); await db2.close(); }
      await app.close();
      await db.close();
      if (dropDb) await dropDb();
    });

    async function raceRounds(kind: 'guardian' | 'delegate') {
      const tally = { rounds: 0, one200: 0, statuses: new Map<string, number>() };
      for (let i = 0; i < ROUNDS; i++) {
        let visit: string;
        let del: string | null = null;
        if (kind === 'guardian') visit = await guardianVisit();
        else ({ visit, del } = await delegateVisit());
        const r = await vReserve(visit);
        assert.equal(r.statusCode, 200, r.body);
        const rid = String(r.json().reservationId);
        const url = `/v1/release-reservations/${rid}/commit-consumption`;
        const [a, b] = await Promise.all([postOn(app, url, IDS.userOakRcc, {}), postOn(app2, url, IDS.userOakRcc, {})]);
        const codes = [a, b].map((x) => `${x.statusCode}${x.statusCode === 200 ? '' : ':' + x.json().code}`).sort();
        tally.statuses.set(codes.join('|'), (tally.statuses.get(codes.join('|')) ?? 0) + 1);
        const wins = [a, b].filter((x) => x.statusCode === 200);
        assert.equal(wins.length, 1, `round ${i}: ${a.statusCode} ${a.body} / ${b.statusCode} ${b.body}`);
        const loser = [a, b].find((x) => x.statusCode !== 200)!;
        assert.equal(loser.statusCode, 409, loser.body);
        assert.equal(loser.json().code, 'ALREADY_CONSUMED', loser.body);
        const row = await db.get<{ release_commit_id: string }>(`SELECT release_commit_id FROM release_reservation WHERE id = ?`, [rid]);
        assert.equal(String(row?.release_commit_id), wins[0].json().releaseCommitId, `round ${i}: stored commit id`);
        assert.equal(await auditCount(rid, 'release.commit'), 1, `round ${i}: audit rows`);
        if (del) {
          const d = await db.get<{ state: string; consumption_release_commit_id: string }>(`SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`, [del]);
          assert.equal(d?.state, 'consumed');
          assert.equal(String(d?.consumption_release_commit_id), wins[0].json().releaseCommitId);
        }
        tally.rounds++;
        tally.one200++;
      }
      console.log(`[P2-088 NF-4 race ${driver} ${kind}] rounds=${tally.rounds} exactlyOne200=${tally.one200} outcomes=${JSON.stringify(Object.fromEntries(tally.statuses))} separateConnections=${db2 != null}`);
    }

    it(`NF-4: ${ROUNDS} rounds concurrent double commit of one GUARDIAN reservation → exactly one 200 / one commit id / one audit row`, async () => {
      await raceRounds('guardian');
    });
    it(`NF-4: ${ROUNDS} rounds concurrent double commit of one DELEGATE reservation (party-neutral route) → exactly one 200, delegation consumed once`, async () => {
      await raceRounds('delegate');
    });

    it('NF-5: same Idempotency-Key from another actor, for another student, or another visit does not replay', async () => {
      const key = randomUUID();
      const visitA = await guardianVisit();
      const r1 = await vReserve(visitA, key);
      assert.equal(r1.statusCode, 200, r1.body);
      // same actor + same visit/student + same key → replay
      const same = await vReserve(visitA, key);
      assert.equal(same.json().replay, true);
      assert.equal(same.json().reservationId, r1.json().reservationId);
      // another visit
      const visitB = await guardianVisit();
      const rb = await vReserve(visitB, key);
      assert.equal(rb.statusCode, 200, rb.body);
      assert.equal(rb.json().replay, false);
      assert.notEqual(rb.json().reservationId, r1.json().reservationId);
      assert.equal(rb.json().visitId, visitB);
      // another student on the same visit (no party for that student → its own refusal, not a replay)
      await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [visitA, IDS.studentAlice]);
      const rs = await vReserve(visitA, key, IDS.userOakRcc, IDS.studentAlice);
      assert.equal(rs.statusCode, 409, rs.body);
      assert.equal(rs.json().code, 'VISIT_MISMATCH');
      // another actor (also pickup_staff) → not a replay of the first actor's reservation
      const staff2 = await newStaff();
      const ra = await vReserve(visitA, key, staff2);
      assert.equal(ra.statusCode, 200, ra.body);
      assert.equal(ra.json().replay, false);
      assert.notEqual(ra.json().reservationId, r1.json().reservationId);
    });

    const dReserveOn = (a: FastifyInstance, del: string, visit: string, idem: string, actor = IDS.userOakRcc, student = IDS.studentJordan) =>
      postOn(a, `/v1/delegations/${del}/reserve-release`, actor, {
        studentId: student, sessionId: IDS.sessionOakEnhanced, visitId: visit, authorizationRevision: 1, edgeEpoch: 1,
      }, idem);

    it('NF-5 (delegation route): same Idempotency-Key for another visit or by another actor does not replay', async () => {
      const key = randomUUID();
      const { visit: vA, del: dA } = await delegateVisit();
      const r1 = await dReserveOn(app, dA, vA, key);
      assert.equal(r1.statusCode, 200, r1.body);
      const same = await dReserveOn(app, dA, vA, key);
      assert.equal(same.json().replay, true);
      assert.equal(same.json().reservationId, r1.json().reservationId);
      const { visit: vB, del: dB } = await delegateVisit();
      const rb = await dReserveOn(app, dB, vB, key);
      assert.equal(rb.statusCode, 200, rb.body);
      assert.equal(rb.json().replay, false);
      assert.notEqual(rb.json().reservationId, r1.json().reservationId);
      assert.equal(rb.json().visitId, vB);
      const staff2 = await newStaff();
      const ra = await dReserveOn(app, dB, vB, key, staff2);
      assert.equal(ra.statusCode, 200, ra.body);
      assert.equal(ra.json().replay, false);
      assert.notEqual(ra.json().reservationId, rb.json().reservationId);
    });

    async function sameKeyRounds(kind: 'neutral' | 'delegation') {
      const outcomes = new Map<string, number>();
      for (let i = 0; i < ROUNDS; i++) {
        const { visit, del } = kind === 'neutral' ? { visit: await guardianVisit(), del: null } : await delegateVisit();
        const key = randomUUID();
        const fire = (a: FastifyInstance) => kind === 'neutral'
          ? postOn(a, `/v1/visits/${visit}/students/${IDS.studentJordan}/reserve-release`, IDS.userOakRcc, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 }, key)
          : dReserveOn(a, del!, visit, key);
        const res = await Promise.all([fire(app), fire(app2)]);
        const tag = res.map((x) => `${x.statusCode}${x.statusCode === 200 ? ':' + x.json().replay : ':' + x.json().code}`).sort().join('|');
        outcomes.set(tag, (outcomes.get(tag) ?? 0) + 1);
        for (const x of res) assert.ok(x.statusCode < 500, `round ${i}: ${x.statusCode} ${x.body}`);
        const n = Number((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id = ?`, [visit]))?.c ?? 0);
        assert.equal(n, 1, `round ${i}: reservations created`);
        const oks = res.filter((x) => x.statusCode === 200);
        for (const x of oks) assert.equal(x.json().reservationId, oks[0].json().reservationId, `round ${i}: same reservation`);
        for (const x of res.filter((y) => y.statusCode !== 200)) assert.equal(x.statusCode, 409, x.body);
        // same-key concurrent commit: no 5xx, one commit
        const rid = String(oks[0].json().reservationId);
        const ck = randomUUID();
        const curl = kind === 'neutral' ? `/v1/release-reservations/${rid}/commit-consumption` : `/v1/delegations/${del}/commit-consumption`;
        const cbody = kind === 'neutral' ? {} : { reservationId: rid };
        const cs = await Promise.all([postOn(app, curl, IDS.userOakRcc, cbody, ck), postOn(app2, curl, IDS.userOakRcc, cbody, ck)]);
        const ctag = 'commit:' + cs.map((x) => `${x.statusCode}${x.statusCode === 200 ? ':' + x.json().replay : ':' + x.json().code}`).sort().join('|');
        outcomes.set(ctag, (outcomes.get(ctag) ?? 0) + 1);
        for (const x of cs) assert.ok(x.statusCode < 500, `round ${i} commit: ${x.statusCode} ${x.body}`);
        const commits = new Set(cs.filter((x) => x.statusCode === 200).map((x) => x.json().releaseCommitId));
        assert.equal(commits.size, 1, `round ${i}: one commit id`);
      }
      console.log(`[P2-088 NF-8 same-key race ${driver} ${kind}] rounds=${ROUNDS} outcomes=${JSON.stringify(Object.fromEntries(outcomes))} separateConnections=${db2 != null}`);
    }
    it(`NF-8: ${ROUNDS} rounds same-actor same-key concurrent reserve (+commit) on the party-neutral route → no 5xx, exactly one reservation`, async () => {
      await sameKeyRounds('neutral');
    });
    it(`NF-8: ${ROUNDS} rounds same-actor same-key concurrent reserve (+commit) on the delegation route → no 5xx, exactly one reservation`, async () => {
      await sameKeyRounds('delegation');
    });

    it('NF-7: audit state_version reflects the row version after the write (reserve 1, commit 2; delegate commit records delegation version)', async () => {
      const visit = await guardianVisit();
      const r = await vReserve(visit);
      const rid = String(r.json().reservationId);
      const c = await post(`/v1/release-reservations/${rid}/commit-consumption`, IDS.userOakRcc, {});
      assert.equal(c.statusCode, 200, c.body);
      const rows = await db.all<{ action: string; state_version: number }>(`SELECT action, state_version FROM audit_event WHERE entity_id = ? ORDER BY state_version`, [rid]);
      assert.deepEqual(rows.map((x) => [x.action, Number(x.state_version)]), [['release.reserve', 1], ['release.commit', 2]]);
      const { visit: dv, del } = await delegateVisit();
      const dr = await vReserve(dv);
      const dc = await post(`/v1/release-reservations/${dr.json().reservationId}/commit-consumption`, IDS.userOakRcc, {});
      assert.equal(dc.statusCode, 200, dc.body);
      const d = await db.get<{ version: number }>(`SELECT version FROM delegation WHERE id = ?`, [del]);
      const a = await db.get<{ state_version: number; after_state: unknown }>(`SELECT state_version, after_state FROM audit_event WHERE entity_id = ? AND action = 'release.commit'`, [String(dr.json().reservationId)]);
      assert.equal(Number(a?.state_version), 2);
      const after = typeof a?.after_state === 'string' ? JSON.parse(a.after_state) : a?.after_state;
      assert.equal(Number((after as { delegationVersion: number }).delegationVersion), Number(d?.version));
    });
  });
}
