/** P2-108s NF-13 (acceptToken) + NF-15 (claimToken) fix recheck (RG Security). Synthetic/local only, not product code.
 * Raw DB scan: every column of every table is serialized and searched for the plaintext token (not only idempotency_record).
 * PROBE_DRIVER=sqljs|pglite|pg (pg = throwaway TCP 127.0.0.1:55883 via probe-db). */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2108s/services/cloud-api';
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('./probe-db.mts');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const H = (t: string) => createHash('sha256').update(t).digest('hex');
const note = (s: string) => console.log(`PROBE[${DRIVER}] ${s}`);
const code = (r: any) => { try { const j = r.json(); return `${r.statusCode}/${j.code ?? j.outcome ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; } };
let db: any, app: any; let day = 0; let tables: string[] = [];
const post = (url: string, actor: string, body: unknown, key = randomUUID()) => app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, key), payload: body as object });
const pub = (method: 'GET' | 'POST', url: string, payload?: object) => app.inject({ method, url, ...(payload ? { payload } : {}) });
function delBody() { const now = Date.now(); const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
  day++; return { studentId: IDS.studentJordan, schoolDate: d, windowStart: new Date(now - 3600_000 - day * 1000).toISOString(), windowEnd: new Date(now + 3 * 3600_000).toISOString(), delegateName: `P2-108s Delegate ${day}`, delegateContact: '+15555551086', consentAcknowledged: true }; }
async function guardian() { const g = randomUUID();
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-108s guardian', ?)`, [g, `${g.slice(-12)}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, g, JSON.stringify(['guardian'])]); return g; }
/** Every table, every column: returns the tables whose serialized rows contain the needle. */
async function scanAll(needle: string): Promise<string[]> {
  const hits: string[] = [];
  for (const t of tables) { const rows = await db.all(`SELECT * FROM ${t}`); if (JSON.stringify(rows).includes(needle)) hits.push(t); }
  return hits;
}
const bodyText = (v: unknown) => (v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v));

describe(`P2-108s NF-13/NF-15 fix recheck (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready();
    tables = DRIVER === 'sqljs'
      ? (await db.all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)).map((r: any) => r.name)
      : (await db.all(`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'`)).map((r: any) => r.name);
    note(`tables scanned=${tables.length} includes idempotency_record=${tables.includes('idempotency_record')} audit_event=${tables.includes('audit_event')}`); });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('T0 guard', async () => { if (DRIVER === 'pg') { const p = await db.get(`SELECT inet_server_port() AS p, current_database() AS d`); note(`T0 port=${p.p} db=${p.d}`); assert.notEqual(Number(p.p), 5432); assert.ok(!/rideguard_cloud/.test(p.d)); } assert.ok(tables.length > 10); });

  it('I1 NF-13: create -> no plaintext acceptToken in any table; same-key replay safe; accept works with the original token; re-accept refused', async () => {
    const g = await guardian(); const key = randomUUID(); const b = { guardianUserId: g, studentId: IDS.studentAlice, note: 'P2-108s' };
    const r = await post('/v1/invitations', IDS.userOakAdmin, b, key); assert.equal(r.statusCode, 201, r.body); const j = r.json(); const tok = String(j.acceptToken ?? '');
    const hits = await scanAll(tok); const hashRow = await db.get(`SELECT accept_token_hash FROM guardian_invitation WHERE id = ?`, [j.invitationId]);
    const rec = await db.get(`SELECT response_status, response_body FROM idempotency_record WHERE route = 'POST /v1/invitations' AND key = ?`, [key]);
    const rp = await post('/v1/invitations', IDS.userOakAdmin, b, key); const rj = rp.json();
    const other = await post('/v1/invitations', IDS.userOakGuardianCasey, b, key);
    const a = await post('/v1/invitations/accept', g, { token: tok }); const a2 = await post('/v1/invitations/accept', g, { token: tok });
    const hitsAfter = await scanAll(tok);
    note(`I1 create -> ${code(r)} tokenLen=${tok.length}; tablesContainingPlaintext=${JSON.stringify(hits)} afterAcceptAndReplay=${JSON.stringify(hitsAfter)}; accept_token_hash=sha256:${String(hashRow?.accept_token_hash) === H(tok)}; idempotency row status=${rec?.response_status} bodyKeys=${Object.keys(JSON.parse(bodyText(rec?.response_body) || '{}')).sort().join(',')}`);
    note(`I1 replay -> ${code(rp)} sameInvitation=${rj.invitationId === j.invitationId} hasAcceptToken=${'acceptToken' in rj} keys=${Object.keys(rj).sort().join(',')}; same key by guardian Casey -> ${code(other)} leak=${other.body.includes(tok)}; accept(original token) -> ${code(a)} state=${a.json().state}; re-accept -> ${code(a2)}`);
    assert.ok(tok.length > 16); assert.deepEqual(hits, []); assert.deepEqual(hitsAfter, []); assert.equal(String(hashRow.accept_token_hash), H(tok));
    assert.equal(rp.statusCode, 201); assert.equal(rj.invitationId, j.invitationId); assert.equal('acceptToken' in rj, false); assert.equal(rp.body.includes(tok), false);
    assert.ok(other.statusCode >= 400 && other.statusCode < 500); assert.equal(other.body.includes(tok), false);
    assert.equal(a.statusCode, 200, a.body); assert.equal(a.json().state, 'pending_school_approval'); assert.equal(code(a2), '409/INVITATION_TOKEN_CONSUMED');
  });

  it('I2 NF-13 regression: invite -> accept -> approve -> active relationship; second invite for the pair 409', async () => {
    const g = await guardian(); const r = await post('/v1/invitations', IDS.userOakAdmin, { guardianUserId: g, studentId: IDS.studentAlice }); const j = r.json();
    const a = await post('/v1/invitations/accept', g, { token: j.acceptToken }); const ap = await post(`/v1/invitations/${j.invitationId}/approve`, IDS.userOakAdmin, { expectedVersion: a.json().version });
    const rels = await db.all(`SELECT id FROM guardian_student_relationship WHERE guardian_user_id = ? AND effective_to IS NULL`, [g]);
    const again = await post('/v1/invitations', IDS.userOakAdmin, { guardianUserId: g, studentId: IDS.studentAlice });
    note(`I2 create ${code(r)} accept ${code(a)} approve ${code(ap)} state=${ap.json().state} activeRels=${rels.length}; re-invite ${code(again)}`);
    assert.equal(ap.statusCode, 200, ap.body); assert.equal(rels.length, 1); assert.equal(code(again), '409/RELATIONSHIP_EXISTS');
  });

  it('D1 NF-15: create -> no plaintext claimToken in any table; delegation_claim keeps sha256; same-key replay safe; other actor gets no token', async () => {
    const key = randomUUID(); const b = delBody(); const r = await post('/v1/delegations', IDS.userOakGuardianAvery, b, key); assert.equal(r.statusCode, 201, r.body);
    const j = r.json(); const tok = String(j.claimToken ?? ''); const hits = await scanAll(tok);
    const claim = await db.get(`SELECT * FROM delegation_claim WHERE delegation_id = ?`, [j.delegationId]);
    const rec = await db.get(`SELECT response_body FROM idempotency_record WHERE route = 'POST /v1/delegations' AND key = ?`, [key]);
    const rp = await post('/v1/delegations', IDS.userOakGuardianAvery, b, key); const rj = rp.json();
    const other = await post('/v1/delegations', IDS.userOakGuardianCasey, b, key);
    const hitsAfter = await scanAll(tok);
    note(`D1 create -> ${code(r)} tokenLen=${tok.length} claimExpiresAt=${j.claimExpiresAt}; tablesContainingPlaintext=${JSON.stringify(hits)} afterReplay=${JSON.stringify(hitsAfter)}; delegation_claim sha256=${JSON.stringify(claim).includes(H(tok))}; idempotency bodyKeys=${Object.keys(JSON.parse(bodyText(rec?.response_body) || '{}')).sort().join(',')}`);
    note(`D1 replay -> ${code(rp)} sameDelegation=${rj.delegationId === j.delegationId} hasClaimToken=${'claimToken' in rj} keys=${Object.keys(rj).sort().join(',')}; same key by Casey -> ${code(other)} leak=${other.body.includes(tok)}`);
    assert.ok(tok.length > 16); assert.deepEqual(hits, []); assert.deepEqual(hitsAfter, []); assert.ok(JSON.stringify(claim).includes(H(tok)));
    assert.equal(rp.statusCode, 201); assert.equal(rj.delegationId, j.delegationId); assert.equal('claimToken' in rj, false); assert.equal(rp.body.includes(tok), false);
    assert.ok(other.statusCode >= 400 && other.statusCode < 500); assert.equal(other.body.includes(tok), false);
  });

  it('D2 NF-15 bearer-from-DB: no value readable from idempotency_record / delegation_claim works on resolve, approve-access, presentation', async () => {
    const key = randomUUID(); const r = await post('/v1/delegations', IDS.userOakGuardianAvery, delBody(), key); assert.equal(r.statusCode, 201, r.body); const tok = String(r.json().claimToken);
    const rec = await db.get(`SELECT * FROM idempotency_record WHERE route = 'POST /v1/delegations' AND key = ?`, [key]);
    const claim = await db.get(`SELECT * FROM delegation_claim WHERE delegation_id = ?`, [r.json().delegationId]);
    const cand = new Set<string>(); const walk = (v: unknown) => { if (v == null) return; if (typeof v === 'string') { if (v.length >= 12) cand.add(v); try { walk(JSON.parse(v)); } catch { /* not JSON */ } } else if (v instanceof Date) return; else if (typeof v === 'object') for (const x of Object.values(v as object)) walk(x); };
    walk(rec); walk(claim); cand.delete(tok);
    let usable = 0; const seen: Record<string, number> = {};
    for (const c of cand) { const e = encodeURIComponent(c);
      const g = await pub('GET', `/v1/claims/${e}`); const a = await pub('POST', `/v1/claims/${e}/approve-access`, {}); const p = await pub('POST', `/v1/claims/${e}/presentations`, {});
      for (const x of [g, a, p]) seen[code(x)] = (seen[code(x)] ?? 0) + 1;
      if ([g, a, p].some((x) => x.statusCode === 200 && (x.json().outcome === 'eligible' || !!x.json().presentation))) usable++; }
    note(`D2 candidates from DB (all string values >=12 chars in the idempotency row + delegation_claim, incl. token_hash)=${cand.size} usableAsBearer=${usable} outcomes=${JSON.stringify(seen)} realTokenInCandidates=${cand.has(tok)}`);
    assert.ok(cand.size > 3); assert.equal(usable, 0);
  });

  it('D3 NF-15 regression: legitimate claim -> approve-access -> QR presentation -> renew (both renew routes) with the create-response token', async () => {
    const r = await post('/v1/delegations', IDS.userOakGuardianAvery, delBody()); assert.equal(r.statusCode, 201, r.body); const e = encodeURIComponent(String(r.json().claimToken));
    const g = await pub('GET', `/v1/claims/${e}`); const pre = await pub('POST', `/v1/claims/${e}/presentations`, {});
    const a = await pub('POST', `/v1/claims/${e}/approve-access`, {}); const p1 = await pub('POST', `/v1/claims/${e}/presentations`, {});
    const op = p1.json().presentation?.opaqueToken ?? null;
    const p2 = await pub('POST', `/v1/claims/${e}/presentations`, { previousOpaque: op }); const p3 = await pub('POST', `/v1/claims/${e}/presentations/renew`, { previousOpaque: p2.json().presentation?.opaqueToken ?? null });
    const unk = await pub('GET', `/v1/claims/${encodeURIComponent('dc_' + 'x'.repeat(40))}`);
    note(`D3 resolve ${code(g)}; presentation before approve-access ${code(pre)}; approve-access ${code(a)}; presentation ${code(p1)} hasQR=${!!op} keyVersion=${p1.json().presentation?.keyVersion}; renew(presentations) ${code(p2)} kv=${p2.json().presentation?.keyVersion}; renew(/renew) ${code(p3)} kv=${p3.json().presentation?.keyVersion}; unknown token ${code(unk)}`);
    for (const x of [g, a, p1, p2, p3]) assert.equal(x.statusCode, 200, x.body);
    assert.equal(g.json().outcome, 'eligible'); assert.ok(op); assert.ok(p3.json().presentation?.opaqueToken && p3.json().presentation.opaqueToken !== op);
    assert.equal(code(pre), '403/ACCESS_NOT_APPROVED'); assert.notEqual(unk.json().outcome, 'eligible');
  });

  it('L1 legacy-row cleanup: dry-run changes nothing; apply removes only the token key; re-run matches 0; claim still works', async () => {
    const { stripInvitationAcceptTokens } = await import(`${R}/src/db/cleanup/stripInvitationAcceptTokens.ts`);
    const { stripDelegationClaimTokens } = await import(`${R}/src/db/cleanup/stripDelegationClaimTokens.ts`);
    const g = await guardian(); const ki = randomUUID(); const ri = await post('/v1/invitations', IDS.userOakAdmin, { guardianUserId: g, studentId: IDS.studentAlice }, ki); const it = String(ri.json().acceptToken);
    const kd = randomUUID(); const rd = await post('/v1/delegations', IDS.userOakGuardianAvery, delBody(), kd); const dt = String(rd.json().claimToken);
    // Simulate a pre-fix row: put the plaintext token back into the stored body (synthetic DB only).
    const setTok = async (k: string, field: string, v: string) => DRIVER === 'sqljs'
      ? db.run(`UPDATE idempotency_record SET response_body = json_set(response_body, '$.${field}', ?) WHERE key = ?`, [v, k])
      : db.run(`UPDATE idempotency_record SET response_body = response_body || jsonb_build_object('${field}', ?::text) WHERE key = ?`, [v, k]);
    await setTok(ki, 'acceptToken', it); await setTok(kd, 'claimToken', dt);
    const before = JSON.stringify(await db.all(`SELECT key, route, response_status, response_body FROM idempotency_record ORDER BY key`));
    const dry1 = await stripInvitationAcceptTokens(db, { dryRun: true }); const dry2 = await stripDelegationClaimTokens(db, { dryRun: true });
    const afterDry = JSON.stringify(await db.all(`SELECT key, route, response_status, response_body FROM idempotency_record ORDER BY key`));
    const ap1 = await stripInvitationAcceptTokens(db, { dryRun: false }); const ap2 = await stripDelegationClaimTokens(db, { dryRun: false });
    const re1 = await stripInvitationAcceptTokens(db, { dryRun: false }); const re2 = await stripDelegationClaimTokens(db, { dryRun: false });
    const hits = [...(await scanAll(it)), ...(await scanAll(dt))];
    const bi = JSON.parse(bodyText((await db.get(`SELECT response_body FROM idempotency_record WHERE key = ?`, [ki])).response_body));
    const bd = JSON.parse(bodyText((await db.get(`SELECT response_body FROM idempotency_record WHERE key = ?`, [kd])).response_body));
    const c = await pub('GET', `/v1/claims/${encodeURIComponent(dt)}`);
    note(`L1 seededLegacyTokens=${before.includes(it) && before.includes(dt)}; dry-run inv=${JSON.stringify(dry1)} del=${JSON.stringify(dry2)} unchanged=${afterDry === before}; apply inv=${JSON.stringify(ap1)} del=${JSON.stringify(ap2)}; re-run inv=${re1.matched}/${re1.updated} del=${re2.matched}/${re2.updated}; tokens left in DB tables=${JSON.stringify(hits)}; inv body keeps invitationId=${bi.invitationId === ri.json().invitationId} del body keeps delegationId+claimExpiresAt=${bd.delegationId === rd.json().delegationId && !!bd.claimExpiresAt}; claim after cleanup ${code(c)}`);
    assert.ok(before.includes(it) && before.includes(dt)); assert.equal(afterDry, before); assert.ok(dry1.matched >= 1 && dry1.updated === 0 && dry2.matched >= 1 && dry2.updated === 0);
    assert.equal(ap1.updated, ap1.matched); assert.equal(ap2.updated, ap2.matched); assert.equal(re1.matched + re2.matched, 0); assert.deepEqual(hits, []);
    assert.equal(bi.invitationId, ri.json().invitationId); assert.equal(bd.delegationId, rd.json().delegationId); assert.equal(c.json().outcome, 'eligible');
  });
});
