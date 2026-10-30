/** P2-108s phase 2 (RG Security): independent probe of same-key concurrent POST /v1/delegations (Backend P2-110).
 * Synthetic/local only, no product code. PROBE_ROOT = cloud-api dir under test (66775d3 by default; d8a7a17 = pre-fix control).
 * PROBE_MODE=post asserts the fixed invariants; PROBE_MODE=pre only records (defect expected).
 * Real concurrent app.inject calls (no hooks) for the races; a DbClient proxy only for the forced mid-transaction failures (F*). */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2108s-66775d3/services/cloud-api';
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('../probe-db.mts');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const POST = (process.env.PROBE_MODE ?? 'post') === 'post';
const N2 = Number(process.env.PROBE_N2 ?? (DRIVER === 'pg' ? 24 : 6));
const N3 = Number(process.env.PROBE_N3 ?? (DRIVER === 'pg' ? 12 : 4));
const H = (t: string) => createHash('sha256').update(t).digest('hex');
const note = (s: string) => console.log(`PROBE[${DRIVER}/${POST ? 'post' : 'pre'}] ${s}`);
const code = (r: any) => { try { const j = r.json(); return `${r.statusCode}/${j.code ?? (r.statusCode === 201 ? (j.claimToken ? 'token' : 'replay') : 'ok')}`; } catch { return `${r.statusCode}/non-json`; } };
const AVERY = IDS.userOakGuardianAvery;
let raw: any, app: any; let n = 0; let ipN = 0; let failOn: RegExp | null = null;
const summary: Record<string, string> = {}; const fiveBodies: string[] = [];
const post = (body: unknown, key: string) => app.inject({ method: 'POST', url: '/v1/delegations', headers: authHeaders(AVERY, IDS.schoolOak, key), payload: body as object });
const pub = (method: 'GET' | 'POST', url: string, payload?: object) => app.inject({ method, url, remoteAddress: `10.77.${(ipN >> 8) & 255}.${ipN++ & 255}`, ...(payload ? { payload } : {}) });
function body(tag: string) { n++; const now = Date.now(); const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
  return { studentId: IDS.studentJordan, schoolDate: d, windowStart: new Date(now - 3600_000).toISOString(), windowEnd: new Date(now + 3 * 3600_000).toISOString(), delegateName: `P2-108s ${tag} ${n} ${randomUUID().slice(0, 8)}`, delegateContact: '+15555551108', consentAcknowledged: true }; }
const cnt = async (sql: string, p: unknown[] = []) => Number((await raw.get(sql, p))?.c ?? 0);
async function rows(name: string, key: string) {
  const dels = await raw.all(`SELECT id FROM delegation WHERE delegate_name = ?`, [name]);
  const ids = dels.map((d: any) => String(d.id));
  let claims = 0; for (const id of ids) claims += await cnt(`SELECT COUNT(*) AS c FROM delegation_claim WHERE delegation_id = ?`, [id]);
  const recs = await raw.all(`SELECT response_status, response_body FROM idempotency_record WHERE route = 'POST /v1/delegations' AND key = ?`, [key]);
  return { ids, dels: ids.length, claims, recs };
}
const orphanClaims = () => cnt(`SELECT COUNT(*) AS c FROM delegation_claim c WHERE NOT EXISTS (SELECT 1 FROM delegation d WHERE d.id = c.delegation_id)`);
const delegationsWithoutClaim = () => cnt(`SELECT COUNT(*) AS c FROM delegation d WHERE d.delegate_name LIKE 'P2-108s %' AND NOT EXISTS (SELECT 1 FROM delegation_claim c WHERE c.delegation_id = d.id)`);
const txt = (v: unknown) => (v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v));

type Tally = { rounds: number; hist: Record<string, number>; five: number; multi201tok: number; zero201tok: number; badLoser: number; dupDel: number; claimMismatch: number; recBad: number; tokenInLoser: number; tokenInRecord: number; winnerTokOk: number; winnerTokChecked: number; bad: string[] };
const tally = (): Tally => ({ rounds: 0, hist: {}, five: 0, multi201tok: 0, zero201tok: 0, badLoser: 0, dupDel: 0, claimMismatch: 0, recBad: 0, tokenInLoser: 0, tokenInRecord: 0, winnerTokOk: 0, winnerTokChecked: 0, bad: [] });

