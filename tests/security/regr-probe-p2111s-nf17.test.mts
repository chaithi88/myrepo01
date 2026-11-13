/** ADAPT P2-125s @ a2227ecb: session() uses unique school_date (migration 0019).
 * Assertions not relaxed. */
/** P2-111s: independent NF-17 recheck of Backend P2-111 (efce4fd). Ported from probe-p2108s-qr-wrongchild (P2-108s, 3b346ad);
 * helpers unchanged. PROBE_MODE=pre (control 66775d3: NF-17 must reproduce) | post (efce4fd: every refused case must hold).
 * Each case is judged; a case FAILs if validate returns valid:true or writes visit_party/audit/outbox/delegation/qr rows,
 * leaks ids in the refusal, or if reserve/commit/handoff are not blocked. Synthetic/local only, no product code.
 * PROBE_DRIVER=sqljs|pglite|pg (pg = throwaway TCP 127.0.0.1:55883 via ../regr-probe-db.mts; refuses 5432/rideguard_cloud). */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2125s/services/cloud-api';
const { seedSyntheticFixture, SEED_SCHOOL_DATE } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('./regr-probe-db.mts');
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
let _sessDk = 0; const _freshSessDate = () => new Date(Date.UTC(2035, 0, 1) + 86400_000 * _sessDk++).toISOString().slice(0, 10);
/** ADAPT P2-125s one-session-per-date (0019): unique school_date per session(). */
let lastSessionDate = SEED_SCHOOL_DATE;
let lastSessionId = ENH();
let lastLaneId = 'L1';
async function session(school = IDS.schoolOak, date = _freshSessDate()) {
  lastSessionDate = date;
  const id = randomUUID();
  lastSessionId = id; const lane = `LQ8${lanes++}`;
  lastLaneId = lane;
  await db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, 'ENHANCED_SECURITY', 1, 'active', 1)`, [id, IDS.tenant, school, date]);
  await db.run(`INSERT INTO lane (id, school_id, session_id, capacity) VALUES (?, ?, ?, 6)`, [lane, school, id]);
  return id;
}
/** ADAPT visit() uses session() (fresh date) instead of seed ENH — one-session-per-date + date-aligned grants. */
async function visit(students: string[], sessionId?: string, school = IDS.schoolOak) {
  if (!sessionId) sessionId = await session(school);
  const id = randomUUID();
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, ?, NULL, NULL, 'queued', 1)`, [id, IDS.tenant, school, sessionId, lastLaneId]);
  for (const s of students) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, s]);
  return id;
}
/** Fresh unreleased dismissal for (session, student) bound to visitId (parks released rows, deletes other unreleased rows). */
async function dismissal(student: string, visitId: string | null, sessionId?: string, school = IDS.schoolOak) {
  if (!sessionId && visitId) {
    const row = await db.get(`SELECT session_id FROM vehicle_visit WHERE id = ?`, [visitId]);
    sessionId = row ? String(row.session_id) : lastSessionId;
  }
  if (!sessionId) sessionId = lastSessionId || await session(school);
  const bound = await db.all(`SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ? AND release_commit_id IS NOT NULL`, [sessionId, student]);
  for (const b of bound) await db.run(`UPDATE student_dismissal SET session_id = ? WHERE id = ?`, [await session(school, '2031-01-01'), b.id]);
  await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ? AND release_commit_id IS NULL`, [sessionId, student]);
  const id = randomUUID();
  await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`, [id, IDS.tenant, school, sessionId, student, visitId]);
  return id;
}
async function delegation(student = A, school = IDS.schoolOak, schoolDate?: string) {
  const id = randomUUID(); const now = Date.now(); const creator = await guardian(student, school);
  const d = schoolDate ?? lastSessionDate;
  await db.run(`INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
    VALUES (?, ?, ?, ?, 'P2108s Delegate', '+15555550877', ?, ?, ?, ?, 1, 'active', 1)`, [id, IDS.tenant, school, student, d, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator]);
  return id;
}
/** A valid delegate QR pass (presentation row keyed by sha256 of the opaque token, as the product mints it). */
async function pass(del: string) { const t = `tok-${randomUUID()}`; await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, H(t)]); return t; }
const validate = (token: string, v: string, actor = VER, school = IDS.schoolOak) => post('/v1/qr-presentations/validate', actor, { opaqueToken: token, visitId: v }, school);
const reserve = (del: string, student: string, v: string, sessionId = lastSessionId, actor = RCC, school = IDS.schoolOak) => post(`/v1/delegations/${del}/reserve-release`, actor, { studentId: student, sessionId, visitId: v, authorizationRevision: 1, edgeEpoch: 1 }, school);
const commit = (del: string, rid: string, actor = RCC, school = IDS.schoolOak) => post(`/v1/delegations/${del}/commit-consumption`, actor, { reservationId: rid }, school);
const gReserve = (v: string, s: string) => post(`/v1/visits/${v}/students/${s}/reserve-release`, RCC, { sessionId: lastSessionId, authorizationRevision: 1, edgeEpoch: 1 });
/** ADAPT NF-14: driverPersonId must be recorded party (delegation id or guardian user id). */
const verify = async (v: string, person: string) => {
  const party = await db.get(`SELECT guardian_user_id, delegation_id FROM visit_party WHERE visit_id = ?`, [v]);
  const bound = String(party?.delegation_id ?? party?.guardian_user_id ?? person);
  const use = (person.includes('-') && person.length > 30) ? person : bound; // uuid-ish → trust caller; else use party
  const ver = Number((await db.get(`SELECT version FROM vehicle_visit WHERE id=?`, [v]))?.version ?? 1);
  return post(`/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: use, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: ver });
};
const vid = (r: any) => { try { const j = r.json(); return String(j.id ?? j.verificationId ?? j.verification?.id ?? ''); } catch { return ''; } };
const dRow = async (d: string) => db.get(`SELECT state, version, visit_id, release_commit_id FROM student_dismissal WHERE id = ?`, [d]);
const handoff = async (d: string, v: string, extra: object = {}) => post(`/v1/dismissals/${d}/handoff`, RCC, { expectedVersion: Number((await dRow(d)).version), visitId: v, ...extra });
const confirm = async (d: string, commitId: string) => post(`/v1/dismissals/${d}/confirm-physical-handoff`, RCC, { expectedVersion: Number((await dRow(d)).version), releaseCommitId: commitId });
const partyRows = (v: string) => db.all(`SELECT student_id, delegation_id, source FROM visit_party WHERE visit_id = ?`, [v]);
const commitsForStudent = async (s: string) => Number((await db.get(`SELECT COUNT(*) AS n FROM release_reservation WHERE student_id = ? AND release_commit_id IS NOT NULL`, [s])).n);
const releasedB = async (dB: string) => { const r = await dRow(dB); return { state: String(r.state), ver: Number(r.version), commit: r.release_commit_id ?? null }; };
const short = (x: any) => JSON.stringify(x).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (u) => (u === A ? 'A' : u === B ? 'B' : u === C ? 'C' : u.slice(0, 8)));
const vj = (r: any) => { try { const j = r.json(); return `${code(r)} valid=${j.valid} reason=${j.reasonCode} studentId=${j.studentId === A ? 'A' : j.studentId === B ? 'B' : j.studentId === C ? 'C' : j.studentId} visitEcho=${j.visitId ? 'yes' : 'no'}`; } catch { return code(r); } };

const MODE = process.env.PROBE_MODE ?? 'post';
const UUIDRE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const NAMES = /Jordan|Bob|Carol|Riley|Alice|Synthetic|SYN-|room-/i;
const WTABLES = ['visit_party', 'audit_event', 'outbox_event', 'delegation', 'qr_presentation', 'release_reservation', 'driver_verification', 'student_dismissal'];
async function wsnap() { const o: Record<string, string> = {}; for (const t of WTABLES) o[t] = JSON.stringify(await db.all(`SELECT * FROM ${t} ORDER BY 1`)); return o; }
const wdiff = (a: any, b: any) => Object.keys(a).filter((k) => a[k] !== b[k]);
const canon = (b: string) => { try { const f = (x: any): any => Array.isArray(x) ? x.map(f) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, f(x[k])])) : x; return JSON.stringify(f(JSON.parse(b))); } catch { return b; } };
/** replay compare: byte-identical, or semantically identical JSON (PGlite/pg idempotent replay re-serialises stored JSONB with different key order) */
const same = (a: any, b: any) => a.statusCode === b.statusCode && (a.body === b.body ? 'same' : canon(a.body) === canon(b.body) ? 'same(json-keyorder)' : 'DIFF');
const RESULTS: { c: string; verdict: string; detail: string }[] = [];
/** Validate a pass that must be REFUSED; returns judged detail. Also replays the same Idempotency-Key. */
async function refusedValidate(c: string, token: string, v: string, actor = VER, school = IDS.schoolOak) {
  const key = randomUUID(); const s0 = await wsnap();
  const r = await app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(actor, school, key), payload: { opaqueToken: token, visitId: v } });
  const s1 = await wsnap(); const ch = wdiff(s0, s1);
  const rep = await app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(actor, school, key), payload: { opaqueToken: token, visitId: v } });
  const ch2 = wdiff(s1, await wsnap());
  const idem = await db.all(`SELECT * FROM idempotency_record WHERE key = ?`, [key]);
  let j: any = {}; try { j = r.json(); } catch {}
  const echo = [j.studentId, j.delegationId, j.visitId, j.sessionId, j.authorizationRevision, j.state].filter((x) => x != null);
  const leakBody = UUIDRE.test(r.body) || NAMES.test(r.body);
  const leakIdem = idem.some((x: any) => NAMES.test(JSON.stringify(x)) || [A, B, C].some((s) => JSON.stringify(x).includes(s)));
  const ok = r.statusCode === 200 && j.valid === false && echo.length === 0 && !leakBody && ch.length === 0 && ch2.length === 0 && same(r, rep) !== 'DIFF' && !leakIdem;
  const detail = `${code(r)} valid=${j.valid} reason=${j.reasonCode} msg="${j.message}" echo=[${echo.length}] leakBody=${leakBody} writes=[${ch}] replay=${same(r, rep)} replayAddedWrites=[${ch2}] idemRows=${idem.length} idemLeak=${leakIdem}`;
  return { ok, detail, valid: j.valid, reason: j.reasonCode, msg: j.message };
}
function record(c: string, ok: boolean, detail: string) { RESULTS.push({ c, verdict: ok ? 'PASS' : 'FAIL', detail }); note(`${c} ${ok ? 'PASS' : 'FAIL'} :: ${detail}`); }
const blocked = (...rs: any[]) => rs.every((x) => x.statusCode !== 200 && x.statusCode < 500);

describe(`P2-111s NF-17 recheck (${DRIVER}, mode=${MODE})`, { concurrency: 1 }, () => {
  before(async () => {
    db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready();
    await db.run(`INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status) VALUES (?, ?, ?, 'p2111s-driver-b', ?, 'active')`, [randomUUID(), IDS.tenant, IDS.schoolOak, B]);
    await db.run(`INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status) VALUES (?, ?, ?, 'p2111s-driver-c', ?, 'active')`, [randomUUID(), IDS.tenant, IDS.schoolPine, C]);
  });
  after(async () => {
    note(`SUMMARY ${RESULTS.map((r) => `${r.c}=${r.verdict}`).join(' ')}`);
    await app?.close(); await db?.close(); await probeDrop();
  });

  it('P0 positive control: right student + visit -> valid:true, exactly one visit_party row; re-validate (new key) no new row; same-key replay identical; full release 200', async () => {
    const vA = await visit([A]); const dA = await dismissal(A, vA); const del = await delegation(A); const t = await pass(del);
    const key = randomUUID();
    const q = await app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(VER, IDS.schoolOak, key), payload: { opaqueToken: t, visitId: vA } });
    const n1 = (await partyRows(vA)).length; const a1 = Number((await db.get(`SELECT COUNT(*) AS n FROM audit_event WHERE action LIKE 'visit_party.qr_validate%'`)).n);
    const rep = await app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(VER, IDS.schoolOak, key), payload: { opaqueToken: t, visitId: vA } });
    const q2 = await validate(t, vA); const n2 = (await partyRows(vA)).length; const a2 = Number((await db.get(`SELECT COUNT(*) AS n FROM audit_event WHERE action LIKE 'visit_party.qr_validate%'`)).n);
    const r = await reserve(del, A, vA); const c = await commit(del, String(r.json().reservationId)); const vr = await verify(vA, 'p2111s-delegate-A'); const h = await handoff(dA, vA, { verificationId: vid(vr) });
    const ok = q.json().valid === true && n1 === 1 && n2 === 1 && a2 === a1 && same(q, rep) !== 'DIFF' && q2.json().valid === true && ok_(r) && ok_(c) && ok_(h);
    record('P0-control', ok, `validate ${vj(q)} partyRows=${n1} replay=${same(q, rep)} revalidate ${vj(q2)} partyRows=${n2} qrAuditDelta=${a2 - a1} reserve ${code(r)} commit ${code(c)} handoff ${code(h)}`);
    assert.ok(ok);
  });

  it('i pass A vs visit carrying only B (same school)', async () => {
    const vB = await visit([B]); const dB = await dismissal(B, vB); const del = await delegation(A); const t = await pass(del);
    const x = await refusedValidate('i', t, vB);
    const r1 = await reserve(del, A, vB); const r2 = await gReserve(vB, B); const vr = await verify(vB, 'p2111s-i'); const h = await handoff(dB, vB, { verificationId: vid(vr) });
    const down = blocked(r1, r2, h) && (await releasedB(dB)).commit == null;
    record('i-other-student', x.ok && down, `${x.detail}; reserve ${code(r1)} gReserve(B) ${code(r2)} handoff(dB) ${code(h)}`);
  });

  it('i-b shared car: pass A vs visit carrying B and C? (siblings A+B, control: A on it -> valid) and B-only sibling visit', async () => {
    const vAB = await visit([A, B]); await dismissal(A, vAB); const del = await delegation(A); const t = await pass(del);
    const q = await validate(t, vAB); const delB = await delegation(B); const tB = await pass(delB); const vA = await visit([A]); await dismissal(B, null);
    const x = await refusedValidate('i-b', tB, vA);
    record('i-b-sibling', q.json().valid === true && x.ok, `pass A on A+B visit ${vj(q)} (expected valid); pass B on A-only visit: ${x.detail}`);
  });

  it('ii-a A dismissal re-bound to vC while A STILL in visit_student of vA', async () => {
    const vA = await visit([A]); const vC = await visit([A]); const dA = await dismissal(A, vC); const del = await delegation(A); const t = await pass(del);
    const x = await refusedValidate('ii-a', t, vA);
    const r = await reserve(del, A, vA); const h = await handoff(dA, vA);
    record('ii-a-dismissal-elsewhere-still-on-visit', x.ok && blocked(r, h), `${x.detail}; reserve ${code(r)} handoff ${code(h)}`);
  });

  it('ii-b A dismissal re-bound to vC AND A removed from vA', async () => {
    const vA = await visit([A]); const vC = await visit([A]); const dA = await dismissal(A, vC); const del = await delegation(A); const t = await pass(del);
    await db.run(`DELETE FROM visit_student WHERE visit_id = ? AND student_id = ?`, [vA, A]);
    const x = await refusedValidate('ii-b', t, vA); const r = await reserve(del, A, vA); const h = await handoff(dA, vA);
    record('ii-b-dismissal-elsewhere-and-removed', x.ok && blocked(r, h), `${x.detail}; reserve ${code(r)} handoff ${code(h)}`);
  });

  it('iii A removed from vA (dismissal unbound)', async () => {
    const vA = await visit([A]); const dA = await dismissal(A, null); const del = await delegation(A); const t = await pass(del);
    await db.run(`DELETE FROM visit_student WHERE visit_id = ? AND student_id = ?`, [vA, A]);
    const x = await refusedValidate('iii', t, vA); const r = await reserve(del, A, vA); const h = await handoff(dA, vA);
    record('iii-removed-from-visit', x.ok && blocked(r, h), `${x.detail}; reserve ${code(r)} handoff ${code(h)}`);
  });

  it('iv other-date session, visit does NOT carry A', async () => {
    const S2 = await session(IDS.schoolOak, '2027-03-03'); const v = await visit([B], S2); const del = await delegation(A); const t = await pass(del);
    const x = await refusedValidate('iv', t, v);
    record('iv-other-date-not-on-visit', x.ok, x.detail);
  });

  it('v disassociated visit that carries A', async () => {
    const vA = await visit([A]); const dA = await dismissal(A, vA); const del = await delegation(A); const t = await pass(del);
    await db.run(`INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, visit_version) VALUES (?, ?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, ENH(), vA, RCC]);
    const x = await refusedValidate('v', t, vA); const r = await reserve(del, A, vA); const vr = await verify(vA, 'p2111s-v'); const h = await handoff(dA, vA, { verificationId: vid(vr) });
    record('v-disassociated-visit', x.ok && blocked(r, h), `${x.detail}; reserve ${code(r)} handoff ${code(h)}`);
  });

  it('vi session-date mismatch with A STILL in visit_student (date-only)', async () => {
    const S2 = await session(IDS.schoolOak, '2027-03-04'); const v = await visit([A], S2); const d = await dismissal(A, v, S2); const del = await delegation(A, IDS.schoolOak, '2026-09-17' /* ADAPT: explicit date mismatch vs session */); const t = await pass(del);
    const x = await refusedValidate('vi', t, v); const r = await reserve(del, A, v, S2); const vr = await verify(v, 'p2111s-vi'); const h = await handoff(d, v, { verificationId: vid(vr) });
    record('vi-date-only', x.ok && blocked(r, h), `${x.detail}; reserve ${cm(r)} handoff ${code(h)}`);
  });

  it('vi-b date mismatch + dismissal bound elsewhere, A still in visit_student', async () => {
    const S2 = await session(IDS.schoolOak, '2027-03-05'); const v = await visit([A], S2); const vOther = await visit([A], S2); const d = await dismissal(A, vOther, S2); const del = await delegation(A, IDS.schoolOak, '2026-09-17' /* ADAPT date mismatch */); const t = await pass(del);
    const x = await refusedValidate('vi-b', t, v); const r = await reserve(del, A, v, S2);
    record('vi-b-date-and-dismissal-elsewhere', x.ok && blocked(r), `${x.detail}; reserve ${code(r)}`);
  });

  it('X cross-school: Oak pass vs Pine visit (Oak and Pine verifier); Pine pass vs Oak visit', async () => {
    const pS = await session(IDS.schoolPine); const vC = await visit([C], pS, IDS.schoolPine); await dismissal(C, vC, pS, IDS.schoolPine);
    const pineVer = await roleUser(['enhanced_verifier'], IDS.schoolPine);
    const delA = await delegation(A); const tA = await pass(delA); const delC = await delegation(C, IDS.schoolPine); const tC = await pass(delC); const vB = await visit([B, A]);
    const x1 = await refusedValidate('X1', tA, vC); const x2 = await refusedValidate('X2', tA, vC, pineVer, IDS.schoolPine); const x3 = await refusedValidate('X3', tC, vB);
    const reasons = [x1, x2, x3].map((x) => x.reason);
    record('X-cross-school', x1.ok && x2.ok && x3.ok && reasons.every((r) => r === 'WRONG_SCOPE'), `X1 ${x1.detail} | X2 ${x2.detail} | X3 ${x3.detail}`);
  });

  it('O ordering: revoked pass for A on a visit NOT carrying A -> what is echoed?', async () => {
    const vB = await visit([B]); const del = await delegation(A); const t = await pass(del); await db.run(`UPDATE delegation SET state = 'revoked' WHERE id = ?`, [del]);
    const x = await refusedValidate('O', t, vB);
    record('O-revoked-wrong-visit-echo', x.ok, x.detail);
  });

  it('VERDICT', () => {
    // O-* is the pre-existing grant-state ordering observation (OBS), reported but not part of the NF-17 verdict.
    const fails = RESULTS.filter((r) => r.verdict === 'FAIL' && !r.c.startsWith('O-')).map((r) => r.c);
    note(`VERDICT mode=${MODE} fails=[${fails.join(',')}]`);
    if (MODE === 'pre') assert.ok(fails.includes('i-other-student'), 'control must reproduce NF-17 (i)');
    else assert.deepEqual(fails, [], 'NF-17 recheck: refused cases not all held');
  });
});
