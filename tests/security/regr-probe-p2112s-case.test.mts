/** ADAPT P2-125s @ a2227ecb: session() uses unique school_date (migration 0019).
 * Assertions not relaxed. */
/** P2-112s case-variant matrix (Coordinator steering 15:26 CDT): upper/mixed/lower-case visitId crossed with P0 and every NF-17
 * refused case, plus case variants of other ids on reserve/commit/handoff. FAIL LOUD, one test per (case, variant).
 * PROBE_CASE_EXPECT selects the contract under test (reusable for the P2-112c SHA):
 *   claim     (b2e01c1f, Backend P2-112b handoff): every non-lower-case visitId -> 200 neutral WRONG_SCOPE, no domain write, on every driver.
 *   reject422 (P2-112c): every non-lower-case visitId -> 422 VALIDATION before any domain DB read, no idempotency record, no writes;
 *             same key then re-sent lower-case is a fresh evaluation (no record existed).
 * In every mode: lower-case behaves as today (P0 valid:true + one party row; refused cases neutral, no domain writes);
 * no variant of a refused case may return valid:true, write a domain row, or let reserve/commit/handoff succeed; no 5xx anywhere.
 * Synthetic/local only, no product code. */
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
async function delegation(student = A, school = IDS.schoolOak) {
  const id = randomUUID(); const now = Date.now(); const creator = await guardian(student, school);
  await db.run(`INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
    VALUES (?, ?, ?, ?, 'P2108s Delegate', '+15555550877', ?, ?, ?, ?, 1, 'active', 1)`, [id, IDS.tenant, school, student, lastSessionDate, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator]);
  return id;
}
/** A valid delegate QR pass (presentation row keyed by sha256 of the opaque token, as the product mints it). */
async function pass(del: string) { const t = `tok-${randomUUID()}`; await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, H(t)]); return t; }
const validate = (token: string, v: string, actor = VER, school = IDS.schoolOak) => post('/v1/qr-presentations/validate', actor, { opaqueToken: token, visitId: v }, school);
/** ADAPT one-session-per-date (P2-125s): default sessionId = the VISIT's own session (the probe's visit() opens a session per visit, so 'last session' is wrong for earlier visits) */
const visitSession = async (v: string) => String((await db.get(`SELECT session_id FROM vehicle_visit WHERE id = ?`, [v]))?.session_id ?? lastSessionId);
const reserve = async (del: string, student: string, v: string, sessionId?: string, actor = RCC, school = IDS.schoolOak) => post(`/v1/delegations/${del}/reserve-release`, actor, { studentId: student, sessionId: sessionId ?? await visitSession(v), visitId: v, authorizationRevision: 1, edgeEpoch: 1 }, school);
const commit = (del: string, rid: string, actor = RCC, school = IDS.schoolOak) => post(`/v1/delegations/${del}/commit-consumption`, actor, { reservationId: rid }, school);
const gReserve = async (v: string, s: string) => post(`/v1/visits/${v}/students/${s}/reserve-release`, RCC, { sessionId: await visitSession(v), authorizationRevision: 1, edgeEpoch: 1 });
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


const MODE = process.env.PROBE_MODE ?? 'post'; const POST = MODE === 'post';
const UUIDRE = /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/i;
const NAMES = /Jordan|Bob|Carol|Riley|Avery|Alice|Synthetic|P2108s|SYN-|room-/i;
const NEUTRAL = { valid: false, reasonCode: 'WRONG_SCOPE', message: 'Visit not found in school scope', delegationId: null, studentId: null, state: null, authorizationRevision: null, consumed: false };
const NEUTRAL_S = JSON.stringify(NEUTRAL);
const canon = (b: any) => { if (b && typeof b === 'object') b = JSON.stringify(b); try { const f = (x: any): any => Array.isArray(x) ? x.map(f) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, f(x[k])])) : x; return JSON.stringify(f(JSON.parse(b))); } catch { return b; } };
const RES: string[] = [];
const rec = (c: string, s: string) => { RES.push(c); note(`${c} :: ${s}`); };


