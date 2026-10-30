/** P2-106s NF-15 (Coordinator id): POST /v1/delegations stores its 201 body (plaintext claimToken) in idempotency_record.response_body;
 * same-key replay returns it. Also re-reads the NF-13 invitation row shape for the P2-105 recheck. Synthetic/local only, not product code.
 * PROBE_DRIVER=sqljs|pglite|pg (pg = throwaway TCP 127.0.0.1:55883 via probe-db). PROBE_FIXED=1 asserts the P2-105/P2-105b fix. */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2112s/services/cloud-api';
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('./probe-db.mts');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const FIXED = process.env.PROBE_FIXED === '1';
const H = (t: string) => createHash('sha256').update(t).digest('hex');
const note = (s: string) => console.log(`PROBE[${DRIVER}${FIXED ? '/fixed' : ''}] ${s}`);
const code = (r: any) => { try { return `${r.statusCode}/${r.json()?.code ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; } };
let db: any, app: any; let day = 0;
const oc = (r: any) => { try { const j = r.json(); return `${r.statusCode}/${j.code ?? j.outcome ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; } };
const bodyText = (v: unknown) => (v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v));
const post = (url: string, actor: string, body: unknown, key = randomUUID()) => app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, key), payload: body as object });
function delBody() { // a window that is open now (school-local date, America/Chicago), so the claim/QR path is exercised end to end
  const now = Date.now(); const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
  day++; return { studentId: IDS.studentJordan, schoolDate: d, windowStart: new Date(now - 3600_000 - day * 1000).toISOString(), windowEnd: new Date(now + 3 * 3600_000).toISOString(), delegateName: `P2-106s Delegate ${day}`, delegateContact: '+15555551066', consentAcknowledged: true }; }
async function allRowsText() { return JSON.stringify(await db.all(`SELECT * FROM idempotency_record`)); }

