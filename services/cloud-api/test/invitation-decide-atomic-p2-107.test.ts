/**
 * TASK-P2-107 (Security NF-16): invitation approve / deny / lazy-expire must each be ONE atomic conditional
 * transition. Before the fix, decideInvitation checked state/expiry/version, then ran an UPDATE whose row count was
 * never checked and inserted the relationship anyway:
 *   X1  an invite lazy-expired between approve's check and its write ended 'expired' WITH an active relationship (200)
 *   X2  a deny between approve's check and its write ended 'denied' WITH an active relationship (200)
 *   C1/C3 on pg, concurrent approves hit 23505 (500) and/or created duplicate relationships
 * Expected (frozen codes only, contract approveInvitation/denyInvitation 409 list):
 *   the loser gets 409 INVITATION_EXPIRED | INVITATION_NOT_OPEN | VERSION_CONFLICT, never 5xx; final state is
 *   'active' with exactly one relationship, or 'expired'/'denied' with none; a loser stores no idempotency record
 *   and writes no audit row; the lazy expire never flips an approved/denied invitation.
 * Interleavings X* are forced through a DbClient proxy (one-shot hook right after the invitation SELECT, before any
 * write), same technique as Security's P2-106s probe. C* are real concurrent injects with no hooks.
 * Drivers: sqljs + PGlite; RG_TEST_TCP_PG=1 adds real TCP pg (fail-loud: no fallback to another driver).
 * Synthetic only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

if (process.env.RG_TEST_TCP_PG === '1' && !TEST_DRIVERS.includes('pg')) {
  throw new Error('P2-107: RG_TEST_TCP_PG=1 but pg is not in TEST_DRIVERS (no silent fallback)');
}

const OPEN = new Set(['proposed', 'pending_guardian_approval', 'pending_school_approval']);
const LOSER_CODES = new Set(['409/INVITATION_EXPIRED', '409/INVITATION_NOT_OPEN', '409/VERSION_CONFLICT']);
const code = (r: { statusCode: number; json: () => any }) => {
  try {
    return `${r.statusCode}/${r.json()?.code ?? 'ok'}`;
  } catch {
    return `${r.statusCode}/non-json`;
  }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

for (const driver of TEST_DRIVERS) {
  const N2 = Number(process.env.P2107_N2 ?? (driver === 'pg' ? 24 : 6));
  const N3 = Number(process.env.P2107_N3 ?? (driver === 'pg' ? 12 : 4));

  describe(`P2-107 invitation approve/deny/expire are atomic conditional transitions (${driver})`, { concurrency: 1 }, () => {
    let raw: DbClient;
    let app: FastifyInstance;
    let afterInviteGet: null | (() => Promise<void>) = null;
    let afterInviteGetByToken: null | (() => Promise<void>) = null;
    const ADMIN = IDS.userOakAdmin;
    const ADMIN2 = randomUUID();
    const RCC = IDS.userOakRcc;
    const stats: Record<string, unknown> = {};

    before(async () => {
      raw = await openTestDb(driver);
      assert.equal(raw.driver, driver, `opened ${raw.driver}, expected ${driver} (no fallback)`);
      if (driver === 'pg') {
        const p = await raw.get<{ p: number; d: string }>(`SELECT inet_server_port() AS p, current_database() AS d`);
        assert.ok(p && Number(p.p) !== 5432 && !/rideguard_cloud/.test(String(p.d)), 'throwaway pg only');
      }
      await raw.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-107 admin2', ?)`, [ADMIN2, `${ADMIN2.slice(-12)}@synthetic.invalid`]);
      await raw.run(
        `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, ADMIN2, JSON.stringify(['school_admin'])],
      );
      const db = new Proxy(raw, {
        get(t, p, rc) {
          if (p === 'get') {
            return async (sql: string, params?: unknown[]) => {
              const r = await t.get(sql, params as never);
              if (afterInviteGet && /FROM guardian_invitation WHERE id = \?/.test(sql)) {
                const h = afterInviteGet;
                afterInviteGet = null;
                await h();
              }
              if (afterInviteGetByToken && /FROM guardian_invitation WHERE accept_token_hash = \?/.test(sql)) {
                const h = afterInviteGetByToken;
                afterInviteGetByToken = null;
                await h();
              }
              return r;
            };
          }
          const v = Reflect.get(t, p, rc);
          return typeof v === 'function' ? v.bind(t) : v;
        },
      }) as DbClient;
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      console.log(`P2-107[${driver}] STATS ${JSON.stringify(stats)}`);
      await app?.close();
      await raw?.close();
    });

    const post = (url: string, actor: string, body: unknown, key = randomUUID()) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, key), payload: body as object });
    const pendingList = () => app.inject({ method: 'GET', url: '/v1/relationships/pending', headers: authHeaders(RCC, IDS.schoolOak) });
    async function create(accepted = true) {
      const g = randomUUID();
      await raw.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-107 guardian', ?)`, [g, `${g.slice(-12)}@synthetic.invalid`]);
      await raw.run(
        `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, g, JSON.stringify(['guardian'])],
      );
      const r = await post('/v1/invitations', ADMIN, { guardianUserId: g, studentId: IDS.studentAlice, note: 'P2-107 synthetic' });
      assert.equal(r.statusCode, 201, r.body);
      // P2-123a: decision-only race fixtures start already accepted, retaining version1 for their CAS oracle.
      if (accepted) await raw.run(`UPDATE guardian_invitation SET accepted_at = ?, state = 'pending_school_approval' WHERE id = ?`, ['2026-01-01T00:00:00.000Z', String(r.json().invitationId)]);
      return { id: String(r.json().invitationId), token: String(r.json().acceptToken), g };
    }
    const setExp = (id: string, iso: string) => raw.run(`UPDATE guardian_invitation SET expires_at = ? WHERE id = ?`, [iso, id]);
    const decide = (inv: { id: string }, d: 'approve' | 'deny', actor = ADMIN, key = randomUUID(), v = 1) =>
      post(`/v1/invitations/${inv.id}/${d}`, actor, { expectedVersion: v }, key);
    const accept = (inv: { g: string; token: string }) => post('/v1/invitations/accept', inv.g, { token: inv.token });
    async function state(inv: { id: string; g: string }) {
      const r = await raw.get<{ state: string; version: number; decided_at: unknown }>(
        `SELECT state, version, decided_at FROM guardian_invitation WHERE id = ?`,
        [inv.id],
      );
      const rels = Number(
        (await raw.get<{ c: number }>(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id = ?`, [inv.g]))!.c,
      );
      return { state: String(r!.state), version: Number(r!.version), decided: r!.decided_at != null, rels };
    }
    const idemRows = async (key: string) =>
      Number((await raw.get<{ c: number }>(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key = ?`, [key]))!.c);
    const audits = async () => Number((await raw.get<{ c: number }>(`SELECT COUNT(*) AS c FROM audit_event`))!.c);
    /** The invariant: active with exactly one relationship, or not active with none (never a duplicate/orphan). */
    function consistent(s: { state: string; rels: number }) {
      return s.state === 'active' ? s.rels === 1 : s.rels === 0;
    }

    it('X1 approve: invite lazy-expired between approve\'s check and its write -> 409 INVITATION_EXPIRED, expired, no relationship', async () => {
      const inv = await create();
      const key = randomUUID();
      const a0 = await audits();
      afterInviteGet = async () => {
        await setExp(inv.id, new Date(Date.now() - 1).toISOString());
        const l = await pendingList();
        assert.equal(l.statusCode, 200);
      };
      const r = await decide(inv, 'approve', ADMIN, key);
      const s = await state(inv);
      stats.X1 = `${code(r)} state=${s.state} rels=${s.rels}`;
      assert.equal(s.state, 'expired', 'lazy expire won');
      assert.equal(s.rels, 0, `active relationship from an expired invitation: ${JSON.stringify(s)}`);
      assert.equal(code(r), '409/INVITATION_EXPIRED', r.body);
      assert.equal(s.decided, false);
      assert.equal(await idemRows(key), 0, 'loser stores no idempotency record');
      const a1 = await audits();
      // P2-123j / P2-120f AU-1: pendingList's lazy expire writes one guardian_invitation.expired
      // row. The refused approve still writes no idempotency record and no non-expiry audit.
      const expiredAudits = Number((await raw.get<{ c: number }>(
        `SELECT COUNT(*) AS c FROM audit_event WHERE action = 'guardian_invitation.expired' AND entity_id = ?`,
        [inv.id],
      ))!.c);
      const other = a1 - expiredAudits;
      const other0 = a0; // no expiry row existed before the hook
      assert.equal(expiredAudits, 1, 'lazy expire should write one expiry audit');
      assert.equal(other, other0, 'refused approve wrote a non-expiry audit row');
    });

    it('X1 deny: invite lazy-expired between deny\'s check and its write -> 409 INVITATION_EXPIRED, stays expired', async () => {
      const inv = await create();
      afterInviteGet = async () => {
        await setExp(inv.id, new Date(Date.now() - 1).toISOString());
        await pendingList();
      };
      const r = await decide(inv, 'deny');
      const s = await state(inv);
      stats.X1deny = `${code(r)} state=${s.state} rels=${s.rels}`;
      assert.equal(s.state, 'expired');
      assert.equal(s.rels, 0);
      assert.equal(code(r), '409/INVITATION_EXPIRED', r.body);
    });

    it('X2 approve vs deny: a deny lands between approve\'s check and its write -> approve 409 INVITATION_NOT_OPEN, denied, no relationship', async () => {
      const inv = await create();
      const key = randomUUID();
      let denyCode = '';
      afterInviteGet = async () => {
        denyCode = code(await decide(inv, 'deny', ADMIN2));
      };
      const r = await decide(inv, 'approve', ADMIN, key);
      const s = await state(inv);
      stats.X2 = `deny=${denyCode} approve=${code(r)} state=${s.state} rels=${s.rels}`;
      assert.equal(denyCode, '200/ok');
      assert.equal(s.state, 'denied');
      assert.equal(s.rels, 0, `active relationship with a denied invitation: ${JSON.stringify(s)}`);
      assert.equal(code(r), '409/INVITATION_NOT_OPEN', r.body);
      assert.equal(await idemRows(key), 0, 'loser stores no idempotency record');
    });

    it('X2 deny vs approve: an approve lands between deny\'s check and its write -> deny 409 INVITATION_NOT_OPEN, active with one relationship', async () => {
      const inv = await create();
      let approveCode = '';
      afterInviteGet = async () => {
        approveCode = code(await decide(inv, 'approve', ADMIN2));
      };
      const r = await decide(inv, 'deny');
      const s = await state(inv);
      stats.X2deny = `approve=${approveCode} deny=${code(r)} state=${s.state} rels=${s.rels}`;
      assert.equal(approveCode, '200/ok');
      assert.equal(s.state, 'active');
      assert.equal(s.rels, 1);
      assert.equal(code(r), '409/INVITATION_NOT_OPEN', `deny must not report success on an approved invitation: ${r.body}`);
    });

    it('X4 approve vs approve: a second approve lands between the first approve\'s check and its write -> one 200, one 409, exactly one relationship', async () => {
      const inv = await create();
      let innerCode = '';
      afterInviteGet = async () => {
        innerCode = code(await decide(inv, 'approve', ADMIN2));
      };
      const r = await decide(inv, 'approve');
      const s = await state(inv);
      stats.X4 = `inner=${innerCode} outer=${code(r)} state=${s.state} rels=${s.rels}`;
      assert.equal(innerCode, '200/ok');
      assert.ok(LOSER_CODES.has(code(r)), `outer approve must lose with a frozen 409: ${code(r)} ${r.body}`);
      assert.equal(s.state, 'active');
      assert.equal(s.rels, 1, 'exactly one relationship');
    });

    it('X3 accept: invite lazy-expired between accept\'s check and its write -> 409 INVITATION_EXPIRED, not a 200 with an expired body', async () => {
      const inv = await create(false);
      afterInviteGetByToken = async () => {
        await setExp(inv.id, new Date(Date.now() - 1).toISOString());
        await pendingList();
      };
      const r = await accept(inv);
      const s = await state(inv);
      const accepted = (await raw.get<{ a: unknown }>(`SELECT accepted_at AS a FROM guardian_invitation WHERE id = ?`, [inv.id]))!.a != null;
      stats.X3 = `${code(r)} state=${s.state} accepted=${accepted}`;
      assert.equal(s.state, 'expired');
      assert.equal(accepted, false);
      assert.equal(code(r), '409/INVITATION_EXPIRED', r.body);
    });

    it('L1 lazy expire never flips an approved or denied invitation, even after expires_at passes', async () => {
      const a = await create();
      const d = await create();
      assert.equal((await decide(a, 'approve')).statusCode, 200);
      assert.equal((await decide(d, 'deny')).statusCode, 200);
      await setExp(a.id, new Date(Date.now() - 1000).toISOString());
      await setExp(d.id, new Date(Date.now() - 1000).toISOString());
      assert.equal((await pendingList()).statusCode, 200);
      const sa = await state(a);
      const sd = await state(d);
      assert.deepEqual([sa.state, sa.rels, sd.state, sd.rels], ['active', 1, 'denied', 0]);
    });

    it(`C1 lazy-expire race across the expiry instant: ${N2} rounds of approve + accept + lazy-expiring read + approve`, async () => {
      const h: Record<string, number> = {};
      let five = 0;
      const bad: string[] = [];
      let approved = 0;
      for (let i = 0; i < N2; i++) {
        const inv = await create(false);
        const E = Date.now() + 40;
        await setExp(inv.id, new Date(E).toISOString());
        const at = (ms: number, f: () => Promise<any>) => sleep(Math.max(0, E + ms - Date.now())).then(f);
        const j = -((i * 3) % 25) + 3;
        const rs = await Promise.all([
          at(j, () => decide(inv, 'approve')),
          at(-j, () => accept(inv)),
          at(0, () => pendingList()),
          at(j + 1, () => decide(inv, 'approve', ADMIN2)),
        ]);
        for (const r of rs) {
          h[code(r)] = (h[code(r)] ?? 0) + 1;
          if (r.statusCode >= 500) five++;
        }
        const s = await state(inv);
        const wins = [rs[0], rs[3]].filter((r) => r.statusCode === 200).length;
        if (wins) approved++;
        if (!consistent(s)) bad.push(`#${i} state=${s.state} rels=${s.rels}`);
        if (wins > 1) bad.push(`#${i} two approves returned 200`);
        if (wins === 1 && s.state !== 'active') bad.push(`#${i} approve 200 but state=${s.state}`);
        for (const r of [rs[0], rs[3]]) if (r.statusCode !== 200 && !LOSER_CODES.has(code(r)) && code(r) !== '409/INVITATION_NOT_ACCEPTED') bad.push(`#${i} approve ${code(r)}`);
      }
      stats.C1 = { rounds: N2, histogram: h, fiveXX: five, approvedRounds: approved, bad };
      assert.equal(five, 0, `5xx: ${JSON.stringify(h)}`);
      assert.deepEqual(bad, []);
    });

    it(`C2 approve vs deny race (two admins, same expectedVersion): ${N2} rounds`, async () => {
      const h: Record<string, number> = {};
      let five = 0;
      const bad: string[] = [];
      for (let i = 0; i < N2; i++) {
        const inv = await create();
        const rs = await Promise.all(
          i % 2 ? [decide(inv, 'approve'), decide(inv, 'deny', ADMIN2)] : [decide(inv, 'deny', ADMIN2), decide(inv, 'approve')],
        );
        for (const r of rs) {
          h[code(r)] = (h[code(r)] ?? 0) + 1;
          if (r.statusCode >= 500) five++;
        }
        const s = await state(inv);
        const ok = rs.filter((r) => r.statusCode === 200);
        if (ok.length !== 1) bad.push(`#${i} ${ok.length} x 200 (${rs.map(code).join(',')})`);
        if (!consistent(s)) bad.push(`#${i} state=${s.state} rels=${s.rels}`);
        if (ok.length === 1 && ok[0].json().state !== s.state) bad.push(`#${i} 200 body.state=${ok[0].json().state} db=${s.state}`);
        for (const r of rs) if (r.statusCode !== 200 && !LOSER_CODES.has(code(r))) bad.push(`#${i} ${code(r)}`);
      }
      stats.C2 = { rounds: N2, histogram: h, fiveXX: five, bad };
      assert.equal(five, 0);
      assert.deepEqual(bad, []);
    });

    it(`C3 triple approve race (distinct keys, two admins): ${N3} rounds x3`, async () => {
      const h: Record<string, number> = {};
      let five = 0;
      const bad: string[] = [];
      for (let i = 0; i < N3; i++) {
        const inv = await create();
        const rs = await Promise.all([decide(inv, 'approve'), decide(inv, 'approve', ADMIN2), decide(inv, 'approve')]);
        for (const r of rs) {
          h[code(r)] = (h[code(r)] ?? 0) + 1;
          if (r.statusCode >= 500) five++;
        }
        const s = await state(inv);
        const ok = rs.filter((r) => r.statusCode === 200).length;
        if (ok !== 1) bad.push(`#${i} ${ok} x 200`);
        if (s.state !== 'active' || s.rels !== 1) bad.push(`#${i} state=${s.state} rels=${s.rels}`);
        for (const r of rs) if (r.statusCode !== 200 && !LOSER_CODES.has(code(r))) bad.push(`#${i} ${code(r)}`);
      }
      stats.C3 = { rounds: N3, histogram: h, fiveXX: five, bad };
      assert.equal(five, 0, `5xx: ${JSON.stringify(h)}`);
      assert.deepEqual(bad, []);
    });

    it(`C4 approve vs deny vs expire race (expiry instant inside the window): ${N2} rounds`, async () => {
      const h: Record<string, number> = {};
      let five = 0;
      const bad: string[] = [];
      for (let i = 0; i < N2; i++) {
        const inv = await create();
        const E = Date.now() + 30;
        await setExp(inv.id, new Date(E).toISOString());
        const at = (ms: number, f: () => Promise<any>) => sleep(Math.max(0, E + ms - Date.now())).then(f);
        const j = (i % 9) - 6;
        const rs = await Promise.all([
          at(j, () => decide(inv, 'approve')),
          at(j, () => decide(inv, 'deny', ADMIN2)),
          at(0, () => pendingList()),
        ]);
        for (const r of rs) {
          h[code(r)] = (h[code(r)] ?? 0) + 1;
          if (r.statusCode >= 500) five++;
        }
        const s = await state(inv);
        const ok = [rs[0], rs[1]].filter((r) => r.statusCode === 200);
        if (ok.length > 1) bad.push(`#${i} approve and deny both 200`);
        if (!consistent(s)) bad.push(`#${i} state=${s.state} rels=${s.rels}`);
        if (ok.length === 1 && ok[0].json().state !== s.state) bad.push(`#${i} 200 body.state=${ok[0].json().state} db=${s.state}`);
        if (ok.length === 0 && !(s.state === 'expired' || OPEN.has(s.state))) bad.push(`#${i} no winner but state=${s.state}`);
        for (const r of [rs[0], rs[1]]) if (r.statusCode !== 200 && !LOSER_CODES.has(code(r))) bad.push(`#${i} ${code(r)}`);
      }
      stats.C4 = { rounds: N2, histogram: h, fiveXX: five, bad };
      assert.equal(five, 0);
      assert.deepEqual(bad, []);
    });
  });
}