const EXPECT = process.env.PROBE_CASE_EXPECT ?? 'claim';
const UUIDG = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const mask = (s: string) => s.replace(UUIDG, (m) => (m === m.toLowerCase() ? '<uuid>' : m === m.toUpperCase() ? '<UUID>' : '<MiXeD>'));
let TABLES: string[] = [];
async function listTables() {
  if (DRIVER === 'sqljs') return (await db.all(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`)).map((r: any) => String(r.name));
  return (await db.all(`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'`)).map((r: any) => String(r.name));
}
async function snap() { const o: Record<string, string> = {}; for (const t of TABLES) { const rows = (await db.all(`SELECT * FROM ${t}`)).map((r: any) => JSON.stringify(r)).sort(); o[t] = JSON.stringify(rows); } return o; }
const changed = (a: any, b: any) => Object.keys(a).filter((k) => a[k] !== b[k]);
const vpost = (key: string, payload: any) => app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(VER, IDS.schoolOak, key), payload });
const VARIANTS: Record<string, (u: string) => string> = { lower: (u) => u.toLowerCase(), upper: (u) => u.toUpperCase(), mixed: (u) => { let n = 0; return u.toLowerCase().split('').map((c) => (/[a-f]/.test(c) ? (n++ % 2 ? c : c.toUpperCase()) : c)).join(''); } };
const DOMAIN = /vehicle_visit|qr_presentation|delegation|visit_student|student_dismissal|visit_party|visit_disassociation|dismissal_session|audit_event|outbox_event/i;
/** validate with an SQL spy (records every statement during the request) */
async function spiedValidate(key: string, payload: any) {
  const sqls: string[] = []; const orig: Record<string, any> = {};
  for (const m of ['get', 'all', 'run', 'exec', 'query']) if (typeof db[m] === 'function') { orig[m] = db[m]; db[m] = (sql: any, ...a: any[]) => { sqls.push(String(sql)); return orig[m].call(db, sql, ...a); }; }
  try { return { r: await vpost(key, payload), sqls }; } finally { for (const m of Object.keys(orig)) db[m] = orig[m]; }
}
async function partyRowsCI(v: string) { return (await db.all(`SELECT visit_id, student_id FROM visit_party`)).filter((x: any) => String(x.visit_id).toLowerCase() === v.toLowerCase()); }

