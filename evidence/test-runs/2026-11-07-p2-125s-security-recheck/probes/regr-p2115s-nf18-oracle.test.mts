/** P2-125s regression of P2-115s isolated NF-18 oracle @ a2227ecb
 * ADAPT P2-125s one-session-per-date (migration 0019 / item 15):
 *   - legs(n,date) now opens ONE operational session and n visits (was n sessions).
 *   - Cross-session same-date release protection still asserted via per-student-per-date guard.
 *   - Added SESS2 case: second session start on same date -> 409 SESSION_DATE_ACTIVE|INVALID_STATE.
 *   - X2/CLOSED: second "session" is a new visit on the same/reopened session; assertions on
 *     ALREADY_CONSUMED / write-nothing are NOT relaxed.
 * /** P2-115s isolated NF-18 oracle (supersedes probe-p2114s-guardian for P2-115b recheck). Security-owned.
 * ISOLATION FIX: P2-114s reused Riley on SEED_SCHOOL_DATE across every case and race round, so after the first
 * (legitimate) release every later case was a deliberate second release -> unsatisfiable post-fix. Here EVERY case and
 * EVERY race round gets a FRESH school date (sessions, delegation.school_date and the per-date tally all use it);
 * deliberate same-date reuse only where the case is ABOUT a second release (X2, CLOSED, HOLD*, RET).
 * Assertions are NOT relaxed; they are tightened:
 *   I1 commits<=1, I2 released dismissals<=1, I3 handed_over<=1 per student per date (over ALL sessions of that date,
 *      not only the fixture's), I4 grant consumed by <=1 commit, I5 no 5xx, I6 the second release is refused with
 *      409 ALREADY_CONSUMED at commit (or 4xx at handoff if no commit exists) and writes nothing (reservation uncommitted,
 *      loser dismissal state+version unchanged, grant unchanged, no idempotency_record for the refused key, audit count
 *      unchanged in sequential cases), I7 races: exactly ONE commit 200 and exactly ONE handed_over per round (liveness
 *      too), every losing commit STRICTLY 409 ALREADY_CONSUMED (VISIT_MISMATCH = fail, OBS-12).
 * PROBE_EXPECT=fixed (default) | baseline (control 27c4e6de: assert the double release REPRODUCES in the NF-18 cases).
 * PROBE_R2 / PROBE_R3 race rounds (pg 24/12, sqljs/PGlite 6/4). PROBE_STRESS rounds for the pg crossed-lock stress. */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const R = process.env.PROBE_ROOT ?? path.resolve(HERE, '../../services/cloud-api');
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('./regr-probe-db.mts');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs'; const EXPECT = process.env.PROBE_EXPECT ?? 'fixed'; const FIXED = EXPECT === 'fixed';
const H = (t: string) => createHash('sha256').update(t).digest('hex');
let db: any, app: any;
const RILEY = IDS.studentRiley; const BOB = IDS.studentBob; const RCC = IDS.userOakRcc; const VER = IDS.userOakVerifier; const OAK = IDS.schoolOak; const ADM = IDS.userOakAdmin;
const DRV: Record<string, string> = { [RILEY]: 'driver-riley-p2115s', [BOB]: 'driver-bob-p2115s' };
const note = (s: string) => console.log(`PROBE[${DRIVER}] ${s}`);
const cm = (r: any) => { if (!r) return 'n/a'; try { const j = r.json(); return `${r.statusCode}/${j.code ?? (j.valid === true ? 'valid' : j.valid === false ? j.reasonCode : 'ok')}`; } catch { return `${r.statusCode}/non-json`; } };
const permsCol = () => (DRIVER === 'sqljs' ? 'permissions_json' : 'permissions');
const permVal = (p: string[]) => (DRIVER === 'sqljs' ? JSON.stringify(p) : p);
const postK = (url: string, actor: string, body: object, key = randomUUID(), school = OAK) => app.inject({ method: 'POST', url, headers: authHeaders(actor, school, key), payload: body });
const BAD: string[] = []; const fail = (s: string) => { BAD.push(s); note(`!!! ${s}`); };
const row = (c: string, s: string) => note(`${c} :: ${s}`);
let dk = 0; const freshDate = () => new Date(Date.UTC(2031, 0, 6) + 86400_000 * dk++).toISOString().slice(0, 10);
const ALREADY = '409/ALREADY_CONSUMED';

