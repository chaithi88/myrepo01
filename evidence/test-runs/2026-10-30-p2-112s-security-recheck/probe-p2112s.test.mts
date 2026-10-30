/** P2-112s: independent recheck of Backend P2-112b (b2e01c1f): NF-17 remaining cases, OBS-7/OBS-8 neutral wrong-visit refusals,
 * visitId format (422 before any domain read) and upper-case UUID handling. FAIL LOUD: every expectation is an assert.
 * PROBE_MODE=post (b2e01c1f: fix must hold) | pre (negative control efce4fd: the P2-111s gaps must reproduce).
 * Helpers ported from probe-p2111s-nf17 (P2-111s). Synthetic/local only, no product code.
 * PROBE_DRIVER=sqljs|pglite|pg (pg = throwaway TCP 127.0.0.1:55883 via ./probe-db.mts; refuses 5432, demo ports, rideguard_cloud). */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2112s/services/cloud-api';
const { seedSyntheticFixture, SEED_SCHOOL_DATE } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('./probe-db.mts');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const H = (t: string) => createHash('sha256').update(t).digest('hex');
let db: any, app: any;
const ENH = () => IDS.sessionOakEnhanced;
const A = IDS.studentJordan; const B = IDS.studentBob; const C = IDS.studentCarol; // A,B Oak; C Pine
const RCC = IDS.userOakRcc; const VER = IDS.userOakVerifier;
const note = (s: string) => console.log(`PROBE[${DRIVER}] ${s}`);
const code = (r: any) => { try { return `${r.statusCode}/${r.json()?.code ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; } };
const ok = (r: any) => r.statusCode === 200;
const ok_ = ok;
const cm = (r: any) => { try { const j = r.json(); return `${r.statusCode}/${j.code ?? 'ok'}(${String(j.message ?? '').replace(/[0-9a-f-]{36}/g, '<id>')})`; } catch { return code(r); } };
const permsCol = () => (DRIVER === 'sqljs' ? 'permissions_json' : 'permissions');
const permVal = (p: string[]) => (DRIVER === 'sqljs' ? JSON.stringify(p) : p);
const post = (url: string, actor: string, body: object, school = IDS.schoolOak) => app.inject({ method: 'POST', url, headers: authHeaders(actor, school, randomUUID()), payload: body });
async function roleUser(roles: string[], school = IDS.schoolOak) {
  const id = randomUUID();
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-108s role', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, school, id, JSON.stringify(roles)]);
  return id;
}
async function guardian(student = A, school = IDS.schoolOak) {
  const id = randomUUID();
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-108s guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
    VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`, [randomUUID(), IDS.tenant, school, id, student, permVal(['view_today', 'create_delegation', 'request_plan_change'])]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, school, id, JSON.stringify(['guardian'])]);
  return id;
}
let lanes = 0;
async function session(school = IDS.schoolOak, date = SEED_SCHOOL_DATE) {
  const id = randomUUID(); const lane = `LQ8${lanes++}`;
  await db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, 'ENHANCED_SECURITY', 1, 'active', 1)`, [id, IDS.tenant, school, date]);
  await db.run(`INSERT INTO lane (id, school_id, session_id, capacity) VALUES (?, ?, ?, 6)`, [lane, school, id]);
  return id;
}
async function visit(students: string[], sessionId = ENH(), school = IDS.schoolOak) {
  const id = randomUUID();
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [id, IDS.tenant, school, sessionId]);
  for (const s of students) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, s]);
  return id;
}
/** Fresh unreleased dismissal for (session, student) bound to visitId (parks released rows, deletes other unreleased rows). */
async function dismissal(student: string, visitId: string | null, sessionId = ENH(), school = IDS.schoolOak) {
  const bound = await db.all(`SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ? AND release_commit_id IS NOT NULL`, [sessionId, student]);
  for (const b of bound) await db.run(`UPDATE student_dismissal SET session_id = ? WHERE id = ?`, [await session(school, '2031-01-01'), b.id]);
  await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ? AND release_commit_id IS NULL`, [sessionId, student]);
  const id = randomUUID();
  await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`, [id, IDS.tenant, school, sessionId, student, visitId]);
  return id;
}
async function delegation(student = A, school = IDS.schoolOak) {
  const id = randomUUID(); const now = Date.now(); const creator = await guardian(student, school);
  await db.run(`INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
    VALUES (?, ?, ?, ?, 'P2108s Delegate', '+15555550877', ?, ?, ?, ?, 1, 'active', 1)`, [id, IDS.tenant, school, student, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator]);
  return id;
}
/** A valid delegate QR pass (presentation row keyed by sha256 of the opaque token, as the product mints it). */
async function pass(del: string) { const t = `tok-${randomUUID()}`; await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, H(t)]); return t; }
const validate = (token: string, v: string, actor = VER, school = IDS.schoolOak) => post('/v1/qr-presentations/validate', actor, { opaqueToken: token, visitId: v }, school);
const reserve = (del: string, student: string, v: string, sessionId = ENH(), actor = RCC, school = IDS.schoolOak) => post(`/v1/delegations/${del}/reserve-release`, actor, { studentId: student, sessionId, visitId: v, authorizationRevision: 1, edgeEpoch: 1 }, school);
const commit = (del: string, rid: string, actor = RCC, school = IDS.schoolOak) => post(`/v1/delegations/${del}/commit-consumption`, actor, { reservationId: rid }, school);
const gReserve = (v: string, s: string) => post(`/v1/visits/${v}/students/${s}/reserve-release`, RCC, { sessionId: ENH(), authorizationRevision: 1, edgeEpoch: 1 });
const verify = (v: string, person: string) => post(`/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: person, approvedMethod: 'visual_id', authorizationRevision: 1 });
const vid = (r: any) => { try { const j = r.json(); return String(j.id ?? j.verificationId ?? j.verification?.id ?? ''); } catch { return ''; } };
const dRow = async (d: string) => db.get(`SELECT state, version, visit_id, release_commit_id FROM student_dismissal WHERE id = ?`, [d]);
const handoff = async (d: string, v: string, extra: object = {}) => post(`/v1/dismissals/${d}/handoff`, RCC, { expectedVersion: Number((await dRow(d)).version), visitId: v, ...extra });
const confirm = async (d: string, commitId: string) => post(`/v1/dismissals/${d}/confirm-physical-handoff`, RCC, { expectedVersion: Number((await dRow(d)).version), releaseCommitId: commitId });
const partyRows = (v: string) => db.all(`SELECT student_id, delegation_id, source FROM visit_party WHERE visit_id = ?`, [v]);
const commitsForStudent = async (s: string) => Number((await db.get(`SELECT COUNT(*) AS n FROM release_reservation WHERE student_id = ? AND release_commit_id IS NOT NULL`, [s])).n);
const releasedB = async (dB: string) => { const r = await dRow(dB); return { state: String(r.state), ver: Number(r.version), commit: r.release_commit_id ?? null }; };
const short = (x: any) => JSON.stringify(x).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (u) => (u === A ? 'A' : u === B ? 'B' : u === C ? 'C' : u.slice(0, 8)));
const vj = (r: any) => { try { const j = r.json(); return `${code(r)} valid=${j.valid} reason=${j.reasonCode} studentId=${j.studentId === A ? 'A' : j.studentId === B ? 'B' : j.studentId === C ? 'C' : j.studentId} visitEcho=${j.visitId ? 'yes' : 'no'}`; } catch { return code(r); } };