type Setup = { token: string; v: string; del: string; d: string | null; sess: string; student: string; refused: boolean };
const SETUPS: Record<string, () => Promise<Setup>> = {
  P0: async () => { const v = await visit([A]); const d = await dismissal(A, v); const del = await delegation(A); return { token: await pass(del), v, del, d, sess: await visitSession(v), student: A, refused: false }; },
  i: async () => { const v = await visit([B]); await dismissal(B, v); const del = await delegation(A); return { token: await pass(del), v, del, d: null, sess: await visitSession(v), student: A, refused: true }; },
  'ii-a': async () => { const sid = await session(); const v = await visit([A], sid); const vC = await visit([A], sid); /* ADAPT one-session-per-date (P2-125s) */ const d = await dismissal(A, vC); const del = await delegation(A); return { token: await pass(del), v, del, d, sess: await visitSession(v), student: A, refused: true }; },
  'ii-c': async () => { const sid = await session(); const vC = await visit([A], sid); const v = await visit([A], sid); /* ADAPT one-session-per-date (P2-125s) */ const d = await dismissal(A, vC); const del = await delegation(A); const t = await pass(del); const q = await validate(t, vC); const r = await reserve(del, A, vC); const c = await commit(del, String(r.json().reservationId)); assert.equal(c.statusCode, 200, `ii-c setup ${cm(q)} ${cm(r)} ${cm(c)}`); return { token: t, v, del, d, sess: await visitSession(v), student: A, refused: true }; },
  iii: async () => { const v = await visit([A]); const d = await dismissal(A, null); const del = await delegation(A); await db.run(`DELETE FROM visit_student WHERE visit_id = ? AND student_id = ?`, [v, A]); return { token: await pass(del), v, del, d, sess: await visitSession(v), student: A, refused: true }; },
  v: async () => { const v = await visit([A]); const d = await dismissal(A, v); const del = await delegation(A); await db.run(`INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, visit_version) VALUES (?, ?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, ENH(), v, RCC]); return { token: await pass(del), v, del, d, sess: await visitSession(v), student: A, refused: true }; },
  vi: async () => { const S2 = await session(IDS.schoolOak, '2027-04-01'); const v = await visit([A], S2); const d = await dismissal(A, v, S2); const del = await delegation(A); await db.run(`UPDATE delegation SET school_date = ? WHERE id = ?`, [SEED_SCHOOL_DATE, del]); /* ADAPT (P2-125s): restore the case's ORIGINAL date semantics - the grant is for the SEED date; session() now sets lastSessionDate to the fresh session date (one-session-per-date) */ return { token: await pass(del), v, del, d, sess: S2, student: A, refused: true }; },
  'vi-b': async () => { const S2 = await session(IDS.schoolOak, '2027-04-02'); const v = await visit([A], S2); const vO = await visit([A], S2); const d = await dismissal(A, vO, S2); const del = await delegation(A); await db.run(`UPDATE delegation SET school_date = ? WHERE id = ?`, [SEED_SCHOOL_DATE, del]); /* ADAPT (P2-125s): restore the case's ORIGINAL date semantics - the grant is for the SEED date; session() now sets lastSessionDate to the fresh session date (one-session-per-date) */ return { token: await pass(del), v, del, d, sess: S2, student: A, refused: true }; },
  'v+vi': async () => { const S2 = await session(IDS.schoolOak, '2027-04-03'); const v = await visit([A], S2); const d = await dismissal(A, v, S2); const del = await delegation(A); await db.run(`UPDATE delegation SET school_date = ? WHERE id = ?`, [SEED_SCHOOL_DATE, del]); /* ADAPT (P2-125s): restore the case's ORIGINAL date semantics - the grant is for the SEED date; session() now sets lastSessionDate to the fresh session date (one-session-per-date) */ await db.run(`INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, visit_version) VALUES (?, ?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, S2, v, RCC]); return { token: await pass(del), v, del, d, sess: S2, student: A, refused: true }; },
  'P0-unbound': async () => { const v = await visit([A]); const d = await dismissal(A, null); const del = await delegation(A); return { token: await pass(del), v, del, d, sess: await visitSession(v), student: A, refused: false }; },
  X1: async () => { const pS = await session(IDS.schoolPine); const v = await visit([C], pS, IDS.schoolPine); await dismissal(C, v, pS, IDS.schoolPine); const del = await delegation(A); return { token: await pass(del), v, del, d: null, sess: ENH(), student: A, refused: true }; },
};
// seeded visitOakEnhanced + Jordan dismissal bound to it (Architect's reproduction); validate-only (no downstream) so every variant sees identical state
(SETUPS as any)['seeded'] = async () => { const v = IDS.visitOakEnhanced; await db.run(`DELETE FROM visit_party WHERE visit_id = ?`, [v]); /* ADAPT Q3/O2 (P2-125s): each variant starts from a visit with no recorded party (an ordinary 2nd party is now refused VISIT_PARTY_CONFLICT; the shared seed visit would otherwise carry the previous variant's party) */ const d = await dismissal(A, v); const del = await delegation(A); await db.run(`UPDATE delegation SET school_date = ? WHERE id = ?`, [SEED_SCHOOL_DATE, del]); /* ADAPT (P2-125s): restore the case's ORIGINAL date semantics - the grant is for the SEED date; session() now sets lastSessionDate to the fresh session date (one-session-per-date) */ return { token: await pass(del), v, del, d, sess: await visitSession(v), student: A, refused: false, noDown: true }; };
const SUMMARY: string[] = [];
const OUTCOME: Record<string, Record<string, { status: number; code: string; valid: boolean; domainWrites: string[] }>> = {};
/** handoff with the path id as given (any case), version read via the canonical lower-case id */
const handoffAs = async (pathId: string, d: string, v: string, extra: object = {}) => post(`/v1/dismissals/${pathId}/handoff`, RCC, { expectedVersion: Number((await dRow(d)).version), visitId: v, ...extra });