/** One same-key round: k concurrent creates with the same key and the same body. */
async function sameKeyRound(T: Tally, k: number, tag: string, checkTok: boolean) {
  const b = body(tag); const key = randomUUID();
  const rs = await Promise.all(Array.from({ length: k }, () => post(b, key)));
  T.rounds++; const codes = rs.map(code); for (const c of codes) T.hist[c] = (T.hist[c] ?? 0) + 1;
  for (const r of rs) if (r.statusCode >= 500) { T.five++; if (fiveBodies.length < 3) fiveBodies.push(String(r.body).slice(0, 240)); }
  const winners = rs.filter((r) => r.statusCode === 201 && r.json().claimToken);
  const tok = winners[0] ? String(winners[0].json().claimToken) : '';
  const wid = winners[0] ? String(winners[0].json().delegationId) : '';
  let bad = false;
  if (winners.length > 1) { T.multi201tok++; bad = true; } if (winners.length === 0) { T.zero201tok++; bad = true; }
  for (const r of rs) { if (winners[0] && r === winners[0]) continue;
    const ok = (r.statusCode === 201 && !('claimToken' in r.json()) && r.json().delegationId === wid) || code(r) === '409/IDEMPOTENCY_KEY_REUSE';
    if (!ok) { T.badLoser++; bad = true; } if (tok && r.body.includes(tok)) { T.tokenInLoser++; bad = true; } }
  const s = await rows(b.delegateName, key);
  if (s.dels !== 1) { T.dupDel++; bad = true; } if (s.claims !== s.dels) { T.claimMismatch++; bad = true; }
  if (s.recs.length !== 1 || Number(s.recs[0]?.response_status) !== 201 || (wid && JSON.parse(txt(s.recs[0]?.response_body) || '{}').delegationId !== wid)) { T.recBad++; bad = true; }
  if (tok && s.recs.some((x: any) => txt(x.response_body).includes(tok))) { T.tokenInRecord++; bad = true; }
  if (checkTok && tok) { T.winnerTokChecked++; const g = await pub('GET', `/v1/claims/${encodeURIComponent(tok)}`); if (g.statusCode === 200 && g.json().outcome === 'eligible') T.winnerTokOk++; else bad = true; }
  if (bad && T.bad.length < 6) T.bad.push(`${codes.join('|')} dels=${s.dels} claims=${s.claims} recs=${s.recs.length}`);
}
const fmt = (T: Tally) => `rounds=${T.rounds} histogram=${JSON.stringify(T.hist)} 5xx=${T.five} rounds>1tokened201=${T.multi201tok} rounds0tokened201=${T.zero201tok} badLosers=${T.badLoser} dupDelegations=${T.dupDel} claim!=delegation=${T.claimMismatch} idemRecordBad=${T.recBad} tokenInLoser=${T.tokenInLoser} tokenInRecord=${T.tokenInRecord} winnerToken200=${T.winnerTokOk}/${T.winnerTokChecked} bad=${JSON.stringify(T.bad)}`;
const clean = (T: Tally) => T.five + T.multi201tok + T.zero201tok + T.badLoser + T.dupDel + T.claimMismatch + T.recBad + T.tokenInLoser + T.tokenInRecord === 0 && T.winnerTokOk === T.winnerTokChecked;