describe(`P2-106s NF-15 delegation claimToken at rest (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready(); });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('T0 guard', async () => { if (DRIVER === 'pg') { const p = await db.get(`SELECT inet_server_port() AS p, current_database() AS d`); note(`T0 port=${p.p} db=${p.d}`); assert.notEqual(Number(p.p), 5432); assert.ok(!/rideguard_cloud/.test(p.d)); } });

  it('D1 create -> raw idempotency row, claim-table hash, same-key replay, other-actor same key', async () => {
    const key = randomUUID(); const b = delBody(); const r = await post('/v1/delegations', IDS.userOakGuardianAvery, b, key);
    assert.equal(r.statusCode, 201, r.body); const j = r.json(); const tok = String(j.claimToken ?? '');
    note(`D1 create -> ${code(r)} claimToken present=${!!j.claimToken} len=${tok.length} claimExpiresAt=${j.claimExpiresAt}`);
    const rec = await db.get(`SELECT actor_id, route, target, response_status, response_body FROM idempotency_record WHERE route = 'POST /v1/delegations' AND key = ?`, [key]);
    const atRest = tok !== '' && bodyText(rec?.response_body).includes(tok); const anyRow = tok !== '' && (await allRowsText()).includes(tok);
    const claimRow = await db.get(`SELECT * FROM delegation_claim WHERE delegation_id = ?`, [j.delegationId]);
    const claimText = JSON.stringify(claimRow); const hashed = tok !== '' && claimText.includes(H(tok)); const plainInClaim = tok !== '' && claimText.includes(tok);
    note(`D1 idempotency_record found=${!!rec} actor=Avery:${rec?.actor_id === IDS.userOakGuardianAvery} target=school:${rec?.target === IDS.schoolOak} status=${rec?.response_status} plaintextClaimTokenInResponseBody=${atRest} inAnyIdempotencyRow=${anyRow}; delegation_claim stores sha256=${hashed} plaintext=${plainInClaim}`);
    const rp = await post('/v1/delegations', IDS.userOakGuardianAvery, b, key); const rj = rp.json();
    const replayTok = tok !== '' && JSON.stringify(rj).includes(tok);
    note(`D1 same-key replay -> ${code(rp)} sameDelegationId=${rj.delegationId === j.delegationId} claimToken-returned-again=${replayTok} keys=${Object.keys(rj).sort().join(',')}`);
    const other = await post('/v1/delegations', IDS.userOakGuardianCasey, b, key);
    note(`D1 same key + body by another guardian (Casey) -> ${code(other)} token-leaked=${tok !== '' && other.body.includes(tok)}`);
    assert.ok(rec); assert.equal(plainInClaim, false); assert.ok(!(tok !== '' && other.body.includes(tok)));
    if (FIXED) { assert.equal(anyRow, false, 'plaintext claimToken still in idempotency_record'); assert.equal(replayTok, false, 'replay still returns the claimToken'); assert.equal(rp.statusCode < 500, true); }
    else { assert.equal(atRest, true, 'NF-15 expected to reproduce at b474535'); assert.equal(replayTok, true); }
  });

  it('D2 impact: the stored token is a bearer credential for the public claim routes (resolve, approve-access, QR presentation)', async () => {
    const key = randomUUID(); const r = await post('/v1/delegations', IDS.userOakGuardianAvery, delBody(), key); assert.equal(r.statusCode, 201, r.body);
    const rec = await db.get(`SELECT response_body FROM idempotency_record WHERE route = 'POST /v1/delegations' AND key = ?`, [key]);
    let fromDb: string | null = null; try { fromDb = JSON.parse(bodyText(rec?.response_body)).claimToken ?? null; } catch { fromDb = null; }
    const tok = fromDb ?? String(r.json().claimToken);
    const g = await app.inject({ method: 'GET', url: `/v1/claims/${encodeURIComponent(tok)}` });
    const a = await app.inject({ method: 'POST', url: `/v1/claims/${encodeURIComponent(tok)}/approve-access`, payload: {} });
    const p = await app.inject({ method: 'POST', url: `/v1/claims/${encodeURIComponent(tok)}/presentations`, payload: {} });
    note(`D2 token source=${fromDb ? 'idempotency_record (DB read only, no auth)' : 'create response (fixed: not in DB)'}; GET claim -> ${oc(g)}; approve-access -> ${oc(a)}; presentations -> ${oc(p)} hasPresentation=${p.statusCode === 200 && !!p.json().presentation} (no Authorization header on any)`);
    if (!FIXED) { assert.ok(fromDb, 'token readable from idempotency_record'); }
    else { assert.equal(fromDb, null); }
    assert.equal(g.statusCode, 200, g.body);
  });

  it('D3 regression: create -> claim -> approve-access -> QR presentation -> renew works with the token from the create response', async () => {
    const r = await post('/v1/delegations', IDS.userOakGuardianAvery, delBody()); assert.equal(r.statusCode, 201, r.body); const tok = String(r.json().claimToken);
    const g = await app.inject({ method: 'GET', url: `/v1/claims/${encodeURIComponent(tok)}` });
    const a = await app.inject({ method: 'POST', url: `/v1/claims/${encodeURIComponent(tok)}/approve-access`, payload: {} });
    const p1 = await app.inject({ method: 'POST', url: `/v1/claims/${encodeURIComponent(tok)}/presentations`, payload: {} });
    const op = p1.statusCode === 200 ? (p1.json().opaque ?? p1.json().presentation?.opaque ?? p1.json().qrOpaque ?? null) : null;
    const p2 = await app.inject({ method: 'POST', url: `/v1/claims/${encodeURIComponent(tok)}/presentations`, payload: { previousOpaque: op } });
    const bad = await app.inject({ method: 'GET', url: `/v1/claims/${encodeURIComponent('dc_' + 'x'.repeat(40))}` });
    note(`D3 resolve -> ${oc(g)}; approve-access -> ${oc(a)}; presentation -> ${oc(p1)} keys=${p1.statusCode === 200 ? Object.keys(p1.json()).sort().join(',') : '-'}; renew -> ${oc(p2)}; unknown token -> ${oc(bad)} hasPresentation=${bad.statusCode === 200 && !!bad.json().presentation}`);
    for (const x of [g, a, p1]) assert.equal(x.statusCode, 200, x.body); assert.ok(p2.statusCode < 500); assert.ok(!!p1.json().presentation); assert.notEqual(oc(bad), oc(g), 'unknown token must not resolve like a real one'); assert.ok(!(bad.statusCode === 200 && bad.json().presentation));
  });

  it('D4 NF-13 cross-check: no invitation acceptToken / claimToken anywhere in idempotency_record after create+replay of both', async () => {
    const g = randomUUID();
    await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-106s guardian', ?)`, [g, `${g.slice(-12)}@synthetic.invalid`]);
    await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, g, JSON.stringify(['guardian'])]);
    const k1 = randomUUID(); const ib = { guardianUserId: g, studentId: IDS.studentAlice };
    const i1 = await post('/v1/invitations', IDS.userOakAdmin, ib, k1); assert.equal(i1.statusCode, 201, i1.body); const it = String(i1.json().acceptToken ?? '');
    const i2 = await post('/v1/invitations', IDS.userOakAdmin, ib, k1);
    const k2 = randomUUID(); const db2 = delBody(); const d1 = await post('/v1/delegations', IDS.userOakGuardianAvery, db2, k2); const dt = String(d1.json().claimToken ?? '');
    const d2 = await post('/v1/delegations', IDS.userOakGuardianAvery, db2, k2);
    const all = await allRowsText();
    note(`D4 rows=${(await db.all('SELECT key FROM idempotency_record')).length} acceptToken-in-rows=${it !== '' && all.includes(it)} claimToken-in-rows=${dt !== '' && all.includes(dt)} 'inv_'-prefix-in-rows=${/"inv_[A-Za-z0-9_-]{20,}/.test(all)}; invite replay -> ${code(i2)} hasAcceptToken=${'acceptToken' in (i2.json() ?? {})}; delegation replay -> ${code(d2)} hasClaimToken=${'claimToken' in (d2.json() ?? {})}`);
    if (FIXED) { assert.equal(all.includes(it), false); assert.equal(all.includes(dt), false); assert.ok(i2.statusCode < 500 && d2.statusCode < 500); }
  });
});