describe(`P2-112s case-variant matrix (${DRIVER}, expect=${EXPECT})`, { concurrency: 1 }, () => {
  before(async () => {
    db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready(); TABLES = await listTables();
    const raw = await db.get(`SELECT id FROM vehicle_visit WHERE id = ?`, [IDS.visitOakEnhanced.toUpperCase()]);
    note(`root-cause probe: SELECT ... FROM vehicle_visit WHERE id = <UPPER seeded visit> -> ${raw ? `FOUND, returned id ${String(raw.id) === IDS.visitOakEnhanced ? 'lower-case canonical' : mask(String(raw.id))}` : 'NOT FOUND'} (${DRIVER === 'sqljs' ? 'TEXT exact compare' : 'uuid column: text literal cast to uuid, case-insensitive'})`);
  });
  after(async () => { note(`SUMMARY ${SUMMARY.join(' ; ')}`); await app?.close(); await db?.close(); await probeDrop(); });

  for (const c of Object.keys(SETUPS)) for (const vn of Object.keys(VARIANTS)) {
    it(`${c} x ${vn}`, async () => {
      const s = await SETUPS[c](); const vv = VARIANTS[vn](s.v); const key = randomUUID();
      if (vn !== 'lower') { assert.notEqual(vv, s.v, `${c} x ${vn}: generated visit id has no a-f letters, variant would be a no-op (rerun)`); if (vn === 'mixed' && (s.v.match(/[a-f]/g) ?? []).length > 1) assert.ok(vv !== vv.toUpperCase(), 'mixed must contain both cases'); }
      const prBefore = (await partyRowsCI(s.v)).length;
      const s0 = await snap(); const { r, sqls } = await spiedValidate(key, { opaqueToken: s.token, visitId: vv }); const s1 = await snap(); const ch = changed(s0, s1);
      const idem = await db.all(`SELECT key FROM idempotency_record WHERE key = ?`, [key]);
      const pr = await partyRowsCI(s.v); const stored = pr.map((x: any) => (String(x.visit_id) === s.v ? 'lower' : String(x.visit_id) === s.v.toUpperCase() ? 'UPPER' : 'other')).join(',') || 'none';
      // idempotency interplay: same key re-sent with the lower-case id
      const again = vn === 'lower' ? null : await vpost(key, { opaqueToken: s.token, visitId: s.v });
      // downstream with lower-case ids (does a party row written via a case variant count as bound?)
      let down = '';
      const domainSql = sqls.filter((q) => DOMAIN.test(q)).length; let j: any = {}; try { j = r.json(); } catch {}
      const line = `${c} x ${vn}: ${r.statusCode} ${j.code ?? j.reasonCode ?? (j.valid ? 'valid' : '?')} valid=${j.valid} neutral=${r.body === NEUTRAL_S} domainSql=${domainSql} writes=[${ch}] idem=${idem.length} visit_party(stored)=${stored}` + (again ? ` | sameKey->lower ${again.statusCode}/${again.json().code ?? (again.json().valid ? 'valid' : again.json().reasonCode)}${again.json().replay ? '(replay)' : ''}` : '');
      if (!s.refused && !(s as any).noDown) {
        const rv = await reserve(s.del, A, s.v, s.sess); const cc = rv.statusCode === 200 ? await commit(s.del, String(rv.json().reservationId)) : rv; const vr = await verify(s.v, `p2112s-case-${vn}`); const h = await handoff(s.d!, s.v, { verificationId: vid(vr) });
        down = ` | lower-case downstream reserve ${cm(rv)} commit ${cm(cc)} handoff ${cm(h)}`;
      } else if (s.refused) {
        const rv = await reserve(s.del, s.student, vv, s.sess); const rl = await reserve(s.del, s.student, s.v, s.sess); const h = s.d ? await handoff(s.d, vv) : null;
        down = ` | downstream reserve(${vn}) ${cm(rv)} reserve(lower) ${cm(rl)}${h ? ` handoff(${vn}) ${cm(h)}` : ''}`;
        for (const x of [rv, rl, h].filter(Boolean)) assert.ok(x.statusCode >= 400 && x.statusCode < 500, `${c} x ${vn}: downstream not refused: ${down}`);
      }
      (OUTCOME[c] ??= {})[vn] = { status: r.statusCode, code: String(j.code ?? j.reasonCode ?? (j.valid ? 'valid' : '?')), valid: j.valid === true, domainWrites: ch.filter((t) => t !== 'idempotency_record') };
      note(mask(line + down)); SUMMARY.push(`${c}/${vn}=${r.statusCode}/${j.code ?? j.reasonCode ?? (j.valid ? 'valid' : '?')}${pr.length ? `/party:${stored}` : ''}`);
      assert.ok(r.statusCode < 500, '5xx');
      if (vn === 'lower') {
        if (s.refused) { assert.equal(r.body, NEUTRAL_S, `${c} lower: not neutral`); assert.deepEqual(ch, ['idempotency_record'], `${c} lower: writes`); }
        else { assert.equal(j.valid, true); assert.equal(pr.length - prBefore, 1, 'exactly one new party row'); if (!(s as any).noDown) assert.ok(down.includes('handoff 200'), `P0 lower downstream: ${down}`); }
      } else if (EXPECT === 'reject422') {
        assert.equal(r.statusCode, 422, `${c} x ${vn}: expected 422`); assert.equal(j.code, 'VALIDATION');
        assert.equal(domainSql, 0, `${c} x ${vn}: domain SQL before 422`); assert.deepEqual(ch, [], `${c} x ${vn}: writes`); assert.equal(idem.length, 0, 'idempotency record for 422');
        assert.ok(!r.body.includes(vv), 'input echoed'); if (again) assert.equal(again.statusCode, 200, 'same key after 422 must be a fresh evaluation');
      } else {
        assert.equal(r.statusCode, 200); assert.equal(r.body, NEUTRAL_S, `${c} x ${vn}: claim says neutral WRONG_SCOPE on every driver, got ${mask(r.body)} writes=[${ch}]`);
        assert.deepEqual(ch, ['idempotency_record'], `${c} x ${vn}: domain writes`); if (again) assert.equal(again.json().code, 'IDEMPOTENCY_KEY_REUSE');
      }
    });
  }

  it('twin compare: each UPPER/mixed outcome vs its lower-case twin (binding bypass = lower refuses/no-write but variant valid or writes)', () => {
    const rows: string[] = []; const bypass: string[] = [];
    for (const [c, o] of Object.entries(OUTCOME)) for (const vn of ['upper', 'mixed']) {
      const lo = o.lower, x = o[vn]; if (!lo || !x) continue;
      const same = lo.status === x.status && lo.code === x.code && lo.valid === x.valid && lo.domainWrites.join() === x.domainWrites.join();
      rows.push(`${c}/${vn}: lower=${lo.status}/${lo.code}/w[${lo.domainWrites}] ${vn}=${x.status}/${x.code}/w[${x.domainWrites}] ${same ? 'SAME' : 'DIFF'}`);
      if ((x.valid && !lo.valid) || (x.domainWrites.length > lo.domainWrites.length)) bypass.push(`${c}/${vn}`);
    }
    note(`TWINS ${rows.join(' | ')}`); note(`TWINS bypass=[${bypass}]`);
    assert.deepEqual(bypass, [], 'BINDING BYPASS: a case variant validated or wrote where its lower-case twin did not');
  });

  it('other ids in case variants on reserve/commit/handoff (delegation path, studentId, sessionId, reservationId path/body, dismissal path, visitId): never 5xx, never a release on a refused case, P0 recorded', async () => {
    const out: string[] = [];
    // P0 with lower validate, then each downstream call with an UPPER id first (recorded), then lower to finish
    const v = await visit([A]); const d = await dismissal(A, v); const del = await delegation(A); const t = await pass(del);
    assert.equal((await validate(t, v)).json().valid, true);
    const U = (x: string) => x.toUpperCase();
    const rDel = await reserve(U(del), A, v); out.push(`reserve path delegationId UPPER ${cm(rDel)}`);
    const rStu = U(A) === A ? null : await reserve(del, U(A), v); out.push(rStu ? `reserve studentId UPPER ${cm(rStu)}` : 'reserve studentId UPPER n/a (seeded Jordan id 44444444-...-444444444404 has no a-f letters; code path authorizationProtocolService.ts:732 is a JS !== compare -> fails closed with STUDENT_MISMATCH)');
    const rSes = await reserve(del, A, v, U(ENH())); out.push(`reserve sessionId UPPER ${cm(rSes)}`);
    const rVis = await reserve(del, A, U(v)); out.push(`reserve visitId UPPER ${cm(rVis)}`);
    const okR = [rDel, rStu, rSes, rVis].filter(Boolean).find((x) => x.statusCode === 200) ?? (await reserve(del, A, v)); const rid = String(okR.json().reservationId);
    out.push(`reservation used: ${okR === rDel ? 'UPPER path' : okR === rStu ? 'UPPER studentId' : okR === rSes ? 'UPPER sessionId' : okR === rVis ? 'UPPER visitId' : 'lower'}`);
    const cDel = await commit(U(del), rid); out.push(`commit path delegationId UPPER ${cm(cDel)}`);
    const cRid = cDel.statusCode === 200 ? cDel : await commit(del, U(rid)); if (cRid !== cDel) out.push(`commit reservationId UPPER ${cm(cRid)}`);
    const cFin = [cDel, cRid].find((x) => x.statusCode === 200) ?? (await commit(del, rid)); out.push(`commit final ${cm(cFin)}`);
    const vU = await verify(U(v), 'p2112s-case-other-U'); out.push(`driver-verifications path visitId UPPER ${cm(vU)}`);
    const vr = await verify(v, 'p2112s-case-other');
    const hVid = await handoffAs(d, d, v, { verificationId: U(vid(vr)) }); out.push(`handoff verificationId UPPER ${cm(hVid)}`);
    const hP = hVid.statusCode === 200 ? hVid : await handoffAs(U(d), d, v, { verificationId: vid(vr) }); out.push(hP === hVid ? 'handoff path dismissalId UPPER skipped (released via UPPER verificationId)' : `handoff path dismissalId UPPER ${cm(hP)}`);
    const hV = hP.statusCode === 200 ? hP : await handoff(d, U(v), { verificationId: vid(vr) }); if (hV !== hP) out.push(`handoff body visitId UPPER ${cm(hV)}`);
    const hF = [hP, hV].find((x) => x.statusCode === 200) ?? (await handoff(d, v, { verificationId: vid(vr) })); out.push(`handoff final ${cm(hF)}`);
    const rr = await db.all(`SELECT * FROM release_reservation`); const mine = rr.filter((x: any) => String(x.id).toLowerCase() === rid.toLowerCase());
    out.push(`release_reservation stored student_id=${mine.map((x: any) => (String(x.student_id) === A ? 'lower' : String(x.student_id) === A.toUpperCase() ? 'UPPER' : 'other')).join(',')} visit_id=${mine.map((x: any) => (String(x.visit_id) === v ? 'lower' : 'other')).join(',')}`);
    const dd = await dRow(d); out.push(`dismissal final state=${dd.state} release_commit_id=${dd.release_commit_id ? 'set' : 'null'}`);
    const pr = await partyRowsCI(v); out.push(`visit_party rows for P0 visit=${pr.length} stored=${pr.map((x: any) => (String(x.visit_id) === v ? 'lower' : 'NONLOWER')).join(',')}`);
    for (const x of [rDel, rStu, rSes, rVis, cDel, cRid, vU, hVid, hP, hV].filter(Boolean) as any[]) assert.ok(x.statusCode < 500, `5xx in other-id variants: ${out.join(' | ')}`);
    // refused case ii-a: every downstream id-case combo must refuse
    const s = await SETUPS['ii-a'](); const refusals = [await gReserve(U(s.v), A), await gReserve(s.v, A), await reserve(U(s.del), A, s.v), await reserve(s.del, A, U(s.v)), await reserve(s.del, A, s.v, U(ENH())), await handoff(s.d!, U(s.v)), await handoffAs(U(s.d!), s.d!, s.v)];
    out.push(`ii-a downstream case combos: ${refusals.map(cm).join(', ')}`);
    note(mask(`OTHER-IDS ${out.join(' | ')}`));
    for (const x of refusals) assert.ok(x.statusCode >= 400 && x.statusCode < 500, 'ii-a downstream not refused');
    assert.equal(hF.statusCode, 200, 'P0 release must still complete with lower-case ids');
  });
});