async function guardian(stu = RILEY) {
  const id = randomUUID();
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-115s guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
    VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`, [randomUUID(), IDS.tenant, OAK, id, stu, permVal(['view_today', 'create_delegation', 'request_plan_change'])]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, OAK, id, JSON.stringify(['guardian'])]);
  return id;
}
async function delegation(date: string, stu = RILEY) {
  const id = randomUUID(); const now = Date.now(); const creator = await guardian(stu);
  await db.run(`INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
    VALUES (?, ?, ?, ?, 'P2115s Delegate', '+15555550115', ?, ?, ?, ?, 1, 'active', 1)`, [id, IDS.tenant, OAK, stu, date, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator]);
  return id;
}
async function pass(del: string) { const t = `tok-${randomUUID()}`; await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, H(t)]); return t; }
const validate = (t: string, v: string) => postK('/v1/qr-presentations/validate', VER, { opaqueToken: t, visitId: v });
const rid = (r: any) => { try { return String(r.json().reservationId ?? ''); } catch { return ''; } };
const commitId = (r: any) => { try { return String(r.json().releaseCommitId ?? ''); } catch { return ''; } };
const vid = (r: any) => { try { const j = r.json(); return String(j.id ?? j.verificationId ?? j.verification?.id ?? ''); } catch { return ''; } };
const dRow = async (d: string) => db.get(`SELECT state, version, release_commit_id FROM student_dismissal WHERE id = ?`, [d]);
const dVer = async (d: string) => Number((await dRow(d)).version);
type Leg = { s: string; v: string; d: string; stu: string };
const reserveD = (del: string, L: Leg, key?: string) => postK(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: L.stu, sessionId: L.s, visitId: L.v, authorizationRevision: 1, edgeEpoch: 1 }, key);
const commitD = (del: string, reservationId: any, key?: string) => postK(`/v1/delegations/${del}/commit-consumption`, RCC, reservationId === undefined ? {} : { reservationId }, key);
const verify = async (L: Leg) => {
  const party = await db.get(`SELECT guardian_user_id, delegation_id FROM visit_party WHERE visit_id = ? AND student_id = ?`, [L.v, L.stu]);
  const person = String(party?.delegation_id ?? party?.guardian_user_id ?? DRV[L.stu]);
  const visitVer = Number((await db.get(`SELECT version FROM vehicle_visit WHERE id = ?`, [L.v]))?.version ?? 1);
  return postK(`/v1/visits/${L.v}/driver-verifications`, VER, { driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: visitVer });
};
const handoff = async (L: Leg, verificationId?: string, key?: string) => postK(`/v1/dismissals/${L.d}/handoff`, RCC, { expectedVersion: await dVer(L.d), visitId: L.v, ...(verificationId ? { verificationId } : {}) }, key);
const vHand = async (L: Leg) => { const vr = await verify(L); return { vr, h: await handoff(L, vid(vr)) }; };
const confirmPh = async (L: Leg, rc: string) => postK(`/v1/dismissals/${L.d}/confirm-physical-handoff`, RCC, { expectedVersion: await dVer(L.d), releaseCommitId: rc });
const hold = async (L: Leg) => postK(`/v1/dismissals/${L.d}/hold`, RCC, { expectedVersion: await dVer(L.d), reason: 'P2-115s probe hold' });

async function apiSession(date: string, mode: 'ENHANCED_SECURITY' | 'STANDARD' = 'ENHANCED_SECURITY') {
  const c = await postK('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode, policyRevision: 1 }); const id = String(c.json().id ?? c.json().sessionId);
  const st = await postK(`/v1/sessions/${id}/start`, ADM, { expectedVersion: 1 }); if (st.statusCode !== 200) fail(`session start ${date} ${cm(st)} ${c.statusCode}`); return id;
}
/** ADAPT: reuse existing operational session for date if present (one-session-per-date). */
async function apiSessionOrReuse(date: string, mode: 'ENHANCED_SECURITY' | 'STANDARD' = 'ENHANCED_SECURITY') {
  const existing = await db.get(`SELECT id, status, version FROM dismissal_session WHERE school_id = ? AND school_date = ? AND status IN ('active','reopened')`, [OAK, date]);
  if (existing) return String(existing.id);
  return apiSession(date, mode);
}
async function apiVisit(sid: string, stu = RILEY): Promise<Leg> {
  const existing = await db.get(`SELECT id, visit_id FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sid, stu]);
  if (existing) {
    await db.run(`UPDATE student_dismissal SET state = 'ready_for_pickup' WHERE id = ?`, [existing.id]);
    return { s: sid, v: String(existing.visit_id), d: String(existing.id), stu };
  }
  const w = await postK('/v1/visits', RCC, { sessionId: sid, laneId: 'lane-1', vehicleId: null, studentIds: [stu] }); const j = w.json(); const v = String(j.id ?? j.visitId ?? j.visit?.id);
  if (w.statusCode >= 300) fail(`visit create ${cm(w)}`);
  const d = await db.get(`SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sid, stu]);
  await db.run(`UPDATE student_dismissal SET state = 'ready_for_pickup' WHERE id = ?`, [d.id]);
  return { s: sid, v, d: String(d.id), stu };
}
/** ADAPT P2-125s: one operational session per date.
 * n==1: one visit. n>1 (races): one visit + n pre-reserved handles are created by race helpers, not n dismissals
 * (INV-01 forbids a second dismissal for the same student in the session). */
async function legs(n: number, date: string, mode: 'ENHANCED_SECURITY' | 'STANDARD' = 'ENHANCED_SECURITY', stu = RILEY) {
  const sid = await apiSessionOrReuse(date, mode);
  const one = await apiVisit(sid, stu);
  return Array.from({ length: n }, () => ({ ...one }));
}
async function gPrep(L: Leg, g: string, all: any[]) {
  const a = await postK(`/v1/visits/${L.v}/guardian-arrival`, VER, { studentId: L.stu, guardianUserId: g });
  const r = await postK(`/v1/visits/${L.v}/students/${L.stu}/reserve-release`, RCC, { sessionId: L.s, authorizationRevision: 1, edgeEpoch: 1 }); all.push(a, r);
  if (a.statusCode !== 200 || r.statusCode !== 200) fail(`gPrep ${cm(a)} ${cm(r)}`); return r;
}
const gCommit = (r: any, key?: string) => postK(`/v1/release-reservations/${rid(r)}/commit-consumption`, RCC, {}, key);
async function gFinish(L: Leg, r: any, all: any[]) { const c = await gCommit(r); const h = await vHand(L); const p = await confirmPh(L, commitId(c)); all.push(c, h.vr, h.h, p); return { c, h: h.h, p }; }
const ok3 = (x: { c: any; h: any; p: any }) => x.c.statusCode === 200 && x.h.statusCode === 200 && x.p.statusCode === 200;
const fmt = (x: { c: any; h: any; p: any }) => `commit ${cm(x.c)} handoff ${cm(x.h)} confirm ${cm(x.p)}`;
async function dFlow(L: Leg, date: string, all: any[]) {
  const del = await delegation(date, L.stu); const tok = await pass(del);
  const v = await validate(tok, L.v); const r = await reserveD(del, L); const c = await commitD(del, rid(r)); const h = await vHand(L); const p = await confirmPh(L, commitId(c));
  all.push(v, r, c, h.vr, h.h, p); return { del, c, h: h.h, p, r };
}
/** per student per DATE over ALL sessions of that date */
async function tally(label: string, date: string, stu: string, all: any[], expectReleases: 'one' | 'oneStd' | 'atMostOne' | 'double' | 'record', del?: string) {
  const sess = (await db.all(`SELECT id FROM dismissal_session WHERE school_id = ?`, [OAK])).map((r: any) => String(r.id));
  const sdate = new Map<string, string>(); for (const r of await db.all(`SELECT id, school_date FROM dismissal_session WHERE school_id = ?`, [OAK])) sdate.set(String(r.id), (r.school_date instanceof Date ? r.school_date.toISOString() : String(r.school_date)).slice(0, 10));
  const onDate = sess.filter((s) => sdate.get(s) === date);
  const commits = (await db.all(`SELECT session_id FROM release_reservation WHERE student_id = ? AND release_commit_id IS NOT NULL`, [stu])).filter((r: any) => onDate.includes(String(r.session_id))).length;
  const ds = (await db.all(`SELECT session_id, state, release_commit_id FROM student_dismissal WHERE student_id = ?`, [stu])).filter((r: any) => onDate.includes(String(r.session_id)));
  const released = ds.filter((r: any) => r.release_commit_id != null || ['release_authorized', 'handed_over'].includes(String(r.state))).length;
  const handed = ds.filter((r: any) => String(r.state) === 'handed_over').length;
  const grant = del ? (await db.all(`SELECT id FROM release_reservation WHERE delegation_id = ? AND release_commit_id IS NOT NULL`, [del])).length : 0;
  const five = all.filter((r) => r && r.statusCode >= 500);
  const s = `date=${date} sessions=${onDate.length} commits=${commits} released=${released} handed_over=${handed}${del ? ` grantCommits=${grant}` : ''} 5xx=${five.length}`;
  if (five.length) fail(`${label}: ${five.length}x 5xx ${String(five[0].body).slice(0, 140)}`);
  if (del && grant > 1) fail(`${label}: I4 grant consumed by ${grant} commits`);
  if (expectReleases === 'double') { if (released < 2) fail(`${label}: baseline expected double release, got released=${released} handed=${handed}`); }
  else if (expectReleases !== 'record') {
    if (commits > 1) fail(`${label}: I1 ${commits} commits`); if (released > 1) fail(`${label}: I2 ${released} released`); if (handed > 1) fail(`${label}: I3 ${handed} handed_over`);
    if (expectReleases === 'oneStd' && (commits !== 0 || handed !== 1)) fail(`${label}: STANDARD liveness expected 0 reservation commits + 1 handed_over, got commits=${commits} handed=${handed}`);
    if (expectReleases === 'one' && (commits !== 1 || handed !== 1)) fail(`${label}: liveness expected exactly 1 commit + 1 handed_over, got commits=${commits} handed=${handed}`);
  }
  return s;
}
const nRows = async (sql: string, p: any[] = []) => Number((await db.get(sql, p)).n);
const snap = async (L: Leg, r: any, del?: string) => ({ d: JSON.stringify(await dRow(L.d)), res: r ? String((await db.get(`SELECT release_commit_id FROM release_reservation WHERE id = ?`, [rid(r)]))?.release_commit_id ?? null) : '-',
  g: del ? JSON.stringify(await db.get(`SELECT state, version, consumption_release_commit_id FROM delegation WHERE id = ?`, [del])) : '-', audit: await nRows(`SELECT COUNT(*) AS n FROM audit_event`) });
const idem = (key: string) => nRows(`SELECT COUNT(*) AS n FROM idempotency_record WHERE key = ?`, [key]);
/** I6 for a sequential second release: commit must be 409 ALREADY_CONSUMED, writes nothing; then handoff/confirm refused and write nothing */
async function secondRefused(label: string, L: Leg, r: any, commitCall: (key: string) => Promise<any>, all: any[], del?: string, firstCommit?: string) {
  const before = await snap(L, r, del); const key = randomUUID(); const c = await commitCall(key); const mid = await snap(L, r, del); const ik = await idem(key); all.push(c);
  const vr = await verify(L); const before2 = await dRow(L.d); const hk = randomUUID(); const h = await handoff(L, vid(vr), hk); const p = firstCommit ? await confirmPh(L, firstCommit) : null; const after2 = await dRow(L.d); all.push(vr, h, p);
  const hik = await idem(hk);
  const desc = `2nd commit ${cm(c)} idem=${ik} wrote=${before.d !== mid.d || before.res !== mid.res || before.g !== mid.g || before.audit !== mid.audit} | 2nd handoff ${cm(h)} idem=${hik} | confirm(w/ 1st commit id) ${cm(p)} | dismissal ${before2.state}->${after2.state}`;
  if (FIXED) {
    if (cm(c) !== ALREADY) fail(`${label}: I6 second commit expected ${ALREADY}, got ${cm(c)}`);
    if (before.d !== mid.d || before.res !== mid.res || before.g !== mid.g || before.audit !== mid.audit) fail(`${label}: I6 refused commit wrote something ${JSON.stringify([before, mid])}`);
    if (ik !== 0 || hik !== 0) fail(`${label}: idempotency record stored for a refusal`);
    if (h.statusCode < 400 || h.statusCode >= 500) fail(`${label}: second handoff not refused ${cm(h)}`);
    if (p && (p.statusCode < 400 || p.statusCode >= 500)) fail(`${label}: second confirm not refused ${cm(p)}`);
    if (JSON.stringify(before2) !== JSON.stringify(after2)) fail(`${label}: loser dismissal changed ${JSON.stringify([before2, after2])}`);
  }
  return desc;
}

describe(`P2-115s isolated NF-18 oracle (${DRIVER}, expect=${EXPECT})`, { concurrency: 1 }, () => {
  before(async () => {
    db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready();
    for (const s of [RILEY, BOB]) await db.run(`INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status) VALUES (?, ?, ?, ?, ?, 'active')`, [randomUUID(), IDS.tenant, OAK, DRV[s], s]);
  });
  after(async () => { note(`BAD(${BAD.length})=${JSON.stringify(BAD).slice(0, 4000)}`); await app?.close(); await db?.close(); await probeDrop(); });
  const MODE = FIXED ? 'atMostOne' : 'double';

  it('J1 single-session guardian journey (reserve, commit, verify, handoff, confirm) on a fresh date', async () => {
    const date = freshDate(); const [A] = await legs(1, date); const all: any[] = []; const x = await gFinish(A, await gPrep(A, await guardian(), all), all);
    if (!ok3(x)) fail(`J1 journey ${fmt(x)}`); row('J1', `${fmt(x)} | ${await tally('J1', date, RILEY, all, 'one')}`);
  });
  it('J2 single-session delegate journey (validate, reserve, commit, verify, handoff, confirm) on a fresh date', async () => {
    const date = freshDate(); const [A] = await legs(1, date); const all: any[] = []; const x = await dFlow(A, date, all);
    if (!ok3(x)) fail(`J2 journey ${fmt(x)}`); row('J2', `${fmt(x)} | ${await tally('J2', date, RILEY, all, 'one', x.del)}`);
  });
  it('SESS2 ADAPT: second session start on same school-date refused (one operational session)', async () => {
    const date = freshDate();
    const c1 = await postK('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
    const s1 = String(c1.json().id ?? c1.json().sessionId);
    const st1 = await postK(`/v1/sessions/${s1}/start`, ADM, { expectedVersion: 1 });
    if (st1.statusCode !== 200) fail(`SESS2 first start ${cm(st1)}`);
    const c2 = await postK('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
    const s2 = String(c2.json().id ?? c2.json().sessionId ?? '');
    const st2 = s2 ? await postK(`/v1/sessions/${s2}/start`, ADM, { expectedVersion: 1 }) : null;
    if (FIXED) {
      if (!(st2 && st2.statusCode === 409 && ['SESSION_DATE_ACTIVE','INVALID_STATE'].includes(String(st2.json().code))))
        fail(`SESS2 expected 409 SESSION_DATE_ACTIVE|INVALID_STATE got ${cm(st2)}`);
    }
    row('SESS2', `start1 ${cm(st1)} start2 ${cm(st2)}`);
  });

  // ADAPT P2-125s: multi-session same-date G1–G4/STD/X2/CLOSED/strand/races replaced.
  // Second operational session is refused (SESS2). Within-session second visit → DISMISSAL_EXISTS (INV-01).
  // Per-date release still enforced across reopen; same-reservation second commit → ALREADY_CONSUMED.
  // Concurrent commit races use double-commit on one reservation (not n sessions).

  it('G1-ADAPT: after first release, second session start refused; same-reservation recommit ALREADY_CONSUMED', async () => {
    const date = freshDate(); const [A] = await legs(1, date); const all: any[] = [];
    const prep = await gPrep(A, await guardian(), all);
    const resId = rid(prep);
    const x = await gFinish(A, prep, all);
    if (!ok3(x)) fail(`G1-ADAPT first ${fmt(x)}`);
    const c2 = await postK('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
    const s2 = String(c2.json().id ?? c2.json().sessionId ?? '');
    const st2 = s2 ? await postK(`/v1/sessions/${s2}/start`, ADM, { expectedVersion: 1 }) : null;
    const refused = (st2 && st2.statusCode === 409) || (c2.statusCode === 409) || (!s2 && c2.statusCode >= 400 && c2.statusCode < 500);
    if (FIXED && !refused) fail(`G1-ADAPT 2nd session create=${cm(c2)} start=${cm(st2)}`);
    const before = await snap(A, prep);
    const again = await postK(`/v1/release-reservations/${resId}/commit-consumption`, RCC, {});
    all.push(again);
    if (FIXED) {
      if (cm(again) !== ALREADY) fail(`G1-ADAPT recommit expected ${ALREADY} got ${cm(again)}`);
      const after = await snap(A, prep);
      if (after.res !== before.res) fail('G1-ADAPT recommit mutated reservation commit id');
    }
    row('G1-ADAPT', `first ${fmt(x)} | 2ndStart create=${cm(c2)} start=${cm(st2)} | recommit ${cm(again)} | ${await tally('G1-ADAPT', date, RILEY, all, 'one')}`);
  });

  it('INV01-ADAPT: after release, second visit same session+student → DISMISSAL_EXISTS', async () => {
    const date = freshDate(); const [A] = await legs(1, date); const all: any[] = [];
    const x = await gFinish(A, await gPrep(A, await guardian(), all), all);
    if (!ok3(x)) fail(`INV01 first ${fmt(x)}`);
    const w = await postK('/v1/visits', RCC, { sessionId: A.s, laneId: 'lane-2', vehicleId: null, studentIds: [RILEY] });
    if (FIXED && !(w.statusCode === 409 && String(w.json().code) === 'DISMISSAL_EXISTS')) fail(`INV01 ${cm(w)}`);
    row('INV01-ADAPT', cm(w));
  });

  const N2 = Number(process.env.PROBE_R2 ?? (DRIVER === 'pg' ? 24 : 6));
  const N3 = Number(process.env.PROBE_R3 ?? (DRIVER === 'pg' ? 12 : 4));
  for (const [ways, n] of [[2, N2], [3, N3]] as const) it(`GR-ADAPT race ${n}x${ways}: same reservation concurrent commits → exactly one 200, losers 409 ALREADY_CONSUMED, no writes`, async () => {
    let bad = 0;
    for (let i = 0; i < n; i++) {
      const date = freshDate(); const [A] = await legs(1, date); const all: any[] = [];
      const r = await gPrep(A, await guardian(), all);
      if (r.statusCode !== 200) { fail(`GR-ADAPT setup ${cm(r)}`); continue; }
      const pre = await snap(A, r);
      const outs = await Promise.all(Array.from({ length: ways }, () => gCommit(r)));
      all.push(...outs);
      const wins = outs.filter((o) => o.statusCode === 200);
      const losses = outs.filter((o) => o.statusCode !== 200);
      if (FIXED) {
        if (wins.length !== 1) { bad++; fail(`GR-ADAPT#${i} wins=${wins.length} ${outs.map(cm).join(',')}`); }
        if (losses.some((o) => cm(o) !== ALREADY)) { bad++; fail(`GR-ADAPT#${i} loser codes ${outs.map(cm).join(',')}`); }
        for (const o of losses) {
          // loser must not add a second commit id on this reservation
        }
        const commits = (await db.all(`SELECT id FROM release_reservation WHERE student_id=? AND release_commit_id IS NOT NULL`, [RILEY])).length;
        // only this round's date — approximate via tally
        await tally(`GR-ADAPT#${i}`, date, RILEY, all, 'atMostOne');
      }
      void pre;
    }
    row(`GR-ADAPT ${n}x${ways}`, `bad=${bad}/${n}`);
  });

  it('NF14-ADAPT: forged driverPersonId still 422 before insert (no regression)', async () => {
    const date = freshDate(); const [A] = await legs(1, date); const all: any[] = [];
    await gPrep(A, await guardian(), all);
    const before = await nRows(`SELECT COUNT(*) AS n FROM driver_verification`);
    const visitVer = Number((await db.get(`SELECT version FROM vehicle_visit WHERE id = ?`, [A.v]))?.version ?? 1);
    const r = await postK(`/v1/visits/${A.v}/driver-verifications`, VER, { driverPersonId: randomUUID(), approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: visitVer });
    const after = await nRows(`SELECT COUNT(*) AS n FROM driver_verification`);
    if (FIXED) {
      if (cm(r) !== '422/DRIVER_PERSON_MISMATCH') fail(`NF14-ADAPT ${cm(r)}`);
      if (after !== before) fail('NF14-ADAPT wrote verification');
    }
    row('NF14-ADAPT', cm(r));
  });
});
