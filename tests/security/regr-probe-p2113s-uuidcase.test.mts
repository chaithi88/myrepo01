/** ADAPT P2-125s @ a2227ecb: session() uses unique school_date (migration 0019).
 * Assertions not relaxed. */
/** P2-112s addition (Coordinator steering 15:44 CDT): backlog P2-113 /i UUID regexes outside validate.
 * guardianArrivalService.ts:24 (visitId path, studentId, guardianUserId), dismissalService.ts:85 (hold responsibleStaffId),
 * pickupPlanService.ts:679 (cancel changeRequestId path). exceptionsService.ts:2181 (eligible-owners, read-only) is covered by code read.
 * Every case: fresh fixture per variant, lower-case twin vs UPPER/mixed/per-field-UPPER. FAIL LOUD if a variant is MORE permissive than
 * its lower twin (2xx where the twin refused, or a domain write the twin did not make), or on any 5xx. Synthetic/local only, no product code. */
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


const MODE = process.env.PROBE_MODE ?? 'post'; const POST = MODE === 'post';
const UUIDRE = /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/i;
const NAMES = /Jordan|Bob|Carol|Riley|Avery|Alice|Synthetic|P2108s|SYN-|room-/i;
const NEUTRAL = { valid: false, reasonCode: 'WRONG_SCOPE', message: 'Visit not found in school scope', delegationId: null, studentId: null, state: null, authorizationRevision: null, consumed: false };
const NEUTRAL_S = JSON.stringify(NEUTRAL);
const canon = (b: any) => { if (b && typeof b === 'object') b = JSON.stringify(b); try { const f = (x: any): any => Array.isArray(x) ? x.map(f) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, f(x[k])])) : x; return JSON.stringify(f(JSON.parse(b))); } catch { return b; } };
const RES: string[] = [];
const rec = (c: string, s: string) => { RES.push(c); note(`${c} :: ${s}`); };



