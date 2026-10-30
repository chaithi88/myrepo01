import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2112s-e87/services/cloud-api';
const { seedSyntheticFixture, SEED_SCHOOL_DATE } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('./probe-db.mts');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const H = (t: string) => createHash('sha256').update(t).digest('hex');
let db: any, app: any;
const RILEY = IDS.studentRiley; const RCC = IDS.userOakRcc; const VER = IDS.userOakVerifier; const OAK = IDS.schoolOak;
const note = (s: string) => console.log(`PROBE[${DRIVER}] ${s}`);
const cm = (r: any) => { try { const j = r.json(); return `${r.statusCode}/${j.code ?? (j.valid === true ? 'valid' : j.valid === false ? j.reasonCode : 'ok')}`; } catch { return `${r.statusCode}/non-json`; } };
const permsCol = () => (DRIVER === 'sqljs' ? 'permissions_json' : 'permissions');
const permVal = (p: string[]) => (DRIVER === 'sqljs' ? JSON.stringify(p) : p);
const postK = (url: string, actor: string, body: object, key = randomUUID()) => app.inject({ method: 'POST', url, headers: authHeaders(actor, OAK, key), payload: body });
const BAD: string[] = []; const ROWS: string[] = [];
const fail = (s: string) => { BAD.push(s); note(`!!! ${s}`); };

let lanes = 0;
async function session(date = SEED_SCHOOL_DATE) {
  const id = randomUUID(); const lane = `LX${lanes++}`;
  await db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, 'ENHANCED_SECURITY', 1, 'active', 1)`, [id, IDS.tenant, OAK, date]);
  await db.run(`INSERT INTO lane (id, school_id, session_id, capacity) VALUES (?, ?, ?, 6)`, [lane, OAK, id]);
  return id;
}
async function visit(sessionId: string, students = [RILEY]) {
  const id = randomUUID();
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [id, IDS.tenant, OAK, sessionId]);
  for (const s of students) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, s]);
  return id;
}
async function dismissal(sessionId: string, visitId: string | null) {
  const id = randomUUID();
  await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`, [id, IDS.tenant, OAK, sessionId, RILEY, visitId]);
  return id;
}
async function guardian() {
  const id = randomUUID();
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-114s guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
    VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`, [randomUUID(), IDS.tenant, OAK, id, RILEY, permVal(['view_today', 'create_delegation', 'request_plan_change'])]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, OAK, id, JSON.stringify(['guardian'])]);
  return id;
}
async function delegation() {
  const id = randomUUID(); const now = Date.now(); const creator = await guardian();
  await db.run(`INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
    VALUES (?, ?, ?, ?, 'P2114s Delegate', '+15555550114', ?, ?, ?, ?, 1, 'active', 1)`, [id, IDS.tenant, OAK, RILEY, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator]);
  return id;
}
async function pass(del: string) { const t = `tok-${randomUUID()}`; await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, H(t)]); return t; }
const validate = (t: string, v: string) => postK('/v1/qr-presentations/validate', VER, { opaqueToken: t, visitId: v });
const reserve = (del: string, s: string, v: string, key?: string, ttlMs?: number) => postK(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: RILEY, sessionId: s, visitId: v, authorizationRevision: 1, edgeEpoch: 1, ...(ttlMs != null ? { ttlMs } : {}) }, key);
const rid = (r: any) => { try { return String(r.json().reservationId ?? ''); } catch { return ''; } };
const commit = (del: string, reservationId: string, key?: string) => postK(`/v1/delegations/${del}/commit-consumption`, RCC, { reservationId }, key);
const verify = (v: string) => postK(`/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: 'driver-riley-p2114s', approvedMethod: 'visual_id', authorizationRevision: 1 });
const vid = (r: any) => { try { const j = r.json(); return String(j.id ?? j.verificationId ?? j.verification?.id ?? ''); } catch { return ''; } };
const dVer = async (d: string) => Number((await db.get(`SELECT version FROM student_dismissal WHERE id = ?`, [d])).version);
const handoff = async (d: string, v: string, verificationId: string, key?: string) => postK(`/v1/dismissals/${d}/handoff`, RCC, { expectedVersion: await dVer(d), visitId: v, verificationId }, key);
/** verify + handoff */
const vHand = async (d: string, v: string, key?: string) => { const vr = await verify(v); return { vr, h: await handoff(d, v, vid(vr), key) }; };

