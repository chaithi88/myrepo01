/**
 * TASK-P2-112c: POST /v1/qr-presentations/validate with a NON-canonical (upper/mixed-case) visitId.
 * Decision (Coordinator + Architect, option b): any visitId that is not a canonical lower-case UUID is refused with
 * 422 VALIDATION 'visitId must be a uuid' before any service DB read, writing nothing and storing no idempotency record,
 * exactly like the other bad formats (P2-112b). Lower-case UUIDs behave as before.
 * Why: vehicle_visit.id is `uuid` on pg/PGlite (input is case-folded by the type) but TEXT on sql.js, so the
 * same request gave different answers per driver (PGlite/pg could validate and write visit_party; sql.js said WRONG_SCOPE).
 * Cases (each with a fresh fixture per variant, so lower/upper/mixed are compared on identical state):
 *   correct-bound   visit carries Jordan, dismissal bound to it        (lower: 200 valid, +visit_party +audit)
 *   correct-unbound visit carries Jordan, dismissal visit_id NULL       (lower: 200 valid)
 *   seeded          the seeded visitOakEnhanced (seed binds Jordan to it) (lower: 200 valid; run last)
 *   not-on-visit    visit does not carry Jordan (OBS-7)                  (lower: 200 WRONG_SCOPE)
 *   a-bound-else    Jordan on the visit, dismissal bound to another visit (NF-17 a)
 *   b-disassoc      visit disassociated (NF-17 b)
 *   c-wrong-date    session date != delegation date (NF-17 c)
 * Variants: lower (control), UPPER, Mixed. After the fix UPPER/Mixed: 422 body exactly {code, message, requestId},
 * zero deltas on every tracked table and on idempotency_record, pass unconsumed.
 * Same-key cross-case replay: documented outcome recorded (see the last two tests).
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
  throw new Error('P2-112c: RG_TEST_TCP_PG=1 but pg is not in TEST_DRIVERS (no silent fallback)');
}

const NEUTRAL = 'Visit not found in school scope';
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const A = IDS.studentJordan;
const B = IDS.studentBob;
const TABLES = ['visit_party', 'audit_event', 'outbox_event', 'delegation', 'qr_presentation', 'release_reservation', 'student_dismissal', 'visit_disassociation', 'vehicle_visit'];
const mixed = (u: string) => u.split('').map((ch, i) => (i % 2 ? ch.toUpperCase() : ch.toLowerCase())).join('');
const VARIANTS: Array<[string, (u: string) => string]> = [['lower', (u) => u.toLowerCase()], ['UPPER', (u) => u.toUpperCase()], ['Mixed', mixed]];

for (const driver of TEST_DRIVERS) {
  describe(`P2-112c QR validate visitId case (${driver})`, { concurrency: 1 }, () => {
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
      console.log(`P2-112c[${driver}] STATS ${JSON.stringify(stats)}`);
      await app?.close();
      await db?.close();
    });

    async function session(date: string) {
      // P2-123d: case variants share one dated fixture, not duplicate operational sessions.
      const existing=await db.get<{id:string}>(`SELECT id FROM dismissal_session WHERE school_id = ? AND school_date = ? AND status = 'active'`,[IDS.schoolOak,date]);
      if(existing) return String(existing.id);
      const id = randomUUID();
      await db.run(
        `INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, 'ENHANCED_SECURITY', 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, date]);
      await db.run(`INSERT INTO lane (id, school_id, session_id, capacity) VALUES (?, ?, ?, 6)`, [`LC${lanes++}-${id.slice(0, 4)}`, IDS.schoolOak, id]);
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
    async function bind(student: string, visitId: string | null, sessionId = IDS.sessionOakEnhanced) {
      const row = await db.get<{ id: string }>(`SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ? AND release_commit_id IS NULL`, [sessionId, student]);
      if (row) { await db.run(`UPDATE student_dismissal SET visit_id = ? WHERE id = ?`, [visitId, String(row.id)]); return; }
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, sessionId, student, visitId]);
    }
    async function pass(student = A) {
      const del = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2112c Delegate', '+15555551114', ?, ?, ?, ?, 1, 'active', 1)`,
        [del, IDS.tenant, IDS.schoolOak, student, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), IDS.userOakGuardianAvery]);
      const token = `tok-p2112c-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z' /* KEEP: far-future QR expiry, not a session schoolDate */, 1)`, [randomUUID(), del, hash(token)]);
      return { del, token };
    }
    async function snap() {
      const o: Record<string, number> = {};
      for (const t of TABLES) o[t] = Number((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM ${t}`))?.c);
      o.idempotency_record = Number((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM idempotency_record`))?.c);
      return o;
    }
    async function delState(del: string) {
      const d = await db.get<{ state: string; c: string | null; v: number }>(`SELECT state, consumption_release_commit_id AS c, version AS v FROM delegation WHERE id = ?`, [del]);
      return `${d?.state}/v${d?.v}/${d?.c == null ? 'unconsumed' : 'CONSUMED'}`;
    }
    async function post(token: string, visitId: string, key = randomUUID()) {
      const res = await app.inject({
        method: 'POST', url: '/v1/qr-presentations/validate',
        headers: authHeaders(IDS.userOakVerifier, IDS.schoolOak, key), payload: { opaqueToken: token, visitId },
      });
      let j: any = {};
      try { j = res.json(); } catch { /* non-json */ }
      return { status: res.statusCode, body: j };
    }
    async function run(name: string, visitId: string, token: string, del: string, key?: string) {
      const s0 = await snap();
      const r = await post(token, visitId, key);
      const s1 = await snap();
      const deltas = Object.fromEntries(Object.keys(s0).map((k) => [k, s1[k] - s0[k]]).filter(([, v]) => v !== 0));
      const rec = { status: r.status, body: r.body, deltas, delegation: await delState(del) };
      stats[name] = rec;
      return rec;
    }
    /** Exact 422 for a non-canonical visitId: ErrorBody only, zero deltas (incl. idempotency), pass unconsumed. */
    function assert422(rec: Awaited<ReturnType<typeof run>>) {
      const s = JSON.stringify(rec);
      assert.equal(rec.status, 422, s);
      assert.deepEqual(Object.keys(rec.body).sort(), ['code', 'message', 'requestId'], s);
      assert.equal(rec.body.code, 'VALIDATION', s);
      assert.equal(rec.body.message, 'visitId must be a uuid', s);
      assert.equal(typeof rec.body.requestId, 'string', s);
      assert.deepEqual(rec.deltas, {}, s);
      assert.equal(rec.delegation, 'active/v1/unconsumed', s);
    }
    function assertLowerValid(rec: Awaited<ReturnType<typeof run>>) {
      const s = JSON.stringify(rec);
      assert.equal(rec.status, 200, s);
      assert.equal(rec.body.valid, true, s);
      assert.equal(rec.body.consumed, false, s);
      assert.deepEqual(rec.deltas, { visit_party: 1, audit_event: 1, idempotency_record: 1 }, s);
      assert.equal(rec.delegation, 'active/v1/unconsumed', s);
    }
    function assertLowerRefused(rec: Awaited<ReturnType<typeof run>>) {
      const s = JSON.stringify(rec);
      assert.equal(rec.status, 200, s);
      assert.deepEqual(rec.body, { valid: false, reasonCode: 'WRONG_SCOPE', message: NEUTRAL, delegationId: null, studentId: null, state: null, authorizationRevision: null, consumed: false }, s);
      assert.deepEqual(rec.deltas, { idempotency_record: 1 }, s);
      assert.equal(rec.delegation, 'active/v1/unconsumed', s);
    }

    type Fixture = () => Promise<{ visitId: string; student?: string }>;
    const CASES: Array<[string, 'valid' | 'refused', Fixture]> = [
      ['correct-bound', 'valid', async () => { const v = await visit([A]); await bind(A, v); return { visitId: v }; }],
      ['correct-unbound', 'valid', async () => { const v = await visit([A]); await bind(A, null); return { visitId: v }; }],
      ['not-on-visit', 'refused', async () => ({ visitId: await visit([B]) })],
      ['a-bound-else', 'refused', async () => { const v = await visit([A]); const o = await visit([A]); await bind(A, o); return { visitId: v }; }],
      ['b-disassoc', 'refused', async () => {
        const v = await visit([A]); await bind(A, v);
        await db.run(`INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, visit_version) VALUES (?, ?, ?, ?, ?, ?, 1)`,
          [randomUUID(), IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced, v, IDS.userOakRcc]);
        return { visitId: v };
      }],
      ['c-wrong-date', 'refused', async () => { const S2 = await session(schoolDateOffset(1)); const v = await visit([A], S2); await bind(A, v, S2); return { visitId: v }; }],
    ];

    for (const [cname, expect, fixture] of CASES) {
      for (const [vname, fmt] of VARIANTS) {
        it(`${cname} ${vname}: ${vname === 'lower' ? `control -> ${expect === 'valid' ? '200 valid' : '200 WRONG_SCOPE'}` : '422 VALIDATION exact, zero deltas'}`, async () => {
          const { visitId } = await fixture();
          const { del, token } = await pass();
          const rec = await run(`${cname}/${vname}`, fmt(visitId), token, del);
          if (vname !== 'lower') assert422(rec);
          else if (expect === 'valid') assertLowerValid(rec);
          else assertLowerRefused(rec);
        });
      }
    }

    // Seeded visit (seed binds Jordan's sessionOakEnhanced dismissal to visitOakEnhanced). Non-canonical first so the
    // lower-case control is the first request that can write visit_party for (visitOakEnhanced, Jordan).
    for (const [vname, fmt] of [VARIANTS[1], VARIANTS[2], VARIANTS[0]] as const) {
      it(`seeded visitOakEnhanced ${vname}: ${vname === 'lower' ? '200 valid' : '422 VALIDATION exact, zero deltas'}`, async () => {
        await bind(A, IDS.visitOakEnhanced);
        const { del, token } = await pass();
        const rec = await run(`seeded/${vname}`, fmt(IDS.visitOakEnhanced), token, del);
        if (vname === 'lower') assertLowerValid(rec); else assert422(rec);
      });
    }

    // Same Idempotency-Key, different case. The idempotency request hash is over the raw body (no normalisation).
    it('same key: lower first (200 stored), then UPPER with the same key -> 409 key reuse, nothing written', async () => {
      const v = await visit([A]); await bind(A, v);
      const { del, token } = await pass();
      const key = randomUUID();
      const r1 = await run('sameKey-lowerThenUpper/lower', v, token, del, key);
      assertLowerValid(r1);
      const r2 = await run('sameKey-lowerThenUpper/UPPER', v.toUpperCase(), token, del, key);
      const s = JSON.stringify(r2);
      assert.equal(r2.status, 409, s);
      assert.equal(r2.body.code, 'IDEMPOTENCY_KEY_REUSE', s);
      assert.deepEqual(r2.deltas, {}, s);
    });
    it('same key: UPPER first (422, nothing stored), then lower with the same key -> processed fresh, 200 valid', async () => {
      const v = await visit([A]); await bind(A, v);
      const { del, token } = await pass();
      const key = randomUUID();
      assert422(await run('sameKey-upperThenLower/UPPER', v.toUpperCase(), token, del, key));
      assertLowerValid(await run('sameKey-upperThenLower/lower', v, token, del, key));
    });
  });
}
