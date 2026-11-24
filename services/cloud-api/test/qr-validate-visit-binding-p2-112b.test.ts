/**
 * TASK-P2-112b scope addition (Security P2-111s NF-17 PARTIAL, OBS-7, OBS-8):
 * POST /v1/qr-presentations/validate must apply the same visit binding reserve applies
 * (assertVisitStudentLink incl. the dismissal binding, assertDelegationDate, assertVisitNotDisassociated)
 * even when the pass's student IS in visit_student:
 *   (a)  ii-a  the student's dismissal for the session is bound to a different visit
 *   (b)  v     the visit has a recorded disassociation
 *   (c)  vi    delegation.school_date != session.school_date (student on the visit, dismissal bound to it)
 *        vi-b  date mismatch + dismissal bound elsewhere
 * Each -> 200 valid:false WRONG_SCOPE, nothing written (visit_party, audit, outbox, delegation, qr_presentation,
 * reservation, dismissal unchanged), pass not consumed, no id echoed, and a same-key replay returns the same result.
 * OBS-8: visit binding runs before the grant-state / expiry refusals, so a revoked (O1) or expired (O2) pass on a
 * visit that does not carry its student is WRONG_SCOPE with no studentId/delegationId echo.
 * OBS-7: every WRONG_SCOPE refusal carries one neutral message (the existing "Visit not found in school scope").
 * Controls: the bound visit -> 200 valid; revoked pass on the bound visit -> GRANT_REVOKED (echo unchanged).
 * Drivers: sqljs + PGlite; RG_TEST_TCP_PG=1 adds real TCP pg (fail loud, no fallback). Synthetic only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

if (process.env.RG_TEST_TCP_PG === '1' && !TEST_DRIVERS.includes('pg')) {
  throw new Error('P2-112b: RG_TEST_TCP_PG=1 but pg is not in TEST_DRIVERS (no silent fallback)');
}

const NEUTRAL = 'Visit not found in school scope';
const UUID_ANY = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const A = IDS.studentJordan;
const B = IDS.studentBob;
const TABLES = ['visit_party', 'audit_event', 'outbox_event', 'delegation', 'qr_presentation', 'release_reservation', 'student_dismissal', 'visit_disassociation'];
const canon = (x: unknown): unknown =>
  Array.isArray(x) ? x.map(canon) : x && typeof x === 'object'
    ? Object.fromEntries(Object.keys(x as object).sort().map((k) => [k, canon((x as Record<string, unknown>)[k])])) : x;

for (const driver of TEST_DRIVERS) {
  describe(`P2-112b QR validate visit binding parity with reserve (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let lanes = 0;
    const stats: Record<string, unknown> = {};

    before(async () => {
      db = await openTestDb(driver);
      assert.equal(db.driver, driver, `opened ${db.driver}, expected ${driver} (no fallback)`);
      if (driver === 'pg') {
        const p = await db.get<{ p: number; d: string }>(`SELECT inet_server_port() AS p, current_database() AS d`);
        assert.ok(p && Number(p.p) !== 5432 && !/rideguard_cloud/.test(String(p.d)), 'throwaway pg only');
      }
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      console.log(`P2-112b-binding[${driver}] STATS ${JSON.stringify(stats)}`);
      await app?.close();
      await db?.close();
    });

    async function session(date: string) {
      const id = randomUUID();
      await db.run(
        `INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, 'ENHANCED_SECURITY', 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, date]);
      await db.run(`INSERT INTO lane (id, school_id, session_id, capacity) VALUES (?, ?, ?, 6)`, [`LB${lanes++}-${id.slice(0, 4)}`, IDS.schoolOak, id]);
      return id;
    }
    async function visit(students: string[], sessionId = IDS.sessionOakEnhanced) {
      const id = randomUUID();
      await db.run(
        `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`,
        [id, IDS.tenant, IDS.schoolOak, sessionId]);
      for (const s of students) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, s]);
      return id;
    }
    /** Bind (session, student)'s unreleased dismissal to visitId (insert one if the session has none). */
    async function bind(student: string, visitId: string | null, sessionId = IDS.sessionOakEnhanced) {
      const row = await db.get<{ id: string }>(`SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ? AND release_commit_id IS NULL`, [sessionId, student]);
      if (row) { await db.run(`UPDATE student_dismissal SET visit_id = ? WHERE id = ?`, [visitId, String(row.id)]); return String(row.id); }
      const id = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`,
        [id, IDS.tenant, IDS.schoolOak, sessionId, student, visitId]);
      return id;
    }
    async function pass(student = A, state = 'active', expires = '2099-01-01T00:00:00.000Z' /* KEEP: far-future QR expiry, not a session schoolDate */) {
      const del = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2112b Delegate', '+15555551113', ?, ?, ?, ?, 1, ?, 1)`,
        [del, IDS.tenant, IDS.schoolOak, student, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), IDS.userOakGuardianAvery, state]);
      const token = `tok-p2112b-b-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, ?, 1)`, [randomUUID(), del, hash(token), expires]);
      return { del, token };
    }
    async function snap() {
      const o: Record<string, string> = {};
      for (const t of TABLES) o[t] = JSON.stringify(await db.all(`SELECT * FROM ${t} ORDER BY 1`));
      o.idem = String((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM idempotency_record`))?.c);
      return o;
    }
    async function validate(token: string, visitId: string, key = randomUUID()) {
      const res = await app.inject({
        method: 'POST', url: '/v1/qr-presentations/validate',
        headers: authHeaders(IDS.userOakVerifier, IDS.schoolOak, key), payload: { opaqueToken: token, visitId },
      });
      let j: any = {};
      try { j = res.json(); } catch { /* non-json */ }
      return { status: res.statusCode, body: j };
    }
    /** Refusal: 200 WRONG_SCOPE, neutral message, no echo, no writes (idempotency +1 only), replay identical. */
    async function refused(name: string, token: string, visitId: string) {
      const key = randomUUID();
      const s0 = await snap();
      const r1 = await validate(token, visitId, key);
      const s1 = await snap();
      const r2 = await validate(token, visitId, key);
      const s2 = await snap();
      const changed = TABLES.filter((t) => s0[t] !== s1[t]);
      stats[name] = { status: r1.status, body: r1.body, tablesChanged: changed, idem: Number(s1.idem) - Number(s0.idem),
        replay: r2.status === r1.status && JSON.stringify(canon(r2.body)) === JSON.stringify(canon(r1.body)) ? 'same' : 'DIFF' };
      const s = JSON.stringify(stats[name]);
      assert.ok(r1.status < 500, `${name} 5xx: ${s}`);
      assert.equal(r1.status, 200, s);
      assert.equal(r1.body.valid, false, `${name}: validated: ${s}`);
      assert.equal(r1.body.reasonCode, 'WRONG_SCOPE', s);
      assert.equal(r1.body.message, NEUTRAL, `${name}: non-neutral message: ${s}`);
      assert.ok(!UUID_ANY.test(JSON.stringify(r1.body)), `${name}: id echoed: ${s}`);
      assert.equal(r1.body.consumed, false, s);
      assert.deepEqual(changed, [], `${name}: rows written: ${s}`);
      assert.equal(Number(s1.idem) - Number(s0.idem), 1, s);
      assert.equal(r2.status, r1.status, `${name}: replay status: ${s}`);
      assert.deepEqual(canon(r2.body), canon(r1.body), `${name}: replay body differs: ${s}`);
      assert.equal(s2.idem, s1.idem, s);
      assert.deepEqual(TABLES.filter((t) => s1[t] !== s2[t]), [], `${name}: replay wrote: ${s}`);
    }

    it('control: the visit the dismissal is bound to -> 200 valid, not consumed', async () => {
      const v = await visit([A]); await bind(A, v);
      const { token } = await pass();
      const r = await validate(token, v);
      stats.control = r;
      assert.equal(r.status, 200, JSON.stringify(r));
      assert.equal(r.body.valid, true, JSON.stringify(r));
      assert.equal(r.body.consumed, false);
    });

    it('(a) ii-a: dismissal bound to another visit, student still in visit_student -> WRONG_SCOPE, nothing written', async () => {
      const vA = await visit([A]); const vC = await visit([A]); await bind(A, vC);
      const { token } = await pass();
      await refused('a-ii-a', token, vA);
    });

    it('(b) v: disassociated visit that carries the student (dismissal bound to it) -> WRONG_SCOPE, nothing written', async () => {
      const vA = await visit([A]); await bind(A, vA);
      await db.run(`INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, visit_version) VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced, vA, IDS.userOakRcc]);
      const { token } = await pass();
      await refused('b-v', token, vA);
    });

    it('(c) vi: session date != delegation date, student on the visit, dismissal bound to it -> WRONG_SCOPE', async () => {
      const S2 = await session(schoolDateOffset(1)); const v = await visit([A], S2); await bind(A, v, S2);
      const { token } = await pass();
      await refused('c-vi', token, v);
    });

    it('(c) vi-b: date mismatch and dismissal bound elsewhere -> WRONG_SCOPE', async () => {
      const S2 = await session(schoolDateOffset(2)); const v = await visit([A], S2); const vO = await visit([A], S2); await bind(A, vO, S2);
      const { token } = await pass();
      await refused('c-vi-b', token, v);
    });

    it('OBS-8 O1: revoked pass on a visit NOT carrying the student -> WRONG_SCOPE, no studentId/delegationId echo', async () => {
      const vB = await visit([B]);
      const { token } = await pass(A, 'revoked');
      await refused('O1-revoked-wrong-visit', token, vB);
    });

    it('OBS-8 O2: expired presentation on a visit NOT carrying the student -> WRONG_SCOPE, no delegationId echo', async () => {
      const vB = await visit([B]);
      const { token } = await pass(A, 'active', '2001-01-01T00:00:00.000Z' /* KEEP: expired QR sentinel, not a session schoolDate */);
      await refused('O2-expired-wrong-visit', token, vB);
    });

    it('OBS-7: P2-111 student-not-on-visit refusal uses the same neutral message', async () => {
      const vB = await visit([B]);
      const { token } = await pass();
      await refused('obs7-not-on-visit', token, vB);
    });

    it('control: revoked pass on the bound visit -> GRANT_REVOKED as before (grant-state echo unchanged)', async () => {
      const v = await visit([A]); await bind(A, v);
      const { del, token } = await pass(A, 'revoked');
      const r = await validate(token, v);
      stats.revokedCorrectVisit = { status: r.status, reasonCode: r.body.reasonCode };
      assert.equal(r.status, 200, JSON.stringify(r));
      assert.equal(r.body.valid, false);
      assert.equal(r.body.reasonCode, 'GRANT_REVOKED', JSON.stringify(r));
      assert.equal(r.body.delegationId, del);
    });

    it('control: expired presentation on the bound visit -> QR_EXPIRED as before', async () => {
      const v = await visit([A]); await bind(A, v);
      const { token } = await pass(A, 'active', '2001-01-01T00:00:00.000Z' /* KEEP: expired QR sentinel, not a session schoolDate */);
      const r = await validate(token, v);
      stats.expiredCorrectVisit = { status: r.status, reasonCode: r.body.reasonCode };
      assert.equal(r.status, 200, JSON.stringify(r));
      assert.equal(r.body.reasonCode, 'QR_EXPIRED', JSON.stringify(r));
    });
  });
}
