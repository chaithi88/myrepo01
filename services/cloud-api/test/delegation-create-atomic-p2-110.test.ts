/**
 * TASK-P2-110 (Architect code read, unprobed before this file): createDelegation idempotency + atomicity, and two
 * P2-107 follow-ups.
 *   (a) two concurrent POST /v1/delegations with the same Idempotency-Key: both pass beginIdempotent, both create a
 *       delegation + claim, and the second completeIdempotent hits the idempotency_record primary key (5xx).
 *   (b) the delegation insert and its claim insert are not in one transaction: a failure between them leaves a
 *       delegation with no claim (orphan) and no idempotency record.
 *   (c) P2-107 decideInvitation: a unique violation on the transition winner's OWN relationship insert is classified
 *       by throwLostInvitationTransition against an unchanged invitation (VERSION_CONFLICT "expected N ... at N") or 5xx.
 *   (d) INFO: acceptInvitation reports a version-only bump (roster import refresh, importService.ts:608-611) as
 *       INVITATION_NOT_OPEN. Report only: this file records the code and asserts nothing about it.
 * Expected after a fix (existing frozen codes only, claimToken first-201-only per P2-105b / P2-097m):
 *   same key + same body -> exactly one delegation and one claim; the other request gets the replay (201, same
 *   delegationId, no claimToken) or a clean 409; same key + different body -> 409 IDEMPOTENCY_KEY_REUSE; never 5xx;
 *   no orphan rows; the stored record never holds claimToken; the winner's token resolves.
 * Forced interleavings (X*) use a DbClient proxy hook (same technique as P2-107 / Security P2-106s); C* are real
 * concurrent injects with no hooks. Drivers: sqljs + PGlite; RG_TEST_TCP_PG=1 adds real TCP pg (fail-loud).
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
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

if (process.env.RG_TEST_TCP_PG === '1' && !TEST_DRIVERS.includes('pg')) {
  throw new Error('P2-110: RG_TEST_TCP_PG=1 but pg is not in TEST_DRIVERS (no silent fallback)');
}

const ROUTE = 'POST /v1/delegations';
const GUARDIAN = IDS.userOakGuardianAvery;
const ADMIN = IDS.userOakAdmin;
const CLEAN_409 = new Set(['409/IDEMPOTENCY_KEY_REUSE', '409/IDEMPOTENCY_CONFLICT']);
const code = (r: { statusCode: number; json: () => any }) => {
  try {
    return `${r.statusCode}/${r.json()?.code ?? 'ok'}`;
  } catch {
    return `${r.statusCode}/non-json`;
  }
};
const hasToken = (r: { statusCode: number; json: () => any }) => {
  try {
    return typeof r.json()?.claimToken === 'string';
  } catch {
    return false;
  }
};
const bump = (h: Record<string, number>, k: string) => {
  h[k] = (h[k] ?? 0) + 1;
};
let ipSeq = 0;
const ip = () => `10.110.${Math.floor(++ipSeq / 250) % 250}.${(ipSeq % 250) + 1}`;

for (const driver of TEST_DRIVERS) {
  const N = Number(process.env.P2110_N ?? (driver === 'pg' ? 24 : 12));

  describe(`P2-110 createDelegation same-key atomicity + P2-107 follow-ups (${driver})`, { concurrency: 1 }, () => {
    let raw: DbClient;
    let app: FastifyInstance;
    let afterIdemGet: null | (() => Promise<void>) = null;
    let failClaimInsert = false;
    let beforeRelInsert: null | ((sql: string, params: unknown[]) => Promise<void>) = null;
    let afterInviteGetByToken: null | (() => Promise<void>) = null;
    let pgUrl = '';
    const stats: Record<string, unknown> = {};

    before(async () => {
      raw = await openTestDb(driver);
      assert.equal(raw.driver, driver, `opened ${raw.driver}, expected ${driver} (no fallback)`);
      if (driver === 'pg') {
        const p = await raw.get<{ p: number; d: string }>(`SELECT inet_server_port() AS p, current_database() AS d`);
        assert.ok(p && Number(p.p) !== 5432 && !/rideguard_cloud/.test(String(p.d)), 'throwaway pg only');
        const u = new URL(String(process.env.RG_QA_PG_ADMIN_URL));
        assert.ok(u.hostname === '127.0.0.1' && Number(u.port) === Number(p.p), 'separate connection targets the same throwaway server');
        u.pathname = `/${p.d}`;
        pgUrl = u.toString();
      }
      const db = new Proxy(raw, {
        get(t, p, rc) {
          if (p === 'get') {
            return async (sql: string, params?: unknown[]) => {
              const r = await t.get(sql, params as never);
              if (afterIdemGet && /FROM idempotency_record/.test(sql) && Array.isArray(params) && params[1] === ROUTE) {
                const h = afterIdemGet;
                afterIdemGet = null;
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
          if (p === 'run') {
            return async (sql: string, params?: unknown[]) => {
              if (failClaimInsert && /INSERT INTO delegation_claim/.test(sql)) {
                failClaimInsert = false;
                throw new Error('P2-110 injected failure between the delegation insert and the claim insert');
              }
              if (beforeRelInsert && /INSERT INTO guardian_student_relationship/.test(sql)) {
                const h = beforeRelInsert;
                beforeRelInsert = null;
                await h(sql, params ?? []);
              }
              return t.run(sql, params as never);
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
      console.log(`P2-110[${driver}] STATS ${JSON.stringify(stats)}`);
      await app?.close();
      await raw?.close();
    });

    const body = (name: string) => ({
      studentId: IDS.studentJordan,
      schoolDate: schoolDateOffset(1),
      windowStart: `${schoolDateOffset(1)}T21:00:00.000Z`,
      windowEnd: '2099-12-01T21:40:00.000Z' /* KEEP: far-future window end, not a session schoolDate */,
      delegateName: name,
      delegateContact: '+15555551100',
      consentAcknowledged: true,
    });
    const create = (key: string, payload: object) =>
      app.inject({ method: 'POST', url: '/v1/delegations', headers: authHeaders(GUARDIAN, IDS.schoolOak, key), payload });
    const count = async (sql: string, params: unknown[]) => Number((await raw.get<{ n: number }>(sql, params as never))!.n);
    const rows = async (name: string, key: string) => ({
      delegations: await count(`SELECT COUNT(*) AS n FROM delegation WHERE delegate_name = ?`, [name]),
      claims: await count(`SELECT COUNT(*) AS n FROM delegation_claim c JOIN delegation d ON d.id = c.delegation_id WHERE d.delegate_name = ?`, [name]),
      orphans: await count(
        `SELECT COUNT(*) AS n FROM delegation d WHERE d.delegate_name = ? AND NOT EXISTS (SELECT 1 FROM delegation_claim c WHERE c.delegation_id = d.id)`,
        [name],
      ),
      idem: await count(`SELECT COUNT(*) AS n FROM idempotency_record WHERE actor_id = ? AND route = ? AND key = ?`, [GUARDIAN, ROUTE, key]),
    });
    const storedHasToken = async (key: string) => {
      const r = await raw.get<{ b: unknown }>(`SELECT response_body AS b FROM idempotency_record WHERE actor_id = ? AND route = ? AND key = ?`, [GUARDIAN, ROUTE, key]);
      const s = r?.b == null ? '' : typeof r.b === 'string' ? r.b : JSON.stringify(r.b);
      return /claimToken|claim_[A-Za-z0-9_-]{20,}/.test(s);
    };
    const resolves = async (token: string) =>
      (await app.inject({ method: 'GET', url: `/v1/claims/${encodeURIComponent(token)}`, remoteAddress: ip() })).statusCode;

    /** Invariant for a same-key, same-body pair. Returns a list of problems (empty = good). */
    async function checkPair(name: string, key: string, rs: Array<{ statusCode: number; json: () => any; body: string }>) {
      const bad: string[] = [];
      const c = await rows(name, key);
      const codes = rs.map(code);
      if (rs.some((r) => r.statusCode >= 500)) bad.push(`5xx ${codes.join(',')}`);
      if (c.delegations !== 1) bad.push(`delegations=${c.delegations}`);
      if (c.claims !== 1) bad.push(`claims=${c.claims}`);
      if (c.orphans !== 0) bad.push(`orphans=${c.orphans}`);
      if (c.idem !== 1) bad.push(`idem=${c.idem}`);
      const ok201 = rs.filter((r) => r.statusCode === 201);
      const ids = new Set(ok201.map((r) => r.json().delegationId));
      if (ids.size > 1) bad.push(`201s name ${ids.size} different delegations`);
      const withToken = rs.filter(hasToken);
      if (withToken.length !== 1) bad.push(`${withToken.length} responses carry claimToken`);
      for (const r of rs) if (r.statusCode !== 201 && !CLEAN_409.has(code(r))) bad.push(`unexpected ${code(r)}`);
      if (await storedHasToken(key)) bad.push('stored record holds claimToken');
      if (withToken.length >= 1) {
        const s = await resolves(withToken[0]!.json().claimToken);
        if (s !== 200) bad.push(`winner token resolves ${s}`);
      }
      return { bad, c, codes, tokens: withToken.length };
    }

    it('X1 same key, same body: a second create runs between the first create\'s idempotency check and its write -> one delegation + claim, replay or clean 409, never 5xx', async () => {
      const key = randomUUID();
      const name = `P2110 X1 ${key.slice(0, 8)}`;
      let inner: Awaited<ReturnType<typeof create>> | null = null;
      afterIdemGet = async () => {
        inner = await create(key, body(name));
      };
      const outer = await create(key, body(name));
      assert.ok(inner, 'hook fired');
      const r = await checkPair(name, key, [inner!, outer]);
      stats.X1 = { inner: code(inner!), innerToken: hasToken(inner!), outer: code(outer), outerToken: hasToken(outer), outerBody: outer.body.slice(0, 160), ...r.c, bad: r.bad };
      assert.deepEqual(r.bad, [], JSON.stringify(stats.X1));
    });

    it('X2 same key, different body: a second create with another body runs inside the first create\'s window -> exactly one delegation, other 409 IDEMPOTENCY_KEY_REUSE', async () => {
      const key = randomUUID();
      const n1 = `P2110 X2a ${key.slice(0, 8)}`;
      const n2 = `P2110 X2b ${key.slice(0, 8)}`;
      let inner: Awaited<ReturnType<typeof create>> | null = null;
      afterIdemGet = async () => {
        inner = await create(key, body(n2));
      };
      const outer = await create(key, body(n1));
      const c1 = await rows(n1, key);
      const c2 = await rows(n2, key);
      stats.X2 = { inner: code(inner!), outer: code(outer), outerBody: outer.body.slice(0, 160), d1: c1.delegations, d2: c2.delegations, claims: c1.claims + c2.claims, idem: c1.idem };
      assert.ok(outer.statusCode < 500 && inner!.statusCode < 500, JSON.stringify(stats.X2));
      assert.equal(c1.delegations + c2.delegations, 1, JSON.stringify(stats.X2));
      assert.equal(c1.claims + c2.claims, 1);
      assert.equal(c1.orphans + c2.orphans, 0);
      assert.deepEqual([code(inner!), code(outer)].sort(), ['201/ok', '409/IDEMPOTENCY_KEY_REUSE'].sort(), JSON.stringify(stats.X2));
    });

    it(`C1 real concurrency: ${N} rounds of two same-key, same-body creates`, async () => {
      const hist: Record<string, number> = {};
      const bad: string[] = [];
      let fiveXX = 0;
      let multiDelegationRounds = 0;
      let orphanRows = 0;
      let replayWithToken = 0;
      for (let i = 0; i < N; i++) {
        const key = randomUUID();
        const name = `P2110 C1 ${i} ${key.slice(0, 8)}`;
        const rs = await Promise.all([create(key, body(name)), create(key, body(name))]);
        rs.forEach((r) => bump(hist, code(r)));
        fiveXX += rs.filter((r) => r.statusCode >= 500).length;
        const r = await checkPair(name, key, rs);
        if (r.c.delegations > 1) multiDelegationRounds++;
        orphanRows += r.c.orphans;
        if (r.tokens > 1) replayWithToken++;
        if (r.bad.length) bad.push(`#${i} ${r.bad.join('; ')}`);
      }
      stats.C1 = { rounds: N, histogram: hist, fiveXX, multiDelegationRounds, orphanRows, roundsWithTwoTokens: replayWithToken, bad: bad.slice(0, 12), badRounds: bad.length };
      assert.deepEqual(bad, [], JSON.stringify(stats.C1));
    });

    it(`C2 real concurrency: ${Math.max(4, Math.floor(N / 2))} rounds of three same-key creates (two same body, one different)`, async () => {
      const R = Math.max(4, Math.floor(N / 2));
      const hist: Record<string, number> = {};
      const bad: string[] = [];
      for (let i = 0; i < R; i++) {
        const key = randomUUID();
        const a = `P2110 C2a ${i} ${key.slice(0, 8)}`;
        const b = `P2110 C2b ${i} ${key.slice(0, 8)}`;
        const rs = await Promise.all([create(key, body(a)), create(key, body(a)), create(key, body(b))]);
        rs.forEach((r) => bump(hist, code(r)));
        const ca = await rows(a, key);
        const cb = await rows(b, key);
        const p: string[] = [];
        if (rs.some((r) => r.statusCode >= 500)) p.push(`5xx ${rs.map(code).join(',')}`);
        if (ca.delegations + cb.delegations !== 1) p.push(`delegations=${ca.delegations}+${cb.delegations}`);
        if (ca.claims + cb.claims !== 1) p.push(`claims=${ca.claims + cb.claims}`);
        if (ca.orphans + cb.orphans) p.push('orphans');
        if (rs.filter(hasToken).length !== 1) p.push(`${rs.filter(hasToken).length} tokens`);
        for (const r of rs) if (r.statusCode !== 201 && !CLEAN_409.has(code(r))) p.push(`unexpected ${code(r)}`);
        if (p.length) bad.push(`#${i} ${p.join('; ')}`);
      }
      stats.C2 = { rounds: R, histogram: hist, bad: bad.slice(0, 12), badRounds: bad.length };
      assert.deepEqual(bad, [], JSON.stringify(stats.C2));
    });

    it('B1 injected failure between the delegation insert and the claim insert -> no orphan delegation, no idempotency record; a same-key retry then creates exactly one', async () => {
      const key = randomUUID();
      const name = `P2110 B1 ${key.slice(0, 8)}`;
      failClaimInsert = true;
      const r1 = await create(key, body(name));
      const afterFail = await rows(name, key);
      const r2 = await create(key, body(name));
      const afterRetry = await rows(name, key);
      stats.B1 = { first: code(r1), afterFail, retry: code(r2), retryToken: hasToken(r2), afterRetry };
      assert.equal(failClaimInsert, false, 'injected failure fired');
      assert.equal(afterFail.orphans, 0, `orphan delegation left by the failed create: ${JSON.stringify(stats.B1)}`);
      assert.equal(afterFail.delegations, 0, JSON.stringify(stats.B1));
      assert.equal(afterFail.idem, 0);
      assert.equal(code(r2), '201/ok', r2.body);
      assert.equal(hasToken(r2), true);
      assert.deepEqual({ d: afterRetry.delegations, c: afterRetry.claims, o: afterRetry.orphans }, { d: 1, c: 1, o: 0 }, JSON.stringify(stats.B1));
    });

    it('P-C (P2-107 follow-up) a unique violation on the approve winner\'s own relationship insert -> clean 409, not 5xx and not "expected N ... at N"', async () => {
      const g = randomUUID();
      await raw.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-110 guardian', ?)`, [g, `${g.slice(-12)}@synthetic.invalid`]);
      await raw.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, g, JSON.stringify(['guardian'])]);
      const inv = await app.inject({ method: 'POST', url: '/v1/invitations', headers: authHeaders(ADMIN, IDS.schoolOak, randomUUID()), payload: { guardianUserId: g, studentId: IDS.studentAlice, note: 'P2-110 synthetic' } });
      assert.equal(inv.statusCode, 201, inv.body);
      const invId = String(inv.json().invitationId);
      // P2-123a: accepted decision-only fixture, preserving this regression's version1 rollback oracle.
      await raw.run(`UPDATE guardian_invitation SET accepted_at = ? WHERE id = ?`, ['2026-01-01T00:00:00.000Z', invId]);
      let injected = 'none';
      beforeRelInsert = async (sql, params) => {
        // Same statement and values as the winner's insert (same school, guardian, student, effective_from),
        // only a new id: the unique key (school_id, guardian_user_id, student_id, effective_from) collides.
        const vals = [randomUUID(), ...params.slice(1)];
        if (driver === 'pg') {
          // A separate, committed writer (not the request's transaction).
          const pg = (await import('pg')).default;
          const c = new pg.Client({ connectionString: pgUrl });
          await c.connect();
          let n = 0;
          try {
            await c.query(sql.replace(/\?/g, () => `$${++n}`), vals);
          } finally {
            await c.end();
          }
          injected = 'committed on a separate connection';
        } else {
          // Single-connection drivers: the conflicting row joins the request's transaction (rolled back with it).
          await raw.run(sql, vals as never);
          injected = 'inside the request transaction';
        }
      };
      const r = await app.inject({ method: 'POST', url: `/v1/invitations/${invId}/approve`, headers: authHeaders(ADMIN, IDS.schoolOak, randomUUID()), payload: { expectedVersion: 1 } });
      const after = await raw.get<{ state: string; version: number }>(`SELECT state, version FROM guardian_invitation WHERE id = ?`, [invId]);
      const rels = await count(`SELECT COUNT(*) AS n FROM guardian_student_relationship WHERE guardian_user_id = ?`, [g]);
      let msg = '';
      try {
        msg = String(r.json()?.message ?? '');
      } catch {
        msg = r.body.slice(0, 120);
      }
      stats.PC = { injected, result: code(r), message: msg, state: after?.state, version: Number(after?.version), rels };
      assert.equal(beforeRelInsert, null, 'hook fired');
      assert.ok(r.statusCode < 500, `5xx: ${JSON.stringify(stats.PC)}`);
      assert.equal(r.statusCode, 409, JSON.stringify(stats.PC));
      const m = /expected version (\d+) but invitation is at (\d+)/.exec(msg);
      assert.ok(!(m && m[1] === m[2]), `misleading message: ${JSON.stringify(stats.PC)}`);
      assert.ok(['pending_school_approval', 'pending_guardian_approval', 'proposed'].includes(String(after?.state)), 'invitation left undecided');
      assert.equal(Number(after?.version), 1, 'invitation unchanged');
      assert.equal(rels, driver === 'pg' ? 1 : 0, 'no relationship from the failed approve (only the separate writer\'s committed row on pg)');
    });

    it('P-D (INFO, report only) accept after a version-only bump (roster import refresh) between its check and its write', async () => {
      const g = randomUUID();
      await raw.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-110 guardian', ?)`, [g, `${g.slice(-12)}@synthetic.invalid`]);
      await raw.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, g, JSON.stringify(['guardian'])]);
      const inv = await app.inject({ method: 'POST', url: '/v1/invitations', headers: authHeaders(ADMIN, IDS.schoolOak, randomUUID()), payload: { guardianUserId: g, studentId: IDS.studentAlice, note: 'P2-110 synthetic' } });
      assert.equal(inv.statusCode, 201, inv.body);
      const invId = String(inv.json().invitationId);
      // P2-123a: accepted decision-only fixture, preserving this regression's version1 rollback oracle.
      await raw.run(`UPDATE guardian_invitation SET accepted_at = ? WHERE id = ?`, ['2026-01-01T00:00:00.000Z', invId]);
      afterInviteGetByToken = async () => {
        // Same statement shape as importService.ts:608-611 (open invitation refreshed: perms/note, version + 1).
        await raw.run(`UPDATE guardian_invitation SET note = ?, version = version + 1 WHERE id = ?`, ['P2-110 import refresh', invId]);
      };
      const r = await app.inject({ method: 'POST', url: '/v1/invitations/accept', headers: authHeaders(g, IDS.schoolOak, randomUUID()), payload: { token: inv.json().acceptToken } });
      const after = await raw.get<{ state: string; version: number; accepted_at: unknown }>(`SELECT state, version, accepted_at FROM guardian_invitation WHERE id = ?`, [invId]);
      let msg = '';
      try {
        msg = String(r.json()?.message ?? '');
      } catch {
        msg = r.body.slice(0, 120);
      }
      stats.PD = { result: code(r), message: msg, state: after?.state, version: Number(after?.version), accepted: after?.accepted_at != null };
      assert.equal(afterInviteGetByToken, null, 'hook fired');
    });
  });
}