const MODE = process.env.PROBE_MODE ?? 'post'; const POST = MODE === 'post';
const UUIDRE = /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/i;
const NAMES = /Jordan|Bob|Carol|Riley|Avery|Alice|Synthetic|P2108s|SYN-|room-/i;
const NEUTRAL = { valid: false, reasonCode: 'WRONG_SCOPE', message: 'Visit not found in school scope', delegationId: null, studentId: null, state: null, authorizationRevision: null, consumed: false };
const NEUTRAL_S = JSON.stringify(NEUTRAL);
const canon = (b: string) => { try { const f = (x: any): any => Array.isArray(x) ? x.map(f) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, f(x[k])])) : x; return JSON.stringify(f(JSON.parse(b))); } catch { return b; } };
const RES: string[] = [];
const rec = (c: string, s: string) => { RES.push(c); note(`${c} :: ${s}`); };

// ---------- whole-DB snapshot: every table, rows sorted (fail loud on any write outside idempotency_record) ----------
let TABLES: string[] = [];
async function listTables() {
  if (DRIVER === 'sqljs') return (await db.all(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`)).map((r: any) => String(r.name));
  return (await db.all(`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'`)).map((r: any) => String(r.name));
}
async function snap() { const o: Record<string, string> = {}; for (const t of TABLES) { const rows = (await db.all(`SELECT * FROM ${t}`)).map((r: any) => JSON.stringify(r)).sort(); o[t] = JSON.stringify(rows); } return o; }
const changed = (a: any, b: any) => Object.keys(a).filter((k) => a[k] !== b[k]);
async function idemRows(key: string) { return db.all(`SELECT * FROM idempotency_record WHERE key = ?`, [key]); }
const vpost = (actor: string, school: string, key: string, payload: any) => app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(actor, school, key), payload });

/** Strict refusal: 200 + byte-identical neutral body; only write = exactly one idempotency_record row holding that body;
 * same-key replay byte/JSON identical with zero writes. */