const uidL = () => { for (;;) { const u = randomUUID(); if ((u.match(/[a-f]/g) ?? []).length >= 2) return u; } };
const UP = (s: string) => s.toUpperCase();
const MIX = (u: string) => { let n = 0; return u.split('').map((c) => (/[a-f]/.test(c) ? (n++ % 2 ? c : c.toUpperCase()) : c)).join(''); };
const DOMAIN_T = ['visit_party', 'audit_event', 'student_dismissal', 'pickup_plan_change_request', 'outbox_event', 'idempotency_record'];
async function counts() { const o: Record<string, string> = {}; for (const t of DOMAIN_T) { try { const rows = await db.all(`SELECT * FROM ${t}`); o[t] = JSON.stringify(rows.map((r: any) => JSON.stringify(r)).sort()); } catch { o[t] = 'n/a'; } } return o; }
const diffT = (a: any, b: any) => Object.keys(a).filter((k) => a[k] !== b[k]);
const OUT: string[] = []; const BAD: string[] = [];
let C0: any = null; const mark = async () => { C0 = await counts(); };
const outc = (r: any) => { let j: any = {}; try { j = r.json(); } catch {} return `${r.statusCode}/${j.code ?? (j.created === true ? 'created' : j.created === false ? 'existing' : 'ok')}`; };
/** run variants on fresh fixtures; compare each with the lower twin */
async function twins(label: string, variants: string[], once: (vn: string) => Promise<{ r: any; extra?: string }>) {
  const res: Record<string, { r: any; w: string[]; extra: string }> = {};
  for (const vn of variants) { C0 = null; const { r, extra } = await once(vn); if (!C0) throw new Error(`${label}/${vn}: mark() not called`); const c1 = await counts(); res[vn] = { r, w: diffT(C0, c1), extra: extra ?? '' }; }
  const lo = res.lower; const line: string[] = [];
  for (const vn of variants) {
    const x = res[vn]; line.push(`${vn}=${outc(x.r)} w[${x.w}]${x.extra ? ' ' + x.extra : ''}`);
    if (x.r.statusCode >= 500) BAD.push(`${label}/${vn}: 5xx ${x.r.body.slice(0, 160)}`);
    if (vn === 'lower') continue;
    const dom = (w: string[]) => w.filter((t) => t !== 'idempotency_record');
    if (x.r.statusCode < 300 && lo.r.statusCode >= 400) BAD.push(`${label}/${vn}: variant ${outc(x.r)} but lower twin ${outc(lo.r)}`);
    const extraW = dom(x.w).filter((t) => !dom(lo.w).includes(t)); if (extraW.length) BAD.push(`${label}/${vn}: variant wrote [${extraW}] that lower twin did not`);
  }
  const l = `${label}: ${line.join(' | ')}`; OUT.push(l); note(l.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>'));
  return res;
}
async function student() { const id = uidL(); await db.run(`INSERT INTO student (id, tenant_id, school_id, display_name) VALUES (?, ?, ?, 'P2-113 synthetic')`, [id, IDS.tenant, IDS.schoolOak]); return id; }
async function guardianL(stu: string, restricted = false, school = IDS.schoolOak) {
  const id = uidL();
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-113 guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
    VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, ?)`, [randomUUID(), IDS.tenant, school, id, stu, permVal(['view_today', 'create_delegation', 'request_plan_change']), restricted ? 'synthetic-restriction' : null]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, school, id, JSON.stringify(['guardian'])]);
  return id;
}
async function userL(roles: string[], school = IDS.schoolOak, deactivated = false) {
  const id = uidL();
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-113 staff', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version${deactivated ? ', deactivated_at' : ''}) VALUES (?, ?, ?, ?, ?, 1${deactivated ? ", '2026-10-01T00:00:00.000Z'" : ''})`, [randomUUID(), IDS.tenant, school, id, JSON.stringify(roles)]);
  return id;
}
const PICK = () => VER; // enhanced_verifier is a GUARDIAN_ARRIVAL_ROLE
const arrive = (v: string, studentId: string, guardianUserId: string) => post(`/v1/visits/${v}/guardian-arrival`, PICK(), { studentId, guardianUserId });
const GVAR = ['lower', 'visitUP', 'studentUP', 'guardianUP', 'allUP', 'allMixed'];
const gApply = (vn: string, v: string, s: string, g: string) => vn === 'visitUP' ? [UP(v), s, g] : vn === 'studentUP' ? [v, UP(s), g] : vn === 'guardianUP' ? [v, s, UP(g)] : vn === 'allUP' ? [UP(v), UP(s), UP(g)] : vn === 'allMixed' ? [MIX(v), MIX(s), MIX(g)] : [v, s, g];
const storedCase = async (v: string) => { const rows = (await db.all(`SELECT visit_id, student_id, guardian_user_id FROM visit_party`)).filter((x: any) => String(x.visit_id).toLowerCase() === v); return rows.map((x: any) => [x.visit_id, x.student_id, x.guardian_user_id].every((y: any) => String(y) === String(y).toLowerCase()) ? 'lower' : 'NONLOWER').join(',') || 'none'; };
const auditCase = async () => { const a = await db.get(`SELECT after_state FROM audit_event WHERE action = 'guardian_arrival_confirm' ORDER BY recorded_at DESC LIMIT 1`); const s = a ? (typeof a.after_state === 'string' ? a.after_state : JSON.stringify(a.after_state)) : ''; return /[A-F]/.test(s.replace(/"(actorRole|source)":"[^"]*"/g, '')) ? 'audit.after_state has NON-lower ids' : 'audit lower'; };

describe(`P2-113 /i UUID regex audit (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready(); });
  after(async () => { note(`BAD=${JSON.stringify(BAD)}`); await app?.close(); await db?.close(); await probeDrop(); });

  const G: Record<string, (vn: string) => Promise<{ r: any; extra?: string }>> = {
    'G1 unbound dismissal': async (vn) => { const s = await student(); const g = await guardianL(s); const v = await visit([s]); await dismissal(s, null); await mark(); const r = await arrive(...(gApply(vn, v, s, g) as [string, string, string])); return { r, extra: `stored=${await storedCase(v)} ${r.statusCode < 300 ? await auditCase() : ''}` }; },
    'G2 dismissal bound to this visit': async (vn) => { const s = await student(); const g = await guardianL(s); const v = await visit([s]); await dismissal(s, v); await mark(); const r = await arrive(...(gApply(vn, v, s, g) as [string, string, string])); return { r, extra: `stored=${await storedCase(v)}` }; },
    'G3 dismissal bound elsewhere': async (vn) => { const s = await student(); const g = await guardianL(s); const v = await visit([s]); const o = await visit([s]); await dismissal(s, o); await mark(); const r = await arrive(...(gApply(vn, v, s, g) as [string, string, string])); return { r, extra: `stored=${await storedCase(v)}` }; },
    'G4 disassociated visit': async (vn) => { const s = await student(); const g = await guardianL(s); const v = await visit([s]); await dismissal(s, v); await db.run(`INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, visit_version) VALUES (?, ?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, ENH(), v, RCC]); await mark(); const r = await arrive(...(gApply(vn, v, s, g) as [string, string, string])); return { r, extra: `stored=${await storedCase(v)}` }; },
    'G5 restricted guardian': async (vn) => { const s = await student(); const g = await guardianL(s, true); const v = await visit([s]); await dismissal(s, null); await mark(); const r = await arrive(...(gApply(vn, v, s, g) as [string, string, string])); return { r, extra: `stored=${await storedCase(v)}` }; },
    'G6 guardian not linked': async (vn) => { const s = await student(); const s2 = await student(); const g = await guardianL(s2); const v = await visit([s]); await dismissal(s, null); await mark(); const r = await arrive(...(gApply(vn, v, s, g) as [string, string, string])); return { r, extra: `stored=${await storedCase(v)}` }; },
    'G7 student not on visit': async (vn) => { const s = await student(); const g = await guardianL(s); const v = await visit([B]); await dismissal(s, null); await mark(); const r = await arrive(...(gApply(vn, v, s, g) as [string, string, string])); return { r, extra: `stored=${await storedCase(v)}` }; },
    'G8 existing row, same guardian (2nd call is the variant)': async (vn) => { const s = await student(); const g = await guardianL(s); const v = await visit([s]); await dismissal(s, null); const r0 = await arrive(v, s, g); assert.equal(r0.statusCode, 200, 'G8 setup'); await mark(); const r = await arrive(...(gApply(vn, v, s, g) as [string, string, string])); return { r, extra: `stored=${await storedCase(v)}` }; },
    'G9 existing row, other guardian (variant is the 2nd guardian)': async (vn) => { const s = await student(); const g1 = await guardianL(s); const g2 = await guardianL(s); const v = await visit([s]); await dismissal(s, null); assert.equal((await arrive(v, s, g1)).statusCode, 200); await mark(); const r = await arrive(...(gApply(vn, v, s, g2) as [string, string, string])); return { r, extra: `stored=${await storedCase(v)}` }; },
    'G10 cross-school guardian': async (vn) => { const s = await student(); const g = await guardianL(s, false, IDS.schoolPine); const v = await visit([s]); await dismissal(s, null); await mark(); const r = await arrive(...(gApply(vn, v, s, g) as [string, string, string])); return { r, extra: `stored=${await storedCase(v)}` }; },
  };
  for (const [label, fn] of Object.entries(G)) it(`guardian-arrival ${label}`, async () => { await twins(`guardian-arrival ${label}`, GVAR, fn); });

  it('GET guardians list: lower vs UPPER path ids (read-only)', async () => {
    const s = await student(); const g = await guardianL(s); const v = await visit([s]); await dismissal(s, null); await arrive(v, s, g);
    await twins('GET guardians', ['lower', 'visitUP', 'studentUP', 'allUP'], async (vn) => {
      const [vv, ss] = vn === 'visitUP' ? [UP(v), s] : vn === 'studentUP' ? [v, UP(s)] : vn === 'allUP' ? [UP(v), UP(s)] : [v, s];
      await mark(); const r = await app.inject({ method: 'GET', url: `/v1/visits/${vv}/students/${ss}/guardians`, headers: authHeaders(VER, IDS.schoolOak, randomUUID()) });
      let j: any = {}; try { j = r.json(); } catch {}
      return { r, extra: `partyRecorded=${j.partyRecorded} arrivalConfirmed=${(j.guardians ?? []).map((x: any) => x.arrivalConfirmed).join(',')}` };
    });
  });

  const hold = (d: string, staff: string, key = randomUUID(), pathD = d) => dRow(d).then((row: any) => app.inject({ method: 'POST', url: `/v1/dismissals/${pathD}/hold`, headers: authHeaders(RCC, IDS.schoolOak, key), payload: { expectedVersion: Number(row.version), reason: 'p2113 synthetic', responsibleStaffId: staff } }));
  const HSTAFF: Record<string, () => Promise<string>> = {
    'active staff': () => userL(['pickup_staff']),
    'deactivated staff': () => userL(['pickup_staff'], IDS.schoolOak, true),
    'other-school staff': () => userL(['pickup_staff'], IDS.schoolPine),
    'non-staff (guardian role)': () => userL(['guardian']),
    'unknown id': async () => uidL(),
  };
  for (const [label, mk] of Object.entries(HSTAFF)) it(`hold responsibleStaffId: ${label}`, async () => {
    await twins(`hold responsibleStaffId ${label}`, ['lower', 'UPPER', 'mixed'], async (vn) => {
      const s = await student(); const v = await visit([s]); const d = await dismissal(s, v); const st = await mk();
      await mark(); const r = await hold(d, vn === 'UPPER' ? UP(st) : vn === 'mixed' ? MIX(st) : st);
      const row = await db.get(`SELECT held_responsible_staff_id, hold_disposition FROM student_dismissal WHERE id = ?`, [d]); const h = row.held_responsible_staff_id; return { r, extra: `stored=${h == null ? 'null' : String(h) === st ? 'lower' : 'NONLOWER'} hold=${row.hold_disposition}` };
    });
  });
  it('hold: dismissalId path UPPER + same Idempotency-Key cross-case', async () => {
    await twins('hold dismissalId path', ['lower', 'UPPER'], async (vn) => {
      const s = await student(); const v = await visit([s]); const d = await dismissal(s, v); const st = await userL(['pickup_staff']);
      await mark(); const r = await hold(d, st, randomUUID(), vn === 'UPPER' ? UP(d) : d); return { r };
    });
    const s = await student(); const v = await visit([s]); const d = await dismissal(s, v); const st = await userL(['pickup_staff']); const key = randomUUID();
    const r1 = await hold(d, st, key); const r2 = await app.inject({ method: 'POST', url: `/v1/dismissals/${UP(d)}/hold`, headers: authHeaders(RCC, IDS.schoolOak, key), payload: { expectedVersion: 1, reason: 'p2113 synthetic', responsibleStaffId: st } });
    const recs = (await db.all(`SELECT target FROM idempotency_record WHERE key = ?`, [key])).length; const audits = (await db.all(`SELECT id FROM audit_event WHERE entity_id = ? AND action = 'hold_dismissal'`, [d])).length;
    const l = `hold same key lower then UPPER path: ${outc(r1)} then ${outc(r2)} idemRecords=${recs} holdAudits=${audits}`; OUT.push(l); note(l);
    if (audits > 1) BAD.push('hold executed twice via cross-case same key');
    if (r2.statusCode >= 500) BAD.push('hold cross-case 5xx');
  });

  async function changeReq(stu: string, by: string) { const id = uidL(); await db.run(`INSERT INTO pickup_plan_change_request (id, tenant_id, school_id, student_id, plan_date, requested_by_user_id, from_method, to_method, disposition, cutoff_class, reason, version) VALUES (?, ?, ?, ?, ?, ?, 'car', 'bus', 'pending_school_review', 'cutoff-passed-school-review', 'p2113 synthetic', 1)`, [id, IDS.tenant, IDS.schoolOak, stu, SEED_SCHOOL_DATE, by]); return id; }
  const cancel = (id: string, actor: string, key = randomUUID()) => app.inject({ method: 'POST', url: `/v1/pickup-plan-change-requests/${id}/cancel`, headers: authHeaders(actor, IDS.schoolOak, key), payload: { expectedVersion: 1, reason: 'p2113' } });
  const disp = async (id: string) => String((await db.get(`SELECT disposition FROM pickup_plan_change_request WHERE id = ?`, [id]))?.disposition);
  it('pickup-plan cancel: own request / other guardian request / restricted guardian / admin, lower vs UPPER/mixed path', async () => {
    const V3 = ['lower', 'UPPER', 'mixed'] as const; const P = (vn: string, id: string) => (vn === 'UPPER' ? UP(id) : vn === 'mixed' ? MIX(id) : id);
    await twins('cancel own request', [...V3], async (vn) => { const s = await student(); const g = await guardianL(s); const id = await changeReq(s, g); await mark(); const r = await cancel(P(vn, id), g); return { r, extra: `disp=${await disp(id)}` }; });
    await twins('cancel OTHER guardian request', [...V3], async (vn) => { const s = await student(); const g1 = await guardianL(s); const g2 = await guardianL(s); const id = await changeReq(s, g1); await mark(); const r = await cancel(P(vn, id), g2); return { r, extra: `disp=${await disp(id)}` }; });
    await twins('cancel request of unrelated student', [...V3], async (vn) => { const s = await student(); const s2 = await student(); const g1 = await guardianL(s); const g2 = await guardianL(s2); const id = await changeReq(s, g1); await mark(); const r = await cancel(P(vn, id), g2); return { r, extra: `disp=${await disp(id)}` }; });
    await twins('cancel by admin', [...V3], async (vn) => { const s = await student(); const g = await guardianL(s); const id = await changeReq(s, g); await mark(); const r = await cancel(P(vn, id), IDS.userOakAdmin); return { r, extra: `disp=${await disp(id)}` }; });
    const s = await student(); const g = await guardianL(s); const id = await changeReq(s, g); const key = randomUUID();
    const r1 = await cancel(id, g, key); const r2 = await cancel(UP(id), g, key);
    const recs = (await db.all(`SELECT target FROM idempotency_record WHERE key = ?`, [key])).length; const ob = (await db.all(`SELECT * FROM outbox_event`)).filter((x: any) => JSON.stringify(x).toLowerCase().includes(id)).length;
    const l = `cancel same key lower then UPPER path: ${outc(r1)} then ${outc(r2)} idemRecords=${recs} outboxForRequest=${ob} disp=${await disp(id)}`; OUT.push(l); note(l);
    if (r2.statusCode >= 500) BAD.push('cancel cross-case 5xx'); if (r2.statusCode < 300 && ob > 1) BAD.push('cancel executed twice via cross-case same key');
  });

  it('verdict: no variant more permissive than its lower twin, no 5xx', () => { assert.deepEqual(BAD, [], BAD.join(' ; ')); });
});
