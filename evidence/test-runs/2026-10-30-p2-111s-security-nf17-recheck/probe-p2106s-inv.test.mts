/** P2-106s NF-12 (invitation expiry, P2-104) + NF-13 (acceptToken at rest in idempotency_record) + invitation decide races.
 * Independent probe (RG Security), synthetic/local only, not product code.
 * PROBE_DRIVER=sqljs|pglite|pg (pg = throwaway TCP 127.0.0.1:55883 via probe-db). PROBE_ROOT = cloud-api dir under test
 * (b474535 worktree by default; the pre-fix 75b8c78 worktree for the defect reproduction, PROBE_MODE=pre).
 * PROBE_MODE=post asserts the approved P2-104 behaviour; PROBE_MODE=pre only records (expects the defect on PGlite/pg).
 * Interleavings are forced with a DbClient proxy (one-shot hooks right after the lazy-expire UPDATE or right after the
 * invitation SELECT); the pg races use real concurrent HTTP injects with no hooks. */
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2111s/services/cloud-api';
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('./probe-db.mts');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const MODE = process.env.PROBE_MODE ?? 'post';
const POST = MODE === 'post';
// P2-108s: PROBE_NF16=fixed asserts the P2-107 invariants (atomic decide, X3 accept gate); PROBE_NF13=fixed the P2-105 fix.
const NF16 = process.env.PROBE_NF16 === 'fixed';
const is409 = (r: any) => r.statusCode === 409;
const N2 = Number(process.env.PROBE_N2 ?? (DRIVER === 'pg' ? 24 : 6));
const N3 = Number(process.env.PROBE_N3 ?? (DRIVER === 'pg' ? 12 : 4));
const HOUR = 3_600_000;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const H = (t: string) => createHash('sha256').update(t).digest('hex');
const note = (s: string) => console.log(`PROBE[${DRIVER}/${MODE}/TZ=${process.env.TZ ?? 'box'}] ${s}`);
const code = (r: any) => { try { return `${r.statusCode}/${r.json()?.code ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const permsCol = () => (DRIVER === 'sqljs' ? 'permissions_json' : 'permissions');
const permVal = (p: string[]) => (DRIVER === 'sqljs' ? JSON.stringify(p) : p);
let raw: any, db: any, app: any;
const ADMIN = IDS.userOakAdmin; const ADMIN2 = randomUUID(); const RCC = IDS.userOakRcc;
let afterLazy: null | (() => Promise<void>) = null;
let afterInviteGet: null | ((row: any) => Promise<void>) = null;
const cnt = async (sql: string, p: unknown[] = []) => Number((await raw.get(sql, p))?.c ?? 0);
const isoOf = (v: unknown) => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());
const summary: Record<string, string> = {};
const fiveBodies: string[] = [];
const rec5 = (r: any) => { if (r.statusCode >= 500 && fiveBodies.length < 3) fiveBodies.push(String(r.body).slice(0, 300)); };

async function guardian() {
  const id = randomUUID();
  await raw.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-106s guardian', ?)`, [id, `${id.slice(-12)}@synthetic.invalid`]);
  await raw.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(['guardian'])]);
  return id;
}
const post = (url: string, actor: string, body: unknown, key = randomUUID()) => app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, key), payload: body as object });
const get = (url: string, actor: string) => app.inject({ method: 'GET', url, headers: authHeaders(actor, IDS.schoolOak) });
/** Create through the API (the real token path). */
async function create(key = randomUUID(), actor = ADMIN) {
  const g = await guardian();
  const body = { guardianUserId: g, studentId: IDS.studentAlice, note: 'P2-106s synthetic' };
  const r = await post('/v1/invitations', actor, body, key);
  assert.equal(r.statusCode, 201, r.body);
  const j = r.json();
  return { id: String(j.invitationId), token: String(j.acceptToken), g, key, body, res: r };
}
const setExp = (id: string, iso: string) => raw.run(`UPDATE guardian_invitation SET expires_at = ? WHERE id = ?`, [iso, id]);
const accept = (inv: { g: string; token: string }) => post('/v1/invitations/accept', inv.g, { token: inv.token });
const decide = (inv: { id: string }, d: 'approve' | 'deny', actor = ADMIN, v = 1) => post(`/v1/invitations/${inv.id}/${d}`, actor, { expectedVersion: v });
async function state(inv: { id: string; g: string }) {
  const r = await raw.get(`SELECT state, version, accepted_at, decided_at, expires_at FROM guardian_invitation WHERE id = ?`, [inv.id]);
  const rels = await cnt(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id = ?`, [inv.g]);
  return { state: String(r.state), version: Number(r.version), accepted: r.accepted_at != null, decided: r.decided_at != null, rels,
    expiresAt: r.expires_at == null ? null : isoOf(r.expires_at), decidedAt: r.decided_at == null ? null : isoOf(r.decided_at) };
}
const call = (path: string, inv: any) => (path === 'accept' ? accept(inv) : decide(inv, path as 'approve' | 'deny'));
const OK_STATE: Record<string, string> = { accept: 'pending_school_approval', approve: 'active', deny: 'denied' };
/** What the guardian can now see/use: GET /v1/relationships as the invited guardian. */
async function guardianSees(g: string) { const r = await get('/v1/relationships', g); const t = r.body; return `${r.statusCode} listsAlice=${t.includes(IDS.studentAlice)}`; }

describe(`P2-106s invitations NF-12/NF-13 (${DRIVER}, ${MODE}) N2=${N2} N3=${N3}`, { concurrency: 1 }, () => {
  before(async () => {
    raw = await openProbeDb(R, DRIVER, seedSyntheticFixture);
    await raw.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-106s admin2', ?)`, [ADMIN2, `${ADMIN2.slice(-12)}@synthetic.invalid`]);
    await raw.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, ADMIN2, JSON.stringify(['school_admin'])]);
    db = new Proxy(raw, { get(t, p, rc) {
      if (p === 'run') return async (sql: string, params?: unknown[]) => { const r = await t.run(sql, params);
        if (afterLazy && /SET state = 'expired'/.test(sql)) { const h = afterLazy; afterLazy = null; await h(); } return r; };
      if (p === 'get') return async (sql: string, params?: unknown[]) => { const r = await t.get(sql, params);
        if (afterInviteGet && /FROM guardian_invitation WHERE (id = \?|accept_token_hash = \?)/.test(sql)) { const h = afterInviteGet; afterInviteGet = null; await h(r); } return r; };
      const v = Reflect.get(t, p, rc); return typeof v === 'function' ? v.bind(t) : v; } });
    app = await buildApp(db); await app.ready();
  });
  after(async () => { mock.timers.reset(); await app?.close(); await raw?.close(); await probeDrop();
    note(`SUMMARY ${JSON.stringify(summary)}`); note(`5xx bodies (first 3): ${JSON.stringify(fiveBodies)}`); });

  it('T0 guard + clock/TZ facts', async () => {
    if (DRIVER === 'pg') { const p = await raw.get(`SELECT inet_server_port() AS p, current_database() AS d, current_setting('TimeZone') AS tz`); note(`T0 port=${p.p} db=${p.d} server TimeZone=${p.tz}`); assert.notEqual(Number(p.p), 5432); assert.ok(!/rideguard_cloud/.test(p.d)); }
    const inv = await create(); const r = await raw.get(`SELECT expires_at FROM guardian_invitation WHERE id = ?`, [inv.id]);
    note(`T0 expires_at JS type=${r.expires_at instanceof Date ? 'Date' : typeof r.expires_at} String()=${JSON.stringify(String(r.expires_at)).slice(0, 48)} text-compare-vs-ISO-now=${String(r.expires_at) <= new Date(Date.now() + 30 * 86400_000).toISOString()}`);
  });

  // ---------- NF-12 sequential cases (accept / approve / deny) ----------
  for (const path of ['accept', 'approve', 'deny']) {
    it(`E1 ${path}: control expires in 1 h -> 200`, async () => {
      const inv = await create(); const r = await call(path, inv); const s = await state(inv);
      note(`E1 ${path} control -> ${code(r)} state=${s.state} rels=${s.rels}`); summary[`E1-${path}`] = code(r);
      assert.equal(r.statusCode, 200, r.body); assert.equal(s.state, OK_STATE[path]); assert.equal(s.rels, path === 'approve' ? 1 : 0);
    });
    it(`E2 ${path}: expires_at < now (1 h ago, lazy-expire path) -> refused, nothing written`, async () => {
      const inv = await create(); await setExp(inv.id, new Date(Date.now() - HOUR).toISOString());
      const r = await call(path, inv); const s = await state(inv);
      note(`E2 ${path} expired-1h -> ${code(r)} state=${s.state} v=${s.version} accepted=${s.accepted} decided=${s.decided} rels=${s.rels}`); summary[`E2-${path}`] = code(r);
      assert.equal(r.statusCode, 409); assert.equal(s.rels, 0); assert.equal(s.accepted, false); assert.equal(s.decided, false);
      if (POST) assert.equal(code(r), '409/INVITATION_EXPIRED');
    });
    it(`E3 ${path}: backstop expires 1 h ago AFTER the lazy expire, before the check`, async () => {
      const inv = await create(); afterLazy = async () => { await setExp(inv.id, new Date(Date.now() - HOUR).toISOString()); };
      const r = await call(path, inv); const s = await state(inv);
      note(`E3 ${path} backstop-1h -> ${code(r)} state=${s.state} accepted=${s.accepted} decided=${s.decided} rels=${s.rels} ${path === 'approve' && s.rels ? 'ACTIVE RELATIONSHIP FROM EXPIRED INVITE' : ''}`); summary[`E3-${path}`] = `${code(r)} rels=${s.rels} state=${s.state}`;
      if (POST) { assert.equal(code(r), '409/INVITATION_EXPIRED'); assert.equal(s.rels, 0); assert.equal(s.accepted, false); assert.equal(s.decided, false); assert.equal(s.state, 'pending_school_approval'); }
    });
    it(`E4 ${path}: frozen clock T, expires_at == T (set before the request; lazy-expire path)`, async () => {
      const inv = await create(); const T = Math.floor(Date.now() / 1000) * 1000 + 500; await setExp(inv.id, new Date(T).toISOString());
      mock.timers.enable({ apis: ['Date'], now: T });
      let r; try { r = await call(path, inv); } finally { mock.timers.reset(); }
      const s = await state(inv); note(`E4 ${path} expires==T (pre-set) -> ${code(r)} state=${s.state} rels=${s.rels}`); summary[`E4-${path}`] = code(r);
      assert.equal(r.statusCode, 409); assert.equal(s.rels, 0); if (POST) assert.equal(code(r), '409/INVITATION_EXPIRED');
    });
    it(`E5 ${path}: frozen clock T, expires_at set to == T after the lazy expire (check-only boundary)`, async () => {
      const inv = await create(); const T = Math.floor(Date.now() / 1000) * 1000 + 500;
      afterLazy = async () => { await setExp(inv.id, new Date(T).toISOString()); };
      mock.timers.enable({ apis: ['Date'], now: T });
      let r; try { r = await call(path, inv); } finally { mock.timers.reset(); }
      const s = await state(inv); note(`E5 ${path} expires==T (check only) -> ${code(r)} state=${s.state} accepted=${s.accepted} decided=${s.decided} rels=${s.rels}`); summary[`E5-${path}`] = `${code(r)} rels=${s.rels} state=${s.state}`;
      if (POST) { assert.equal(code(r), '409/INVITATION_EXPIRED'); assert.equal(s.rels, 0); assert.equal(s.accepted, false); assert.equal(s.decided, false); }
    });
    it(`E6 ${path}: frozen clock T, expires_at = T + 1 ms (just before expiry) -> accepted 200`, async () => {
      const inv = await create(); const T = Math.floor(Date.now() / 1000) * 1000 + 500; await setExp(inv.id, new Date(T + 1).toISOString());
      mock.timers.enable({ apis: ['Date'], now: T });
      let r; try { r = await call(path, inv); } finally { mock.timers.reset(); }
      const s = await state(inv); note(`E6 ${path} expires=T+1ms -> ${code(r)} state=${s.state} rels=${s.rels}`); summary[`E6-${path}`] = code(r);
      assert.equal(r.statusCode, 200, r.body); assert.equal(s.state, OK_STATE[path]);
    });
  }

  it('E7 PF-1: invitation DTO timestamps are ISO 8601 UTC on create / accept / approve / deny / lists', async () => {
    const a = await create(); const b = await create();
    const ra = await accept(a); const rp = await decide(a, 'approve', ADMIN, ra.json().version); const rd = await decide(b, 'deny');
    const lp = await get('/v1/relationships/pending', ADMIN); const lg = await get('/v1/invitations', b.g);
    const dtos: Array<[string, any]> = [['create', a.res.json()], ['accept', ra.json()], ['approve', rp.json()], ['deny', rd.json()]];
    for (const x of (lp.json().pending ?? [])) dtos.push(['pending-list', x]);
    for (const x of (lg.json().invitations ?? lg.json().items ?? [])) dtos.push(['guardian-list', x]);
    const bad: string[] = [];
    for (const [k, d] of dtos) { for (const f of ['createdAt', 'expiresAt', 'acceptedAt']) { const v = d?.[f]; if (v != null && !ISO.test(String(v))) bad.push(`${k}.${f}=${v}`); } if (!ISO.test(String(d?.createdAt))) bad.push(`${k}.createdAt missing`); }
    const ex = await raw.get(`SELECT expires_at FROM guardian_invitation WHERE id = ?`, [a.id]);
    const sameInstant = isoOf(ex.expires_at) === a.res.json().expiresAt;
    note(`E7 dtos=${dtos.length} (lists pending=${lp.statusCode} guardian=${lg.statusCode}) non-ISO=${JSON.stringify(bad)} create.expiresAt=${a.res.json().expiresAt} db-instant-equal=${sameInstant}`);
    summary.E7 = `dtos=${dtos.length} bad=${bad.length}`;
    if (POST) { assert.deepEqual(bad, []); assert.ok(sameInstant); }
  });

  // ---------- Decide / accept interleavings (unchecked UPDATE row count) ----------
  it('X1 approve: invite expires and is lazy-expired by another request between approve\'s check and its write', async () => {
    const inv = await create();
    afterInviteGet = async () => { await setExp(inv.id, new Date(Date.now() - 1).toISOString()); const l = await get('/v1/relationships/pending', RCC); note(`X1 concurrent pending-list (lazy expire) -> ${l.statusCode}`); };
    const r = await decide(inv, 'approve'); const s = await state(inv);
    note(`X1 approve -> ${code(r)} body.state=${r.statusCode === 200 ? r.json().state : '-'} db.state=${s.state} v=${s.version} decided=${s.decided} rels=${s.rels} ${s.rels && s.state !== 'active' ? 'ACTIVE RELATIONSHIP WITH EXPIRED INVITATION' : ''} guardian GET /v1/relationships=${await guardianSees(inv.g)}`);
    summary.X1 = `${code(r)} state=${s.state} rels=${s.rels}`;
    if (POST) assert.ok(!(s.rels > 0 && s.state !== 'active'), 'relationship created although the invitation ended expired');
    if (NF16) { assert.equal(code(r), '409/INVITATION_EXPIRED'); assert.equal(s.rels, 0); assert.equal(s.state, 'expired'); assert.equal(s.decided, false); }
  });
  it('X2 approve vs deny: a deny lands between approve\'s check and its write', async () => {
    const inv = await create();
    afterInviteGet = async () => { const d = await decide(inv, 'deny', ADMIN2); note(`X2 concurrent deny -> ${code(d)}`); };
    const r = await decide(inv, 'approve'); const s = await state(inv);
    note(`X2 approve -> ${code(r)} body.state=${r.statusCode === 200 ? r.json().state : '-'} db.state=${s.state} rels=${s.rels} ${s.rels && s.state === 'denied' ? 'ACTIVE RELATIONSHIP WITH DENIED INVITATION' : ''} guardian GET /v1/relationships=${await guardianSees(inv.g)}`);
    summary.X2 = `${code(r)} state=${s.state} rels=${s.rels}`;
    if (POST) assert.ok(!(s.rels > 0 && s.state !== 'active'), 'relationship created although the invitation ended denied');
    if (NF16) { assert.equal(code(r), '409/INVITATION_NOT_OPEN'); assert.equal(s.rels, 0); assert.equal(s.state, 'denied'); }
  });
  it('X3 accept: invite expires and is lazy-expired between accept\'s check and its write', async () => {
    const inv = await create();
    afterInviteGet = async () => { await setExp(inv.id, new Date(Date.now() - 1).toISOString()); await get('/v1/relationships/pending', RCC); };
    const r = await accept(inv); const s = await state(inv);
    note(`X3 accept -> ${code(r)} body.state=${r.statusCode === 200 ? r.json().state : '-'} body.acceptedAt=${r.statusCode === 200 ? r.json().acceptedAt : '-'} db.state=${s.state} accepted=${s.accepted}`);
    summary.X3 = `${code(r)} state=${s.state} accepted=${s.accepted}`;
    if (POST) assert.ok(r.statusCode < 500);
    if (NF16) { assert.equal(code(r), '409/INVITATION_EXPIRED'); assert.equal(s.accepted, false); assert.equal(s.state, 'expired'); }
  });
  it('X4 deny loses: an approve lands between deny\'s check and its write', async () => {
    const inv = await create();
    afterInviteGet = async () => { const a = await decide(inv, 'approve', ADMIN2); note(`X4 concurrent approve -> ${code(a)}`); };
    const r = await decide(inv, 'deny'); const s = await state(inv);
    note(`X4 deny -> ${code(r)} db.state=${s.state} rels=${s.rels}`); summary.X4 = `${code(r)} state=${s.state} rels=${s.rels}`;
    if (NF16) { assert.equal(code(r), '409/INVITATION_NOT_OPEN'); assert.equal(s.state, 'active'); assert.equal(s.rels, 1); }
  });
  it('X5 accept gate: a deny lands between accept\'s check and its write', async () => {
    const inv = await create();
    afterInviteGet = async () => { const d = await decide(inv, 'deny', ADMIN2); note(`X5 concurrent deny -> ${code(d)}`); };
    const r = await accept(inv); const s = await state(inv);
    note(`X5 accept -> ${code(r)} db.state=${s.state} accepted=${s.accepted} rels=${s.rels}`); summary.X5 = `${code(r)} state=${s.state} accepted=${s.accepted}`;
    if (NF16) { assert.equal(code(r), '409/INVITATION_NOT_OPEN'); assert.equal(s.accepted, false); assert.equal(s.state, 'denied'); assert.equal(s.rels, 0); }
  });
  it('X6 accept gate: the same token is accepted concurrently by another request between check and write', async () => {
    const inv = await create();
    afterInviteGet = async () => { const a = await accept(inv); note(`X6 concurrent accept -> ${code(a)}`); };
    const r = await accept(inv); const s = await state(inv);
    note(`X6 accept -> ${code(r)} db.state=${s.state} v=${s.version} accepted=${s.accepted}`); summary.X6 = `${code(r)} state=${s.state} v=${s.version}`;
    if (NF16) { assert.equal(is409(r), true, r.body); assert.equal(s.state, 'pending_school_approval'); assert.equal(s.version, 2); }
  });

  // ---------- Real concurrency (no hooks) ----------
  it(`C1 lazy-expire race near expiry: ${N2} rounds of approve + accept + lazy-expiring read fired across the expiry instant`, async () => {
    const h: Record<string, number> = {}; let five = 0, relFromExpired = 0, relNotActive = 0, approvedOk = 0, refused = 0, decidedAfterExp = 0; const bad: string[] = [];
    for (let i = 0; i < N2; i++) {
      const inv = await create(); const E = Date.now() + 40; await setExp(inv.id, new Date(E).toISOString());
      const at = (ms: number, f: () => Promise<any>) => sleep(Math.max(0, E + ms - Date.now())).then(f);
      const j = -((i * 3) % 25) + 3; // spread the approve start from 21 ms before to 3 ms after expiry (request latency ~5-15 ms)
      const rs = await Promise.all([at(j, () => decide(inv, 'approve')), at(-j, () => accept(inv)), at(0, () => get('/v1/relationships/pending', RCC)), at(j + 1, () => decide(inv, 'approve', ADMIN2))]);
      for (const r of rs) { h[code(r)] = (h[code(r)] ?? 0) + 1; if (r.statusCode >= 500) { five++; rec5(r); } }
      const s = await state(inv);
      if (rs[0].statusCode === 200 || rs[3].statusCode === 200) approvedOk++; else refused++;
      if (s.rels > 0 && s.state !== 'active') { relNotActive++; bad.push(`#${i} rels=${s.rels} state=${s.state}`); }
      if (s.rels > 0 && s.state === 'expired') relFromExpired++;
      if (s.rels > 1) bad.push(`#${i} duplicate relationships ${s.rels}`);
      if (s.decidedAt && s.expiresAt && Date.parse(s.decidedAt) > Date.parse(s.expiresAt)) decidedAfterExp++;
    }
    note(`C1 rounds=${N2} histogram=${JSON.stringify(h)} 5xx=${five} approved=${approvedOk} refused=${refused} relWithExpiredInvite=${relFromExpired} relWithNonActiveInvite=${relNotActive} decidedAfterExpiresAt=${decidedAfterExp} bad=${JSON.stringify(bad.slice(0, 8))}`);
    summary.C1 = `5xx=${five} relExpired=${relFromExpired} relNotActive=${relNotActive} approved=${approvedOk} refused=${refused}`;
    if (POST) { assert.equal(five, 0); assert.equal(relFromExpired, 0, 'active relationship from an expired invitation'); }
    if (NF16) { assert.equal(relNotActive, 0); assert.deepEqual(bad, []); assert.equal(decidedAfterExp, 0); assert.ok(Object.keys(h).every((k) => /^(200|409)\//.test(k)), JSON.stringify(h)); }
  });
  it(`C2 approve vs deny race (two admins, same expectedVersion): ${N2} rounds`, async () => {
    const h: Record<string, number> = {}; let five = 0, relDenied = 0, both200 = 0; const c2bad: string[] = [];
    for (let i = 0; i < N2; i++) {
      const inv = await create(); const rs = await Promise.all(i % 2 ? [decide(inv, 'approve'), decide(inv, 'deny', ADMIN2)] : [decide(inv, 'deny', ADMIN2), decide(inv, 'approve')]);
      for (const r of rs) { h[code(r)] = (h[code(r)] ?? 0) + 1; if (r.statusCode >= 500) { five++; rec5(r); } }
      if (rs.every((r: any) => r.statusCode === 200)) both200++;
      const s = await state(inv); if (s.rels > 0 && s.state !== 'active') relDenied++;
      if (rs.filter((r: any) => r.statusCode === 200).length !== 1 || !rs.every((r: any) => r.statusCode === 200 || r.statusCode === 409) || s.rels > 1 || (s.state === 'active') !== (s.rels === 1)) c2bad.push(`#${i} ${rs.map(code).join(',')} state=${s.state} rels=${s.rels}`);
    }
    note(`C2 rounds=${N2} histogram=${JSON.stringify(h)} 5xx=${five} both200=${both200} relationshipWithDeniedInvite=${relDenied} bad=${JSON.stringify(c2bad.slice(0, 6))}`);
    summary.C2 = `5xx=${five} both200=${both200} relDenied=${relDenied} bad=${c2bad.length}`;
    if (POST) assert.equal(five, 0);
    // P2-108s: the C2 assertion now counts the NF-16 property (it only checked 5xx in P2-106s).
    if (NF16) { assert.equal(both200, 0, 'approve and deny both 200'); assert.equal(relDenied, 0, 'denied invitation with an active relationship'); assert.deepEqual(c2bad, []); }
  });
  it(`C3 triple approve race (distinct keys): ${N3} rounds x3`, async () => {
    const h: Record<string, number> = {}; let five = 0, dup = 0, multi200 = 0; const c3bad: string[] = [];
    for (let i = 0; i < N3; i++) {
      const inv = await create(); const rs = await Promise.all([decide(inv, 'approve'), decide(inv, 'approve', ADMIN2), decide(inv, 'approve')]);
      for (const r of rs) { h[code(r)] = (h[code(r)] ?? 0) + 1; if (r.statusCode >= 500) { five++; rec5(r); } }
      if (rs.filter((r: any) => r.statusCode === 200).length > 1) multi200++;
      const s = await state(inv); if (s.rels > 1) dup++;
      if (rs.filter((r: any) => r.statusCode === 200).length !== 1 || !rs.every((r: any) => r.statusCode === 200 || r.statusCode === 409) || s.rels !== 1 || s.state !== 'active') c3bad.push(`#${i} ${rs.map(code).join(',')} state=${s.state} rels=${s.rels}`);
    }
    note(`C3 rounds=${N3} histogram=${JSON.stringify(h)} 5xx=${five} rounds-with->1x200=${multi200} rounds-with-duplicate-relationships=${dup} bad=${JSON.stringify(c3bad.slice(0, 6))}`);
    summary.C3 = `5xx=${five} multi200=${multi200} dupRel=${dup} bad=${c3bad.length}`;
    if (POST) assert.equal(five, 0);
    if (NF16) { assert.equal(multi200, 0); assert.equal(dup, 0); assert.deepEqual(c3bad, []); }
  });

  // ---------- NF-13 token at rest ----------
  it('N1 NF-13: idempotency_record.response_body holds the plaintext acceptToken; same-key replay returns it after use', async () => {
    const inv = await create(); const rec = await raw.get(`SELECT actor_id, route, target, key, response_status, response_body FROM idempotency_record WHERE route = 'POST /v1/invitations' AND key = ?`, [inv.key]);
    const bodyText = rec == null ? '' : (typeof rec.response_body === 'string' ? rec.response_body : JSON.stringify(rec.response_body));
    const hashRow = await raw.get(`SELECT accept_token_hash FROM guardian_invitation WHERE id = ?`, [inv.id]);
    const atRest = bodyText.includes(inv.token); const hashMatch = String(hashRow.accept_token_hash) === H(inv.token);
    const otherCols = await raw.all(`SELECT * FROM guardian_invitation WHERE id = ?`, [inv.id]);
    const tokenInInvRow = JSON.stringify(otherCols).includes(inv.token);
    const a = await accept(inv);
    const replay = await post('/v1/invitations', ADMIN, inv.body, inv.key);
    const rj = replay.json(); const replayToken = rj.acceptToken === inv.token;
    const reuse = await accept({ g: inv.g, token: String(rj.acceptToken) });
    const otherAdmin = await post('/v1/invitations', ADMIN2, inv.body, inv.key);
    const otherHasToken = otherAdmin.body.includes(inv.token);
    const purgeCode = (await import('node:fs')).readFileSync(`${R}/src/services/idempotency.ts`, 'utf8');
    note(`N1 record found=${!!rec} actor=${rec?.actor_id === ADMIN} target=school:${rec?.target === IDS.schoolOak} status=${rec?.response_status} plaintextTokenInResponseBody=${atRest} tokenInGuardianInvitationRow=${tokenInInvRow} accept_token_hash=sha256(token):${hashMatch}`);
    note(`N1 accept -> ${code(a)}; same-key same-admin replay -> ${code(replay)} acceptToken-returned-again=${replayToken} replay-marker=${rj.replay ?? 'none'} state=${rj.state} acceptedAt=${rj.acceptedAt}; re-accept with replayed token -> ${code(reuse)}; same key by another admin -> ${code(otherAdmin)} token-leaked-to-other=${otherHasToken}; DELETE/purge in idempotency.ts=${/DELETE/i.test(purgeCode)}`);
    summary.N1 = `atRest=${atRest} replayToken=${replayToken} reuse=${code(reuse)} other=${code(otherAdmin)}`;
    assert.ok(rec); assert.ok(hashMatch); assert.equal(tokenInInvRow, false); assert.equal(otherHasToken, false);
    if (process.env.PROBE_NF13 === 'fixed') { assert.equal(atRest, false); assert.equal(replayToken, false); assert.equal('acceptToken' in rj, false); assert.equal(replay.statusCode, 201); assert.equal(rj.invitationId, inv.id); assert.equal(code(a), '200/ok'); assert.ok(reuse.statusCode >= 400 && reuse.statusCode < 500); } else { assert.equal(atRest, true, 'NF-13 expected to reproduce at b474535'); assert.equal(replayToken, true); }
  });
  it('N2 NF-13 exposure bound: the token alone does not let another guardian accept; accept grants no relationship; approve does not need accept', async () => {
    const inv = await create(); const other = await guardian();
    const stolen = await accept({ g: other, token: inv.token }); const s0 = await state(inv);
    const own = await accept(inv); const s1 = await state(inv);
    const inv2 = await create(); const ap = await decide(inv2, 'approve'); const s2 = await state(inv2);
    note(`N2 token used by a different guardian -> ${code(stolen)} (accepted=${s0.accepted}); invited guardian accept -> ${code(own)} rels after accept=${s1.rels} state=${s1.state}; approve without any accept -> ${code(ap)} rels=${s2.rels}`);
    summary.N2 = `stolen=${code(stolen)} relsAfterAccept=${s1.rels} approveNoAccept=${code(ap)}`;
    assert.equal(code(stolen), '403/INVITATION_NOT_YOURS'); assert.equal(s1.rels, 0);
  });
});