async function mustRefuseNeutral(c: string, token: string, v: string, actor = VER, school = IDS.schoolOak) {
  const key = randomUUID(); const s0 = await snap();
  const r = await vpost(actor, school, key, { opaqueToken: token, visitId: v });
  const s1 = await snap(); const ch = changed(s0, s1);
  const rep = await vpost(actor, school, key, { opaqueToken: token, visitId: v });
  const ch2 = changed(s1, await snap()); const idem = await idemRows(key);
  const d = `${r.statusCode} body=${r.body.replace(UUIDRE, '<uuid>')} writes=[${ch}] replay=${rep.statusCode}/${rep.body === r.body ? 'bytes' : canon(rep.body) === canon(r.body) ? 'json' : 'DIFF'} replayWrites=[${ch2}] idem=${idem.length}`;
  rec(c, d);
  assert.equal(r.statusCode, 200, `${c}: status ${d}`);
  assert.equal(r.body, NEUTRAL_S, `${c}: body not the neutral WRONG_SCOPE (byte compare) ${d}`);
  assert.ok(!UUIDRE.test(r.body) && !NAMES.test(r.body), `${c}: id/name in body`);
  assert.deepEqual(ch, ['idempotency_record'], `${c}: writes beyond the documented idempotency record ${d}`);
  assert.equal(idem.length, 1, `${c}: idem rows`); assert.equal(canon(String(idem[0].response_body)), canon(NEUTRAL_S), `${c}: stored idem body`);
  assert.equal(rep.statusCode, 200); assert.equal(canon(rep.body), canon(r.body), `${c}: replay differs`);
  assert.deepEqual(ch2, [], `${c}: replay wrote`);
  return r;
}
/** Control (efce4fd): the pre-fix gap must reproduce: valid:true or an echo (not the neutral body). */
async function mustReproduce(c: string, token: string, v: string, actor = VER, school = IDS.schoolOak) {
  const s0 = await snap(); const r = await vpost(actor, school, randomUUID(), { opaqueToken: token, visitId: v }); const ch = changed(s0, await snap());
  rec(c, `CONTROL ${r.statusCode} body=${r.body.replace(new RegExp(UUIDRE, 'gi'), '<uuid>')} writes=[${ch}]`);
  assert.equal(r.statusCode, 200);
  assert.notEqual(r.body, NEUTRAL_S, `${c}: control did not reproduce (already neutral)`);
  return r;
}
/** Control for cases efce4fd already refused (i, i-b, ii-b, iii, iv, X): valid:false, no domain write (message may differ). */
async function mustRefuseAny(c: string, token: string, v: string, actor = VER, school = IDS.schoolOak) {
  const s0 = await snap(); const r = await vpost(actor, school, randomUUID(), { opaqueToken: token, visitId: v }); const ch = changed(s0, await snap());
  rec(c, `CONTROL ${r.statusCode} body=${r.body.replace(new RegExp(UUIDRE, 'gi'), '<uuid>')} writes=[${ch}]`);
  assert.equal(r.statusCode, 200); assert.equal(r.json().valid, false); assert.deepEqual(ch, ['idempotency_record']);
  return r;
}
const blockedAll = (c: string, rs: Record<string, any>) => { const s = Object.entries(rs).map(([k, x]) => `${k} ${cm(x)}`).join(' '); note(`${c} downstream :: ${s}`); for (const [k, x] of Object.entries(rs)) assert.ok(x.statusCode >= 400 && x.statusCode < 500, `${c}: downstream ${k} not refused 4xx: ${s}`); };
/** Full delegate release of A on visit v (validate -> reserve -> commit -> verify -> handoff), all 200 (fail loud). */
async function fullRelease(c: string, del: string, d: string, v: string, t: string) {
  const q = await validate(t, v); const r = await reserve(del, A, v); const cc = await commit(del, String(r.json().reservationId)); const vr = await verify(v, `p2112s-${c}`); const h = await handoff(d, v, { verificationId: vid(vr) });
  note(`${c} fullRelease :: validate ${q.statusCode}/valid=${q.json().valid} reserve ${cm(r)} commit ${cm(cc)} verify ${cm(vr)} handoff ${cm(h)}`);
  assert.equal(q.json().valid, true); for (const x of [r, cc, h]) assert.equal(x.statusCode, 200, `${c}: fullRelease step ${cm(x)}`); assert.equal(vr.statusCode, 201);
}
const REPRO = new Set(['ii-a', 'v', 'vi', 'vi-b', 'v+vi', 'ii-c', 'ii-d']);
async function judge(c: string, token: string, v: string, actor = VER, school = IDS.schoolOak) {
  if (POST) return mustRefuseNeutral(c, token, v, actor, school);
  return REPRO.has(c) ? mustReproduce(c, token, v, actor, school) : mustRefuseAny(c, token, v, actor, school);
}