type Fx = { SR: string; SS: string; VR: string; VS: string; dR: string; dS: string; del: string; tok: string };
async function fx(sameSession = false, bind = true): Promise<Fx> {
  const SR = await session(); const SS = sameSession ? SR : await session();
  const VR = await visit(SR); const VS = await visit(SS);
  const dR = await dismissal(SR, bind && !sameSession ? VR : null); const dS = sameSession ? dR : await dismissal(SS, bind ? VS : null);
  const del = await delegation(); return { SR, SS, VR, VS, dR, dS, del, tok: await pass(del) };
}
/** invariant tally for Riley on the school date (all sessions of the fixture) */
async function tally(f: Fx, label: string, responses: any[]) {
  const sess = [...new Set([f.SR, f.SS])];
  const q = (sql: string, p: any[]) => db.all(sql, p);
  const commits = (await q(`SELECT id, visit_id, session_id, release_commit_id FROM release_reservation WHERE student_id = ? AND release_commit_id IS NOT NULL`, [RILEY])).filter((r: any) => sess.includes(String(r.session_id)));
  const rels = (await q(`SELECT id, session_id, state, release_commit_id, visit_id FROM student_dismissal WHERE student_id = ? AND release_commit_id IS NOT NULL`, [RILEY])).filter((r: any) => sess.includes(String(r.session_id)));
  const g = await db.get(`SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`, [f.del]);
  const parties = (await q(`SELECT id, visit_id, delegation_id, guardian_user_id FROM visit_party WHERE student_id = ?`, [RILEY])).filter((r: any) => [f.VR, f.VS].includes(String(r.visit_id)));
  const relVisits = new Set(rels.map((r: any) => String(r.visit_id)));
  const releasingParties = parties.filter((p: any) => relVisits.has(String(p.visit_id)));
  const consumedBy = commits.filter((c: any) => String(c.release_commit_id) === String(g.consumption_release_commit_id ?? '')).length;
  const where = (v: string) => (v === f.VR ? 'VR' : v === f.VS ? 'VS' : '?');
  const s = `commits=${commits.length}[${commits.map((c: any) => where(String(c.visit_id))).join(',')}] releasedDismissals=${rels.length}[${rels.map((r: any) => `${r.session_id === f.SR ? 'SR' : 'SS'}@${where(String(r.visit_id))}:${r.state}`).join(',')}] grant=${g.state} commitsMatchingGrant=${consumedBy} visit_party=${parties.length}[${parties.map((p: any) => where(String(p.visit_id))).join(',')}] releasingParties=${releasingParties.length}`;
  if (commits.length > 1) fail(`${label}: ${commits.length} release commits for Riley on one date`);
  if (rels.length > 1) fail(`${label}: ${rels.length} released dismissals for Riley on one date`);
  if (consumedBy > 1) fail(`${label}: grant consumed by >1 commit`);
  if (releasingParties.length > 1) fail(`${label}: ${releasingParties.length} visit_party rows lead to a release`);
  for (const r of responses) if (r && r.statusCode >= 500) fail(`${label}: 5xx ${String(r.body).slice(0, 160)}`);
  return s;
}
const row = (c: string, s: string) => { ROWS.push(`${c} :: ${s}`); note(`${c} :: ${s}`); };


/** P2-114s demo reachability (throwaway DB with the seeded synthetic demo state; never the demo): can each seeded persona
 * create AND start a second ACTIVE session on the seeded active session's school date (Oak and Pine)? Record-only. */
describe(`P2-114s personas second same-date session (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready(); });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });
  it('personas', async () => {
    const act = await db.all(`SELECT school_id, school_date, status FROM dismissal_session WHERE status = 'active'`);
    note(`seeded active sessions: ${act.length} [${act.map((a: any) => `${a.school_id === OAK ? 'Oak' : 'Pine'}@${String(a.school_date).slice(0, 10)}`).join(',')}] SEED_SCHOOL_DATE=${SEED_SCHOOL_DATE}`);
    const P: Array<[string, string, string]> = [['OakRcc(rcc_operator+pickup_staff)', IDS.userOakRcc, OAK], ['OakTeacher(classroom_staff)', IDS.userOakTeacher, OAK], ['PineRcc(rcc_operator)', IDS.userPineRcc, IDS.schoolPine], ['PineRcc->Oak', IDS.userPineRcc, OAK], ['OakAdmin(school_admin)', IDS.userOakAdmin, OAK], ['OakVerifier(enhanced_verifier)', IDS.userOakVerifier, OAK], ['GuardianAvery', IDS.userOakGuardianAvery, OAK], ['GuardianCasey', IDS.userOakGuardianCasey, OAK], ['PineGuardian', IDS.userPineGuardian, IDS.schoolPine], ['OakExceptionCover(pickup_staff)', IDS.userOakExceptionCover, OAK]];
    for (const [n, u, sc] of P) {
      const c = await app.inject({ method: 'POST', url: '/v1/sessions', headers: authHeaders(u, sc, randomUUID()), payload: { schoolId: sc, schoolDate: SEED_SCHOOL_DATE, mode: 'ENHANCED_SECURITY', policyRevision: 1 } });
      let st: any = null; if (c.statusCode === 201) st = await app.inject({ method: 'POST', url: `/v1/sessions/${c.json().sessionId ?? c.json().id}/start`, headers: authHeaders(u, sc, randomUUID()), payload: { expectedVersion: 1 } });
      const nAct = (await db.all(`SELECT id FROM dismissal_session WHERE status = 'active' AND school_id = ? AND school_date = ?`, [sc, SEED_SCHOOL_DATE])).length;
      note(`persona ${n} school=${sc === OAK ? 'Oak' : 'Pine'}: create ${cm(c)} start ${st ? cm(st) : '-'} -> active sessions on date=${nAct} => ${st?.statusCode === 200 ? 'YES' : 'NO'}`);
    }
  });
});