describe(`P2-108s P2-110 same-key createDelegation (${DRIVER}) N2=${N2} N3=${N3}`, { concurrency: 1 }, () => {
  before(async () => {
    raw = await openProbeDb(R, DRIVER, seedSyntheticFixture);
    const db = new Proxy(raw, { get(t, p, rc) {
      if (p === 'run') return async (sql: string, params?: unknown[]) => { if (failOn && failOn.test(sql)) { failOn = null; throw new Error('P2-108s forced failure'); } return t.run(sql, params); };
      const v = Reflect.get(t, p, rc); return typeof v === 'function' ? v.bind(t) : v; } });
    app = await buildApp(db); await app.ready();
  });
  after(async () => { await app?.close(); await raw?.close(); await probeDrop(); note(`SUMMARY ${JSON.stringify(summary)}`); note(`5xx bodies (first 3): ${JSON.stringify(fiveBodies)}`); });

  it('T0 guard', async () => { if (DRIVER === 'pg') { const p = await raw.get(`SELECT inet_server_port() AS p, current_database() AS d`); note(`T0 port=${p.p} db=${p.d}`); assert.notEqual(Number(p.p), 5432); assert.ok(!/rideguard_cloud/.test(p.d)); } });

  for (const [k, N, id] of [[2, N2, 'S2'], [3, N3, 'S3']] as const) {
    it(`${id} same key + same body x${k}, ${N} rounds: one tokened 201, losers tokenless replay or 409 REUSE, one delegation + one claim + one record`, async () => {
      const T = tally(); for (let i = 0; i < N; i++) await sameKeyRound(T, k, id, i < 4);
      const oc = await orphanClaims(); const dwc = await delegationsWithoutClaim();
      note(`${id} ${fmt(T)} orphanClaims=${oc} delegationsWithoutClaim=${dwc}`); summary[id] = `5xx=${T.five} dup=${T.dupDel} badLosers=${T.badLoser} tokLeak=${T.tokenInLoser + T.tokenInRecord} orphan=${oc}/${dwc} clean=${clean(T)}`;
      if (POST) { assert.ok(clean(T), fmt(T)); assert.equal(oc, 0); assert.equal(dwc, 0); }
    });
  }

  it(`K different keys, same content x2, ${N2} rounds: two 201s each with its own token, two delegations, two claims, no 5xx`, async () => {
    let five = 0, bad = 0; const hist: Record<string, number> = {};
    for (let i = 0; i < N2; i++) { const b = body('K'); const rs = await Promise.all([post(b, randomUUID()), post(b, randomUUID())]);
      for (const r of rs) { hist[code(r)] = (hist[code(r)] ?? 0) + 1; if (r.statusCode >= 500) five++; }
      const toks = rs.map((r) => (r.statusCode === 201 ? r.json().claimToken : null)); const s = await rows(b.delegateName, 'none');
      if (!(toks[0] && toks[1] && toks[0] !== toks[1] && s.dels === 2 && s.claims === 2)) bad++; }
    note(`K ${N2} rounds histogram=${JSON.stringify(hist)} 5xx=${five} bad=${bad}`); summary.K = `5xx=${five} bad=${bad}`;
    if (POST) { assert.equal(five, 0); assert.equal(bad, 0); }
  });

  it(`B same key, different body: sequential -> 409 IDEMPOTENCY_KEY_REUSE; concurrent A||B ${N2} rounds -> one 201, other 409 REUSE, one delegation`, async () => {
    const key = randomUUID(); const a = body('B'); const r1 = await post(a, key); const r2 = await post({ ...a, delegateName: a.delegateName + ' changed' }, key);
    note(`B sequential first ${code(r1)} second(different body) ${code(r2)} leak=${r1.json().claimToken ? r2.body.includes(r1.json().claimToken) : 'n/a'}`);
    let five = 0, bad = 0; const hist: Record<string, number> = {};
    for (let i = 0; i < N2; i++) { const k = randomUUID(); const x = body('BC'); const y = { ...x, delegateName: x.delegateName + ' alt' };
      const rs = await Promise.all([post(x, k), post(y, k)]); const cs = rs.map(code); for (const c of cs) hist[c] = (hist[c] ?? 0) + 1; five += rs.filter((r) => r.statusCode >= 500).length;
      const n201 = rs.filter((r) => r.statusCode === 201 && r.json().claimToken).length; const nre = cs.filter((c) => c === '409/IDEMPOTENCY_KEY_REUSE' || c.startsWith('422/')).length;
      const d = (await rows(x.delegateName, k)).dels + (await rows(y.delegateName, k)).dels;
      if (!(n201 === 1 && nre === 1 && d === 1)) bad++; }
    note(`B concurrent ${N2} rounds histogram=${JSON.stringify(hist)} 5xx=${five} bad=${bad}`); summary.B = `seq=${code(r2)} concurrent5xx=${five} bad=${bad}`;
    if (POST) { assert.equal(r1.statusCode, 201); assert.ok(r2.statusCode === 409 || r2.statusCode === 422, r2.body); assert.equal(five, 0); assert.equal(bad, 0); }
  });

  for (const [id, re] of [['F1 claim insert', /INSERT INTO delegation_claim/], ['F2 idempotency insert', /INSERT INTO idempotency_record/]] as const) {
    it(`${id} fails mid-transaction -> nothing persists; same-key retry -> one tokened 201`, async () => {
      const b = body('F'); const key = randomUUID(); failOn = re as RegExp; const r = await post(b, key); const armed = failOn === null; failOn = null;
      const s = await rows(b.delegateName, key); const retry = await post(b, key); const s2 = await rows(b.delegateName, key);
      const tok = retry.statusCode === 201 ? String(retry.json().claimToken ?? '') : '';
      note(`${id} forced=${armed} -> ${code(r)}; after failure dels=${s.dels} claims=${s.claims} recs=${s.recs.length}; retry same key -> ${code(retry)} tokened=${!!tok} dels=${s2.dels} claims=${s2.claims} recs=${s2.recs.length}`);
      summary[id] = `fail=${code(r)} leftover=${s.dels}/${s.claims}/${s.recs.length} retry=${code(retry)} after=${s2.dels}/${s2.claims}/${s2.recs.length}`;
      if (POST) { assert.ok(armed); assert.ok(r.statusCode >= 500); assert.equal(s.dels, 0); assert.equal(s.claims, 0); assert.equal(s.recs.length, 0);
        assert.equal(retry.statusCode, 201); assert.ok(tok); assert.equal(s2.dels, 1); assert.equal(s2.claims, 1); assert.equal(s2.recs.length, 1); }
    });
  }

  it('D token hygiene: no plaintext token anywhere in DB after races; DB-derived strings are not bearers; winner token full flow works', async () => {
    const b = body('D'); const key = randomUUID(); const rs = await Promise.all([post(b, key), post(b, key), post(b, key)]);
    const w = rs.find((r) => r.statusCode === 201 && r.json().claimToken); assert.ok(w, rs.map(code).join('|')); const tok = String(w!.json().claimToken); const did = String(w!.json().delegationId);
    const tables = DRIVER === 'sqljs' ? (await raw.all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)).map((r: any) => r.name)
      : (await raw.all(`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'`)).map((r: any) => r.name);
    const hits: string[] = []; for (const t of tables) if (JSON.stringify(await raw.all(`SELECT * FROM ${t}`)).includes(tok)) hits.push(t);
    const rec = await raw.get(`SELECT * FROM idempotency_record WHERE key = ?`, [key]); const claim = await raw.get(`SELECT * FROM delegation_claim WHERE delegation_id = ?`, [did]);
    const cands = new Set<string>(); const walk = (v: unknown) => { if (typeof v === 'string') { if (v.length >= 12) cands.add(v); try { walk(JSON.parse(v)); } catch {} } else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    walk(rec); walk(claim); cands.add(H(tok));
    let usable = 0; const seen: string[] = []; const outc: Record<string, number> = {}; cands.delete(tok);
    for (const c of cands) { const e = encodeURIComponent(c); const g = await pub('GET', `/v1/claims/${e}`); const a = await pub('POST', `/v1/claims/${e}/approve-access`, {}); const p = await pub('POST', `/v1/claims/${e}/presentations`, {});
      for (const x of [g, a, p]) outc[code(x) + '/' + (x.statusCode === 200 ? String(x.json().outcome ?? (x.json().presentation ? 'presentation' : '-')) : '-')] = (outc[code(x) + '/' + (x.statusCode === 200 ? String(x.json().outcome ?? (x.json().presentation ? 'presentation' : '-')) : '-')] ?? 0) + 1;
      if ([g, a, p].some((x) => x.statusCode === 200 && (x.json().outcome === 'eligible' || !!x.json().presentation))) { usable++; seen.push(c.slice(0, 6)); } }
    const e = encodeURIComponent(tok); const g = await pub('GET', `/v1/claims/${e}`); const a = await pub('POST', `/v1/claims/${e}/approve-access`, {}); const p = await pub('POST', `/v1/claims/${e}/presentations`, {});
    note(`D race ${rs.map(code).join('|')}; tables containing plaintext=${JSON.stringify(hits)}; DB-derived candidates=${cands.size} usable=${usable} ${JSON.stringify(seen)} outcomes=${JSON.stringify(outc)} realTokenInCandidates=${cands.has(tok)}; winner token resolve ${code(g)} outcome=${g.json().outcome} approve-access ${code(a)} presentation ${code(p)} hasQR=${!!p.json().presentation?.opaqueToken}`);
    summary.D = `plaintextTables=${hits.length} dbBearersUsable=${usable}/${cands.size} winner=${code(g)},${code(a)},${code(p)}`;
    if (POST) { assert.deepEqual(hits, []); assert.equal(usable, 0); assert.equal(g.statusCode, 200); assert.equal(g.json().outcome, 'eligible'); assert.equal(a.statusCode, 200); assert.equal(p.statusCode, 200); }
  });
});