describe(`P2-112s recheck (${DRIVER}, mode=${MODE})`, { concurrency: 1 }, () => {
  before(async () => {
    db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready(); TABLES = await listTables();
    await db.run(`INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status) VALUES (?, ?, ?, 'p2112s-driver-b', ?, 'active')`, [randomUUID(), IDS.tenant, IDS.schoolOak, B]);
    await db.run(`INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status) VALUES (?, ?, ?, 'p2112s-driver-c', ?, 'active')`, [randomUUID(), IDS.tenant, IDS.schoolPine, C]);
    note(`tables watched=${TABLES.length}`);
  });
  after(async () => { note(`DONE cases=${RES.length}`); await app?.close(); await db?.close(); await probeDrop(); });

  // ===================== 1. NF-17 =====================
  it('P0 correct visit: valid:true, exactly one visit_party row; new-key revalidate +0 rows; same-key replay identical; reserve/commit/verify/handoff 200', async () => {
    const vA = await visit([A]); const dA = await dismissal(A, vA); const del = await delegation(A); const t = await pass(del);
    const key = randomUUID();
    const q = await vpost(VER, IDS.schoolOak, key, { opaqueToken: t, visitId: vA }); const n1 = (await db.all(`SELECT id FROM visit_party WHERE visit_id = ?`, [vA])).length;
    const rep = await vpost(VER, IDS.schoolOak, key, { opaqueToken: t, visitId: vA });
    const q2 = await validate(t, vA); const n2 = (await db.all(`SELECT id FROM visit_party WHERE visit_id = ?`, [vA])).length;
    rec('P0', `validate ${q.statusCode} valid=${q.json().valid} rows=${n1} replay=${canon(rep.body) === canon(q.body) ? 'same' : 'DIFF'} revalidate valid=${q2.json().valid} rows=${n2}`);
    assert.equal(q.statusCode, 200); assert.equal(q.json().valid, true); assert.equal(n1, 1); assert.equal(n2, 1); assert.equal(q2.json().valid, true);
    assert.equal(canon(rep.body), canon(q.body));
    const r = await reserve(del, A, vA); const cc = await commit(del, String(r.json().reservationId)); const vr = await verify(vA, 'p2112s-P0'); const h = await handoff(dA, vA, { verificationId: vid(vr) });
    note(`P0 downstream :: reserve ${cm(r)} commit ${cm(cc)} verify ${cm(vr)} handoff ${cm(h)}`);
    for (const x of [r, cc, h]) assert.equal(x.statusCode, 200); assert.equal(vr.statusCode, 201);
  });
  it('i pass A vs visit carrying only B', async () => {
    const vB = await visit([B]); const dB = await dismissal(B, vB); const del = await delegation(A); const t = await pass(del);
    await judge('i', t, vB); const vr = await verify(vB, 'p2112s-i');
    blockedAll('i', { reserveA: await reserve(del, A, vB), gReserveB: await gReserve(vB, B), handoffB: await handoff(dB, vB, { verificationId: vid(vr) }) });
  });
  it('i-b sibling: pass B vs A-only visit (pass A on A+B visit stays valid)', async () => {
    const vAB = await visit([A, B]); await dismissal(A, vAB); const delA = await delegation(A); const tA = await pass(delA);
    const q = await validate(tA, vAB); note(`i-b pass A on A+B: valid=${q.json().valid}`); assert.equal(q.json().valid, true);
    const vA = await visit([A]); await dismissal(B, null); const delB = await delegation(B); const tB = await pass(delB);
    await judge('i-b', tB, vA); blockedAll('i-b', { reserveB: await reserve(delB, B, vA) });
  });
  it('ii-a dismissal bound to another visit, A still in visit_student', async () => {
    const vA = await visit([A]); const vC = await visit([A]); const dA = await dismissal(A, vC); const del = await delegation(A); const t = await pass(del);
    await judge('ii-a', t, vA); blockedAll('ii-a', { reserve: await reserve(del, A, vA), handoff: await handoff(dA, vA) });
  });
  it('ii-b dismissal bound elsewhere AND A removed', async () => {
    const vA = await visit([A]); const vC = await visit([A]); const dA = await dismissal(A, vC); const del = await delegation(A); const t = await pass(del);
    await db.run(`DELETE FROM visit_student WHERE visit_id = ? AND student_id = ?`, [vA, A]);
    await judge('ii-b', t, vA); blockedAll('ii-b', { reserve: await reserve(del, A, vA), handoff: await handoff(dA, vA) });
  });
  it('ii-c pass committed (consumed) on vC, then presented on vA where A is still in visit_student', async () => {
    const vC = await visit([A]); const vA = await visit([A]); const dA = await dismissal(A, vC); const del = await delegation(A); const t = await pass(del);
    const q = await validate(t, vC); const r = await reserve(del, A, vC); const cc = await commit(del, String(r.json().reservationId));
    note(`ii-c setup :: validate valid=${q.json().valid} reserve ${cm(r)} commit ${cm(cc)}`); assert.equal(cc.statusCode, 200);
    await judge('ii-c', t, vA); blockedAll('ii-c', { reserve: await reserve(del, A, vA), handoff: await handoff(dA, vA) });
  });
  it('ii-d pass released (handed_over) on vC, then presented on vA where A is still in visit_student', async () => {
    const vC = await visit([A]); const vA = await visit([A]); const dA = await dismissal(A, vC); const del = await delegation(A); const t = await pass(del);
    await fullRelease('ii-d', del, dA, vC, t);
    await judge('ii-d', t, vA); blockedAll('ii-d', { reserve: await reserve(del, A, vA), handoff: await handoff(dA, vA) });
  });
  it('iii A removed from visit (dismissal unbound)', async () => {
    const vA = await visit([A]); const dA = await dismissal(A, null); const del = await delegation(A); const t = await pass(del);
    await db.run(`DELETE FROM visit_student WHERE visit_id = ? AND student_id = ?`, [vA, A]);
    await judge('iii', t, vA); blockedAll('iii', { reserve: await reserve(del, A, vA), handoff: await handoff(dA, vA) });
  });
  it('iv other-date session, visit not carrying A', async () => {
    const S2 = await session(IDS.schoolOak, '2027-03-03'); const v = await visit([B], S2); const del = await delegation(A); const t = await pass(del);
    await judge('iv', t, v); blockedAll('iv', { reserve: await reserve(del, A, v, S2) });
  });
  it('v disassociated visit carrying A (dismissal bound to it)', async () => {
    const vA = await visit([A]); const dA = await dismissal(A, vA); const del = await delegation(A); const t = await pass(del);
    await db.run(`INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, visit_version) VALUES (?, ?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, ENH(), vA, RCC]);
    await judge('v', t, vA); const vr = await verify(vA, 'p2112s-v'); blockedAll('v', { reserve: await reserve(del, A, vA), handoff: await handoff(dA, vA, { verificationId: vid(vr) }) });
  });
  it('vi wrong date only (A in visit_student, dismissal bound)', async () => {
    const S2 = await session(IDS.schoolOak, '2027-03-04'); const v = await visit([A], S2); const d = await dismissal(A, v, S2); const del = await delegation(A); const t = await pass(del);
    await judge('vi', t, v); const vr = await verify(v, 'p2112s-vi'); blockedAll('vi', { reserve: await reserve(del, A, v, S2), handoff: await handoff(d, v, { verificationId: vid(vr) }) });
  });
  it('vi-b wrong date + dismissal bound elsewhere', async () => {
    const S2 = await session(IDS.schoolOak, '2027-03-05'); const v = await visit([A], S2); const vO = await visit([A], S2); const d = await dismissal(A, vO, S2); const del = await delegation(A); const t = await pass(del);
    await judge('vi-b', t, v); blockedAll('vi-b', { reserve: await reserve(del, A, v, S2), handoff: await handoff(d, v) });
  });
  it('v+vi disassociated AND wrong date', async () => {
    const S2 = await session(IDS.schoolOak, '2027-03-06'); const v = await visit([A], S2); const d = await dismissal(A, v, S2); const del = await delegation(A); const t = await pass(del);
    await db.run(`INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, visit_version) VALUES (?, ?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, S2, v, RCC]);
    await judge('v+vi', t, v); blockedAll('v+vi', { reserve: await reserve(del, A, v, S2), handoff: await handoff(d, v) });
  });
  it('X cross-school: Oak pass vs Pine visit (Oak verifier, Pine verifier); Pine pass vs Oak visit', async () => {
    const pS = await session(IDS.schoolPine); const vC = await visit([C], pS, IDS.schoolPine); await dismissal(C, vC, pS, IDS.schoolPine);
    const pineVer = await roleUser(['enhanced_verifier'], IDS.schoolPine);
    const delA = await delegation(A); const tA = await pass(delA); const delC = await delegation(C, IDS.schoolPine); const tC = await pass(delC); const vBA = await visit([B, A]);
    await judge('X1', tA, vC); await judge('X2', tA, vC, pineVer, IDS.schoolPine); await judge('X3', tC, vBA);
  });

  // ===================== 2. OBS-7 / OBS-8: wrong-visit refusals indistinguishable =====================
  it('O wrong-visit refusals (revoked, expired, lazy-expiry-due, consumed, not-active, creator-ineligible, QR-expired, live other-student, unknown visit, other-school grant) are byte-identical; right-visit grant-state codes recorded', async () => {
    const mk = async (stateSql?: string, qrExpired = false, student = A) => {
      const del = await delegation(student); let t: string;
      if (qrExpired) { t = `tok-${randomUUID()}`; await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2020-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, H(t)]); } else t = await pass(del);
      if (stateSql) await db.run(stateSql.replace('$ID', '?'), [del]);
      return { del, t };
    };
    // A is bound to vA (right visit); wrong visit vW carries only B
    const vA = await visit([A]); await dismissal(A, vA); const vW = await visit([B]); await dismissal(B, vW);
    const variants: Record<string, { del: string; t: string }> = {
      revoked: await mk(`UPDATE delegation SET state = 'revoked' WHERE id = $ID`),
      expired: await mk(`UPDATE delegation SET state = 'expired' WHERE id = $ID`),
      lazyExpiryDue: await mk(`UPDATE delegation SET window_end = '2020-01-01T00:00:00.000Z' WHERE id = $ID`),
      notActive: await mk(`UPDATE delegation SET state = 'pending_school_approval' WHERE id = $ID`),
      qrExpired: await mk(undefined, true),
      liveOtherStudent: await mk(),
    };
    // creator ineligible: end the creator's relationship
    const ci = await mk(); await db.run(`UPDATE guardian_student_relationship SET effective_to = '2026-09-02T00:00:00.000Z' WHERE guardian_user_id = (SELECT creator_user_id FROM delegation WHERE id = ?)`, [ci.del]); variants.creatorIneligible = ci;
    // consumed: real commit on a third visit vK, A's dismissal rebound there
    const vK = await visit([A]); const dK = await dismissal(A, vK); const cons = await mk(); const q = await validate(cons.t, vK); const r = await reserve(cons.del, A, vK); const cc = await commit(cons.del, String(r.json().reservationId));
    note(`O consumed setup :: validate valid=${q.json().valid} reserve ${cm(r)} commit ${cm(cc)}`); assert.equal(cc.statusCode, 200); variants.consumed = cons;
    const bodies: Record<string, string> = {}; const heads: Record<string, string> = {}; const times: Record<string, number> = {};
    for (const [k, x] of Object.entries(variants)) {
      if (POST) { const res = await mustRefuseNeutral(`O-${k}`, x.t, vW); bodies[k] = res.body; heads[k] = `${res.statusCode} ${res.headers['content-type']} len=${res.headers['content-length']}`; }
      else { const s0 = await snap(); const res = await vpost(VER, IDS.schoolOak, randomUUID(), { opaqueToken: x.t, visitId: vW }); const ch = changed(s0, await snap()); bodies[k] = res.body; heads[k] = `${res.statusCode}`; rec(`O-${k}`, `CONTROL ${res.statusCode} ${res.body.replace(new RegExp(UUIDRE, 'gi'), '<uuid>')} writes=[${ch}]`); }
      const ts: number[] = []; for (let i = 0; i < 9; i++) { const t0 = process.hrtime.bigint(); await vpost(VER, IDS.schoolOak, randomUUID(), { opaqueToken: x.t, visitId: vW }); ts.push(Number(process.hrtime.bigint() - t0) / 1e6); }
      times[k] = ts.sort((a, b) => a - b)[4];
    }
    // reference refusals that never had grant info: unknown visit id, other-school grant
    const unk = await vpost(VER, IDS.schoolOak, randomUUID(), { opaqueToken: variants.liveOtherStudent.t, visitId: randomUUID() }); bodies.unknownVisit = unk.body; heads.unknownVisit = `${unk.statusCode} ${unk.headers['content-type']} len=${unk.headers['content-length']}`;
    const distinct = new Set(Object.values(bodies)); const distinctH = new Set(Object.values(heads));
    rec('O-compare', `variants=${Object.keys(bodies).length} distinctBodies=${distinct.size} distinctStatus/headers=${distinctH.size} medianMs=${JSON.stringify(Object.fromEntries(Object.entries(times).map(([k, v]) => [k, +v.toFixed(2)])))} (observational)`);
    if (POST) { assert.equal(distinct.size, 1, 'OBS-7/8: wrong-visit refusals distinguishable'); assert.equal([...distinct][0], NEUTRAL_S); assert.equal(distinctH.size, 1); }
    else assert.ok(distinct.size > 1, 'control: OBS-7/8 must reproduce on efce4fd');
    // right-visit (vK: A's dismissal was rebound there by the consumed setup) grant-state refusals keep their specific code (recorded; asserted where the contract is clear)
    const right: Record<string, string> = {};
    for (const k of ['revoked', 'expired', 'notActive', 'qrExpired', 'creatorIneligible', 'lazyExpiryDue']) { const res = await validate(variants[k].t, vK); right[k] = `${res.statusCode}/${res.json().reasonCode}/echo=${['delegationId', 'studentId', 'state'].filter((f) => res.json()[f] != null).join('+') || 'none'}`; }
    const consRight = await validate(cons.t, vK); right.consumed = `${consRight.statusCode}/${consRight.json().reasonCode}/echo=${['delegationId', 'studentId', 'state'].filter((f) => consRight.json()[f] != null).join('+') || 'none'}`;
    rec('O-right-visit', JSON.stringify(right));
    assert.match(right.revoked, /^200\/GRANT_REVOKED/); assert.match(right.expired, /^200\/GRANT_EXPIRED/); assert.match(right.notActive, /^200\/GRANT_NOT_ACTIVE/);
    assert.match(right.qrExpired, /^200\/QR_EXPIRED/); assert.match(right.creatorIneligible, /^200\/GRANT_NOT_ACTIVE/); assert.match(right.lazyExpiryDue, /^200\/GRANT_EXPIRED/); assert.match(right.consumed, /^200\/ALREADY_CONSUMED/);
    void dK;
  });

  // ===================== 3. visitId format =====================
  it('F malformed visitId -> 422 VALIDATION before any domain DB read, no idempotency record, no writes', async () => {
    const vA = await visit([A]); await dismissal(A, vA); const del = await delegation(A); const t = await pass(del); const u = vA;
    const bad: Record<string, any> = {
      empty: '', space: ' ', notUuid: 'not-a-uuid', digits: '123', long300: 'a'.repeat(300), longUuidRepeat: u.repeat(40), uuidJunk: `${u}x`, leadSpace: ` ${u}`, trailSpace: `${u} `, trailNewline: `${u}\n`, tab: `\t${u}`,
      sqlOr: `' OR '1'='1`, sqlDrop: `${u}'; DROP TABLE vehicle_visit;--`, sqlComment: `${u}--`, braces: `{${u}}`, urn: `urn:uuid:${u}`, noHyphens: u.replace(/-/g, ''),
      cyrillicA: u.replace(/a/g, '\u0430').replace(/^(.)/, '\u0430'), fullwidthDigit: '\uff11' + u.slice(1), zeroWidth: `${u.slice(0, 8)}\u200b${u.slice(8)}`, nul: `${u}\u0000`, emoji: '🚗'.repeat(9),
      number: 123, nullV: null, obj: { id: u }, arr: [u], bool: true,
    };
    const DOMAIN = /vehicle_visit|qr_presentation|delegation|visit_student|student_dismissal|visit_party|visit_disassociation|dismissal_session|audit_event|outbox_event/i;
    const results: string[] = []; let notOk = 0;
    for (const [k, val] of Object.entries(bad)) {
      const key = randomUUID(); const sqls: string[] = []; const orig: Record<string, any> = {};
      for (const m of ['get', 'all', 'run', 'exec', 'query']) if (typeof db[m] === 'function') { orig[m] = db[m]; db[m] = (sql: any, ...a: any[]) => { sqls.push(String(sql)); return orig[m].call(db, sql, ...a); }; }
      const s0 = await (async () => { const o: any = {}; for (const m of Object.keys(orig)) { const f = db[m]; db[m] = orig[m]; o[m] = f; } const s = await snap(); for (const m of Object.keys(o)) db[m] = o[m]; sqls.length = 0; return s; })();
      let r: any; try { r = await vpost(VER, IDS.schoolOak, key, { opaqueToken: t, visitId: val }); } finally { for (const m of Object.keys(orig)) db[m] = orig[m]; }
      const ch = changed(s0, await snap()); const idem = await idemRows(key);
      const domain = sqls.filter((s) => DOMAIN.test(s)); const writes = sqls.filter((s) => /^\s*(INSERT|UPDATE|DELETE)/i.test(s));
      let j: any = {}; try { j = r.json(); } catch {}
      const sv = typeof val === 'string' ? val.trim() : ''; const echo = sv.length >= 3 && r.body.includes(sv.slice(0, 40));
      const good = r.statusCode === 422 && j.code === 'VALIDATION' && domain.length === 0 && writes.length === 0 && idem.length === 0 && ch.length === 0 && !echo;
      if (!good) notOk++;
      results.push(`${k}=${r.statusCode}/${j.code ?? j.reasonCode ?? '?'}(${String(j.message ?? '').slice(0, 40)}) domainSql=${domain.length} totalSql=${sqls.length} writes=${writes.length} idem=${idem.length} dbChanged=[${ch}] inputEcho=${echo}`);
    }
    rec('F', results.join(' | '));
    if (POST) assert.equal(notOk, 0, `malformed visitId not uniformly 422-before-read: ${results.filter((x) => !/=422\/VALIDATION.*domainSql=0 .*writes=0 idem=0 dbChanged=\[\] inputEcho=false/.test(x)).join(' | ')}`);
    else assert.ok(notOk > 0, 'control: pre-fix malformed visitId must not all be 422');
  });
  it('U upper/mixed-case UUID visitId: consistent, never bypasses binding or the idempotency key', async () => {
    const vA = await visit([A]); await dismissal(A, vA); const del = await delegation(A); const t = await pass(del);
    const vB = await visit([B]); const vC = await visit([A]);
    const found = await db.get(`SELECT id FROM vehicle_visit WHERE id = ?`, [vA.toUpperCase()]);
    note(`U raw lookup with UPPER id (${DRIVER}${DRIVER === 'sqljs' ? ' text compare' : ' uuid cast'}): ${found ? 'FOUND id=' + (String(found.id) === vA ? 'lower-canonical' : 'other') : 'not found'}`);
    // U1 right visit, upper; U1m mixed
    const mixed = vA.split('').map((ch, i) => (i % 2 ? ch.toUpperCase() : ch)).join('');
    const out: Record<string, string> = {};
    for (const [k, v] of [['U1-upper', vA.toUpperCase()], ['U1-mixed', mixed]] as const) {
      const s0 = await snap(); const key = randomUUID(); const r = await vpost(VER, IDS.schoolOak, key, { opaqueToken: t, visitId: v }); const ch = changed(s0, await snap());
      const rows = await db.all(`SELECT visit_id FROM visit_party WHERE student_id = ? AND visit_id = ?`, [A, vA]);
      out[k] = `${r.statusCode} valid=${r.json().valid} reason=${r.json().reasonCode} neutral=${r.body === NEUTRAL_S} writes=[${ch}] partyRowsOnLower=${rows.length}`;
      if (r.json().valid === true) { assert.ok(rows.length <= 1, `${k}: duplicate party rows`); assert.ok(!r.body.includes(v) || v === vA, `${k}: non-canonical id echoed`); }
      else if (POST) { assert.equal(r.body, NEUTRAL_S, `${k}: refusal not neutral`); assert.deepEqual(ch, ['idempotency_record']); }
    }
    // lower-case on the same visit afterwards: exactly one party row
    const low = await validate(t, vA); const rowsL = await db.all(`SELECT id FROM visit_party WHERE student_id = ? AND visit_id = ?`, [A, vA]);
    out['U1-lower-after'] = `valid=${low.json().valid} partyRows=${rowsL.length}`; assert.equal(low.json().valid, true); assert.equal(rowsL.length, 1, 'duplicate visit_party via case variant');
    // U2 same key: lower then upper -> must NOT replay valid:true for a different body nor re-evaluate silently
    const key = randomUUID(); const l1 = await vpost(VER, IDS.schoolOak, key, { opaqueToken: t, visitId: vA }); const u1 = await vpost(VER, IDS.schoolOak, key, { opaqueToken: t, visitId: vA.toUpperCase() });
    out['U2-samekey-lower-then-upper'] = `${l1.statusCode}/valid=${l1.json().valid} then ${cm(u1)}`;
    assert.equal(u1.statusCode, 409, 'same Idempotency-Key with case-changed visitId must be 409 IDEMPOTENCY_KEY_REUSE'); assert.equal(u1.json().code, 'IDEMPOTENCY_KEY_REUSE');
    // U2b same key: upper (refused or valid) then lower
    const key2 = randomUUID(); const u2 = await vpost(VER, IDS.schoolOak, key2, { opaqueToken: t, visitId: vA.toUpperCase() }); const l2 = await vpost(VER, IDS.schoolOak, key2, { opaqueToken: t, visitId: vA });
    out['U2b-samekey-upper-then-lower'] = `${u2.statusCode}/valid=${u2.json().valid} then ${cm(l2)}`; assert.equal(l2.statusCode, 409); assert.equal(l2.json().code, 'IDEMPOTENCY_KEY_REUSE');
    // U3 wrong visit (B only) upper; U4 ii-a in upper case (vC carries A, dismissal bound to vA)
    for (const [k, v] of [['U3-wrong-visit-upper', vB.toUpperCase()], ['U4-bound-elsewhere-upper', vC.toUpperCase()]] as const) {
      const s0 = await snap(); const r = await vpost(VER, IDS.schoolOak, randomUUID(), { opaqueToken: t, visitId: v }); const ch = changed(s0, await snap());
      out[k] = `${r.statusCode} neutral=${r.body === NEUTRAL_S} writes=[${ch}]`;
      if (POST) { assert.equal(r.body, NEUTRAL_S, `${k}: binding bypass via case`); assert.deepEqual(ch, ['idempotency_record']); }
    }
    // U5 reserve with upper-case visitId after a lower-case validate (observational: must not 5xx)
    const ru = await reserve(del, A, vA.toUpperCase()); out['U5-reserve-upper'] = cm(ru); assert.ok(ru.statusCode < 500, 'reserve upper 5xx');
    rec('U', JSON.stringify(out));
  });
});
