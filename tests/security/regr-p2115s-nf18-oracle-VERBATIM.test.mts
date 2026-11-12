/** P2-125s regression: P2-115s isolated NF-18 oracle, VERBATIM from branch task/P2-115s-security-nf18-recheck-f5a52e12
 * (evidence/test-runs/2026-10-30-p2-115s-security-nf18-recheck/probe-p2115s-oracle.test.mts) with ONLY these documented setup adaptations (no assertion relaxed):
 *  ADAPT-1 (root/db import): PROBE_ROOT default + regr-probe-db.mts.
 *  ADAPT-2 (NF-14/PF-2, post-dates the oracle): verify() resolves driverPersonId from the visit's recorded party (guardian user / delegation id), uses
 *          approvedMethod 'staff_visual_id_check' and the visit's current version as expectedVersion.
 *  ADAPT-3 (one-session-per-date, migration 0019 / item 15): the oracle opens N operational sessions on ONE date. The API + unique partial index
 *          dismissal_session_one_operational_date now refuse that. To keep ALL cross-session assertions meaningful (per-student-per-date guard is the
 *          defense in depth for legacy / pre-0019 data), this probe DROPs that index in its PRIVATE throwaway DB (simulating pre-0019 data) and inserts
 *          the 2nd..Nth same-date session directly as status 'active' (apiSession). First session on a date still goes through the real create+start API.
 *  ADAPT-4 (if any, listed in the run README): hold body gets responsibleStaffId.
 */
/** P2-115s isolated NF-18 oracle (supersedes probe-p2114s-guardian for P2-115b recheck). Security-owned.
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
const R = process.env.PROBE_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../services/cloud-api');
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
const verify = async (L: Leg) => { // ADAPT-2
  const party = await db.get(`SELECT guardian_user_id, delegation_id FROM visit_party WHERE visit_id = ? AND student_id = ?`, [L.v, L.stu]);
  const person = String(party?.delegation_id ?? party?.guardian_user_id ?? DRV[L.stu]);
  const visitVer = Number((await db.get(`SELECT version FROM vehicle_visit WHERE id = ?`, [L.v]))?.version ?? 1);
  return postK(`/v1/visits/${L.v}/driver-verifications`, VER, { driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: visitVer });
};
const handoff = async (L: Leg, verificationId?: string, key?: string) => postK(`/v1/dismissals/${L.d}/handoff`, RCC, { expectedVersion: await dVer(L.d), visitId: L.v, ...(verificationId ? { verificationId } : {}) }, key);
const vHand = async (L: Leg) => { const vr = await verify(L); return { vr, h: await handoff(L, vid(vr)) }; };
const confirmPh = async (L: Leg, rc: string) => postK(`/v1/dismissals/${L.d}/confirm-physical-handoff`, RCC, { expectedVersion: await dVer(L.d), releaseCommitId: rc });
const hold = async (L: Leg) => postK(`/v1/dismissals/${L.d}/hold`, RCC, { expectedVersion: await dVer(L.d), reason: 'P2-115s probe hold' });

let idxDropped = false;
async function apiSession(date: string, mode: 'ENHANCED_SECURITY' | 'STANDARD' = 'ENHANCED_SECURITY') {
  // ADAPT-3
  const existing = await db.get(`SELECT id FROM dismissal_session WHERE school_id = ? AND school_date = ? AND status IN ('active','reopened')`, [OAK, date]);
  if (existing) {
    if (!idxDropped) { await db.run(`DROP INDEX IF EXISTS dismissal_session_one_operational_date`); idxDropped = true; note('ADAPT-3 dropped dismissal_session_one_operational_date in the PRIVATE throwaway db (pre-0019 legacy simulation)'); }
    const id = randomUUID();
    await db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, ?, 1, 'active', 1)`, [id, IDS.tenant, OAK, date, mode]);
    return id;
  }
  const c = await postK('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode, policyRevision: 1 }); const id = String(c.json().id ?? c.json().sessionId);
  const st = await postK(`/v1/sessions/${id}/start`, ADM, { expectedVersion: 1 }); if (st.statusCode !== 200) fail(`session start ${date} ${cm(st)} ${c.statusCode}`); return id;
}
async function apiVisit(sid: string, stu = RILEY): Promise<Leg> {
  const w = await postK('/v1/visits', RCC, { sessionId: sid, laneId: 'lane-1', vehicleId: null, studentIds: [stu] }); const j = w.json(); const v = String(j.id ?? j.visitId ?? j.visit?.id);
  if (w.statusCode >= 300) fail(`visit create ${cm(w)}`);
  const d = await db.get(`SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sid, stu]);
  // classroom staging stand-in: expected -> ready_for_pickup (SQL, labelled; not the path under test)
  await db.run(`UPDATE student_dismissal SET state = 'ready_for_pickup' WHERE id = ?`, [d.id]);
  return { s: sid, v, d: String(d.id), stu };
}
async function legs(n: number, date: string, mode: 'ENHANCED_SECURITY' | 'STANDARD' = 'ENHANCED_SECURITY', stu = RILEY) {
  const out: Leg[] = [];
  for (let i = 0; i < n; i++) {
    const L = await apiVisit(await apiSession(date, mode), stu);
    // ADAPT-5 (C1, post-dates the oracle): a STANDARD handoff authorizes on the recorded pickup person; record an eligible guardian arrival first
    if (mode === 'STANDARD') { const g = await guardian(stu); const a = await postK(`/v1/visits/${L.v}/guardian-arrival`, VER, { studentId: stu, guardianUserId: g }); if (a.statusCode !== 200) fail(`ADAPT-5 guardian-arrival for STANDARD leg ${cm(a)}`); }
    out.push(L);
  }
  return out;
}
async function gPrep(L: Leg, g: string, all: any[], tolerate = false) {
  const a = await postK(`/v1/visits/${L.v}/guardian-arrival`, VER, { studentId: L.stu, guardianUserId: g });
  const r = await postK(`/v1/visits/${L.v}/students/${L.stu}/reserve-release`, RCC, { sessionId: L.s, authorizationRevision: 1, edgeEpoch: 1 }); all.push(a, r);
  if (!tolerate && (a.statusCode !== 200 || r.statusCode !== 200)) fail(`gPrep ${cm(a)} ${cm(r)}`); return r;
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
  const seq = async (label: string, first: 'g' | 'd', second: 'g' | 'd' | 'g2', mode: 'ENHANCED_SECURITY' = 'ENHANCED_SECURITY') => {
    const date = freshDate(); const [A1, A2] = await legs(2, date, mode); const all: any[] = []; const g = await guardian();
    const x = first === 'g' ? await gFinish(A1, await gPrep(A1, g, all), all) : await dFlow(A1, date, all);
    if (!ok3(x)) fail(`${label}: first release ${fmt(x)}`);
    let desc: string; let del: string | undefined;
    if (FIXED) {
      if (second === 'd') { del = await delegation(date); const tok = await pass(del); all.push(await validate(tok, A2.v)); const r = await reserveD(del, A2); all.push(r); desc = await secondRefused(label, A2, r, (k) => commitD(del!, rid(r), k), all, del, commitId(x.c)); }
      else { const r = await gPrep(A2, second === 'g' ? g : await guardian(), all); desc = await secondRefused(label, A2, r, (k) => gCommit(r, k), all, undefined, commitId(x.c)); }
    } else {
      const y = second === 'd' ? await dFlow(A2, date, all) : await gFinish(A2, await gPrep(A2, second === 'g' ? g : await guardian(), all), all); desc = fmt(y);
    }
    row(label, `1st(${first}) ${fmt(x)} | 2nd(${second}) ${desc} | ${await tally(label, date, RILEY, all, FIXED ? 'one' : 'double', del)}`);
  };
  it('G1 same guardian: release in S1, then same guardian in S2 (same date)', () => seq('G1', 'g', 'g'));
  it('G2 two guardians: guardian#1 in S1, guardian#2 in S2', () => seq('G2', 'g', 'g2'));
  it('G3 delegate-then-guardian: delegate in S1, guardian in S2', () => seq('G3', 'd', 'g'));
  it('G4 guardian-then-delegate: guardian in S1, delegate in S2 (grant must stay active, untouched)', () => seq('G4', 'g', 'd'));
  it('STD Standard: two STANDARD sessions, handoff+confirm in S1 then S2', async () => {
    const date = freshDate(); const [A1, A2] = await legs(2, date, 'STANDARD'); const all: any[] = []; const out: string[] = [];
    for (const [t, L] of [['S1', A1], ['S2', A2]] as const) {
      const pre = await dRow(L.d); const k = randomUUID(); const h = await postK(`/v1/dismissals/${L.d}/handoff`, RCC, { expectedVersion: Number(pre.version), visitId: L.v }, k);
      const rc = (await dRow(L.d)).release_commit_id; const p = rc ? await confirmPh(L, String(rc)) : null; const post = await dRow(L.d); all.push(h, p);
      out.push(`${t}: handoff ${cm(h)} confirm ${cm(p)} state=${post.state}`);
      if (t === 'S1' && (h.statusCode !== 200 || (p && p.statusCode !== 200))) fail(`STD S1 not released ${cm(h)} ${cm(p)}`);
      if (FIXED && t === 'S2') { if (cm(h) !== ALREADY) fail(`STD S2 handoff expected ${ALREADY} got ${cm(h)}`); if (JSON.stringify(pre) !== JSON.stringify(post) || (await idem(k)) !== 0) fail('STD S2 refusal wrote something'); }
    }
    row('STD', `${out.join(' | ')} | ${await tally('STD', date, RILEY, all, FIXED ? 'oneStd' : 'double')}`);
  });
  it('X2 explicit same-day second release: S2 created and started AFTER the S1 handover; guardian then delegate then Standard-style handoff all refused', async () => {
    const date = freshDate(); const [A1] = await legs(1, date); const all: any[] = [];
    const x = await gFinish(A1, await gPrep(A1, await guardian(), all), all); if (!ok3(x)) fail(`X2 first ${fmt(x)}`);
    const [A2] = await legs(1, date); let desc = '';
    if (FIXED) { const r = await gPrep(A2, await guardian(), all); desc = await secondRefused('X2', A2, r, (k) => gCommit(r, k), all, undefined, commitId(x.c));
      const [A3] = await legs(1, date); const del = await delegation(date); const tok = await pass(del); const vv = await validate(tok, A3.v); const rd = await reserveD(del, A3); const cd = await commitD(del, rid(rd)); all.push(vv, rd, cd); desc += ` | S3(new) delegate validate ${cm(vv)} reserve ${cm(rd)} commit ${cm(cd)}`; if (rd.statusCode !== 200) fail(`X2 S3 delegate reserve ${cm(rd)}`);
      if (cm(cd) !== ALREADY) fail(`X2 delegate commit expected ${ALREADY} got ${cm(cd)}`);
    } else { desc = fmt(await gFinish(A2, await gPrep(A2, await guardian(), all), all)); }
    row('X2', `S1 ${fmt(x)} | S2(new) ${desc} | ${await tally('X2', date, RILEY, all, FIXED ? 'one' : 'double')}`);
  });
  it('E-DATE a different date still works after a release (same student, same guardian)', async () => {
    const d1 = freshDate(); const d2 = freshDate(); const g = await guardian(); const all: any[] = [];
    const [A] = await legs(1, d1); const x = await gFinish(A, await gPrep(A, g, all), all); const [B] = await legs(1, d2); const y = await gFinish(B, await gPrep(B, g, all), all);
    if (!ok3(x) || !ok3(y)) fail(`E-DATE ${fmt(x)} / ${fmt(y)}`);
    row('E-DATE', `${d1}: ${fmt(x)} | ${d2}: ${fmt(y)} | ${await tally('E-DATE1', d1, RILEY, all, 'one')} | ${await tally('E-DATE2', d2, RILEY, all, 'one')}`);
  });
  it('E-SCHOOL different school: Pine session + Riley (Oak) on a visit; Pine guardian route', async () => {
    const date = freshDate(); const sid = randomUUID();
    await db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, 'ENHANCED_SECURITY', 1, 'active', 1)`, [sid, IDS.tenant, IDS.schoolPine, date]);
    const w = await postK('/v1/visits', IDS.userPineRcc, { sessionId: sid, laneId: 'lane-1', vehicleId: null, studentIds: [RILEY] }, randomUUID(), IDS.schoolPine);
    if (w.statusCode < 400 || w.statusCode >= 500) fail(`E-SCHOOL Pine visit with Oak student not refused ${cm(w)}`);
    row('E-SCHOOL', `Pine RCC POST /v1/visits with Riley(Oak) -> ${cm(w)} (student ids are school-scoped; lock key includes schoolId)`);
  });
  it('CLOSED (a): release in S1, S1 CLOSED via API, then release in S2 same date', async () => {
    const date = freshDate(); const [A1, A2] = await legs(2, date); const all: any[] = [];
    const x = await gFinish(A1, await gPrep(A1, await guardian(), all), all);
    const sv = Number((await db.get(`SELECT version FROM dismissal_session WHERE id = ?`, [A1.s])).version);
    const cl = await postK(`/v1/sessions/${A1.s}/close`, ADM, { expectedVersion: sv, reconciliationReportId: randomUUID(), unresolvedCaseAcknowledgements: [] });
    let how = `api ${cm(cl)}`; if (cl.statusCode !== 200) { await db.run(`UPDATE dismissal_session SET status = 'closed' WHERE id = ?`, [A1.s]); how += ' -> SQL stand-in status=closed'; }
    const st = String((await db.get(`SELECT status FROM dismissal_session WHERE id = ?`, [A1.s])).status);
    let desc; if (FIXED) { const r = await gPrep(A2, await guardian(), all); desc = await secondRefused('CLOSED', A2, r, (k) => gCommit(r, k), all); } else desc = fmt(await gFinish(A2, await gPrep(A2, await guardian(), all), all));
    row('CLOSED', `S1 ${fmt(x)} | close ${how} status=${st} | S2 ${desc} | ${await tally('CLOSED', date, RILEY, all, FIXED ? 'one' : 'double')}`);
  });
  const strand = async (label: string, stage: 'commit' | 'handoff', undo: 'hold' | 'retain' | 'otherNoCommit') => {
    const date = freshDate(); const [A1, A2] = await legs(2, date); const all: any[] = [];
    let c: any = null, h: any = null;
    if (undo !== 'otherNoCommit') { const r = await gPrep(A1, await guardian(), all); c = await gCommit(r); all.push(c); if (stage === 'handoff') { const v = await vHand(A1); h = v.h; all.push(v.vr, h); } }
    const u = undo === 'hold' ? await hold(A1) : await postK(`/v1/dismissals/${A1.d}/retain`, RCC, { expectedVersion: await dVer(A1.d), reason: 'P2-115s probe retain', responsibleStaffId: IDS.userOakTeacher, safeDisposition: 'kept in classroom (P2-115s probe)' });
    all.push(u); const s1 = await dRow(A1.d);
    // recovery attempts in S1: ready again, handoff again
    const rr = await postK(`/v1/dismissals/${A1.d}/ready`, IDS.userOakTeacher, { expectedVersion: await dVer(A1.d) }); const vr1 = await verify(A1); const rh = await handoff(A1, vid(vr1)); all.push(rr, vr1, rh);
    const r2 = await gPrep(A2, await guardian(), all, undo === 'retain' || undo === 'otherNoCommit');
    // ADAPT-6 (P2-123d policy, post-dates the oracle): after Retain (dismissed_other_method) the student is STUDENT_UNAVAILABLE for car pickup for the whole school date, so S2's
    // reserve is refused EARLIER (409 STUDENT_UNAVAILABLE) than the oracle's expected commit-time ALREADY_CONSUMED (RET-C) / the oracle's 'S2 release allowed' (OTHER).
    // The invariant (never a second release; writes nothing) is still asserted; the code/availability drift is recorded as DRIFT, not hidden.
    if ((undo === 'retain' || undo === 'otherNoCommit') && r2.statusCode === 409 && r2.json().code === 'STUDENT_UNAVAILABLE') {
      const t2 = await tally(label, date, RILEY, all, 'atMostOne'); const s2c = await db.get(`SELECT COUNT(*) AS c FROM release_reservation WHERE session_id = ? AND release_commit_id IS NOT NULL`, [A2.s]); const s2h = await db.get(`SELECT state FROM student_dismissal WHERE id = ?`, [A2.d]);
      if (u.statusCode !== 200) fail(`${label}: S1 ${undo} not applied ${cm(u)}`);
      if (Number(s2c.c) !== 0 || String(s2h.state) === 'handed_over') fail(`${label}: S2 released despite STUDENT_UNAVAILABLE`);
      row(label, `DRIFT(P2-123d): S2 reserve refused ${cm(r2)} (earlier than oracle's ${undo === 'retain' ? ALREADY + ' at commit' : "'S2 release allowed'"}); fail-closed, no S2 commit, S2 state=${s2h.state} | ${t2} | STRANDED=true (NEW-STRAND-HOLD class: see NEW-STRAND-HOLD probe)`);
      return;
    }
    const c2 = await gCommit(r2); const v2 = await vHand(A2); const p2 = c2.statusCode === 200 ? await confirmPh(A2, commitId(c2)) : null; all.push(c2, v2.vr, v2.h, p2);
    const t = await tally(label, date, RILEY, all, FIXED || undo === 'otherNoCommit' ? 'atMostOne' : 'record');
    if (u.statusCode !== 200) fail(`${label}: S1 ${undo} not applied ${cm(u)}`);
    if (undo === 'otherNoCommit') { if (!(c2.statusCode === 200 && v2.h.statusCode === 200)) fail(`${label}: S2 release after S1 dismissed_other (no commit) refused ${cm(c2)} ${cm(v2.h)}`); }
    else if (FIXED && cm(c2) !== ALREADY) fail(`${label}: S2 commit expected fail-closed ${ALREADY}, got ${cm(c2)}`);
    row(label, `S1 commit ${cm(c)}${h ? ` handoff ${cm(h)}` : ''} -> ${undo} ${cm(u)} S1 state=${s1.state} commitOnDismissal=${s1.release_commit_id ? 'SET' : 'null'} | S1 recovery: ready ${cm(rr)} handoff ${cm(rh)} | S2: commit ${cm(c2)} handoff ${cm(v2.h)} confirm ${cm(p2)} | ${t} | STRANDED=${c2.statusCode !== 200 && rh.statusCode !== 200}`);
  };
  it('HOLD-C (b): S1 commit then hold; S2 release; S1 recovery', () => strand('HOLD-C', 'commit', 'hold'));
  it('HOLD-H (b): S1 commit+handoff (release_authorized) then hold; S2 release; S1 recovery', () => strand('HOLD-H', 'handoff', 'hold'));
  it('RET-C (b): S1 commit then retain (dismissed_other_method); S2 release', () => strand('RET-C', 'commit', 'retain'));
  it('OTHER (record): S1 dismissed_other_method WITHOUT any commit; S2 release is allowed (not a release)', () => strand('OTHER', 'commit', 'otherNoCommit'));

  const N2 = Number(process.env.PROBE_R2 ?? (DRIVER === 'pg' ? 24 : 6)); const N3 = Number(process.env.PROBE_R3 ?? (DRIVER === 'pg' ? 12 : 4));
  for (const [ways, n] of [[2, N2], [3, N3]] as const) it(`GR race ${n}x${ways}: fresh date per round; guardian reserved in ${ways} same-date sessions; commit+handoff+confirm concurrently`, async () => {
    const hist: Record<string, number> = {}; let bad = 0, doubles = 0;
    for (let i = 0; i < n; i++) {
      const date = freshDate(); const L = await legs(ways, date); const g = await guardian(); const all: any[] = []; const rs = []; for (const x of L) rs.push(await gPrep(x, g, all));
      const pre = await Promise.all(L.map((x) => dRow(x.d)));
      const out = await Promise.all(L.map((x, k) => gFinish(x, rs[k], all)));
      const codes = out.map((o) => cm(o.c)).sort(); hist[codes.join(',')] = (hist[codes.join(',')] ?? 0) + 1;
      const t = await tally(`GR${ways}#${i}`, date, RILEY, all, FIXED ? 'one' : 'record'); if (!/ released=1 /.test(t)) doubles++;
      if (FIXED) {
        const win = out.filter((o) => o.c.statusCode === 200).length; const losers = out.filter((o) => o.c.statusCode !== 200);
        if (win !== 1 || losers.some((o) => cm(o.c) !== ALREADY)) { bad++; fail(`GR${ways}#${i}: I7 commits ${codes.join(',')}`); }
        for (let k = 0; k < L.length; k++) if (out[k].c.statusCode !== 200) {
          const res = await db.get(`SELECT release_commit_id FROM release_reservation WHERE id = ?`, [rid(rs[k])]); const now = await dRow(L[k].d);
          if (res.release_commit_id != null || now.state !== pre[k].state || now.release_commit_id != null) fail(`GR${ways}#${i}: loser wrote ${JSON.stringify([res, pre[k], now])}`);
        }
      }
    }
    if (!FIXED && doubles !== n) fail(`GR ${n}x${ways}: baseline expected the double release EVERY round, got ${doubles}/${n}`);
    row(`GR ${n}x${ways}`, `rounds bad=${bad}/${n} roundsWith!=1 release=${doubles}/${n} | ${JSON.stringify(hist)}`);
  });
  for (const [ways, n] of [[2, N2], [3, N3]] as const) it(`D race ${n}x${ways}: fresh date per round; one delegation reserved in ${ways} same-date sessions; commits concurrently, then winner handoff+confirm`, async () => {
    const hist: Record<string, number> = {}; let bad = 0, vm = 0;
    for (let i = 0; i < n; i++) {
      const date = freshDate(); const L = await legs(ways, date); const del = await delegation(date); const tok = await pass(del); const all: any[] = []; const rs: any[] = [];
      for (const x of L) { all.push(await validate(tok, x.v)); const r = await reserveD(del, x); all.push(r); rs.push(r); }
      const keys = L.map(() => randomUUID()); const cs = await Promise.all(rs.map((r, k) => commitD(del, rid(r), keys[k]))); all.push(...cs);
      const codes = cs.map(cm).sort(); hist[codes.join(',')] = (hist[codes.join(',')] ?? 0) + 1; vm += cs.filter((c) => cm(c) === '409/VISIT_MISMATCH').length;
      const w = cs.findIndex((c) => c.statusCode === 200);
      if (w >= 0) { const v = await vHand(L[w]); const p = await confirmPh(L[w], commitId(cs[w])); all.push(v.vr, v.h, p); if (v.h.statusCode !== 200 || p.statusCode !== 200) fail(`D${ways}#${i}: winner handoff/confirm ${cm(v.h)} ${cm(p)}`); }
      const okN = cs.filter((c) => c.statusCode === 200).length; const strict = cs.filter((c) => cm(c) === ALREADY).length;
      if (okN !== 1 || (FIXED && strict !== ways - 1)) { bad++; fail(`D${ways}#${i}: I7 ${codes.join(',')}`); }
      for (let k = 0; k < L.length; k++) if (k !== w) { const res = await db.get(`SELECT release_commit_id FROM release_reservation WHERE id = ?`, [rid(rs[k])]); if (res?.release_commit_id != null || (await idem(keys[k])) !== 0) fail(`D${ways}#${i}: loser wrote`); }
      await tally(`D${ways}#${i}`, date, RILEY, all, 'one', del);
    }
    row(`D ${n}x${ways}`, `rounds violating 1x200+(n-1)x${ALREADY}=${bad}/${n} VISIT_MISMATCH=${vm} | ${JSON.stringify(hist)}`);
  });
  for (const [ways, n] of [[2, N2]] as const) it(`STD race ${n}x${ways}: fresh date per round; STANDARD handoffs in ${ways} same-date sessions concurrently`, async () => {
    const hist: Record<string, number> = {}; let doubles = 0;
    for (let i = 0; i < n; i++) {
      const date = freshDate(); const L = await legs(ways, date, 'STANDARD'); const all: any[] = [];
      const hs = await Promise.all(L.map(async (x) => postK(`/v1/dismissals/${x.d}/handoff`, RCC, { expectedVersion: await dVer(x.d), visitId: x.v })));
      for (const x of L) { const rc = (await dRow(x.d)).release_commit_id; if (rc) all.push(await confirmPh(x, String(rc))); }
      all.push(...hs); const codes = hs.map(cm).sort(); hist[codes.join(',')] = (hist[codes.join(',')] ?? 0) + 1;
      const t = await tally(`STDR#${i}`, date, RILEY, all, FIXED ? 'oneStd' : 'record'); if (!/ released=1 /.test(t)) doubles++;
      if (FIXED && (hs.filter((h) => h.statusCode === 200).length !== 1 || hs.some((h) => h.statusCode !== 200 && cm(h) !== ALREADY))) fail(`STDR#${i}: ${codes.join(',')}`);
    }
    if (!FIXED && doubles !== n) fail(`STD race: baseline expected double every round, got ${doubles}/${n}`);
    row(`STD race ${n}x${ways}`, `roundsWith!=1 release=${doubles}/${n} | ${JSON.stringify(hist)}`);
  });

  it('S stale (S1,Riley) visit_party row naming the consumed delegation: every plausible route at S1 (fresh date)', async () => {
    const date = freshDate(); const [A1, A2] = await legs(2, date); const del = await delegation(date); const tok = await pass(del); const all: any[] = [];
    all.push(await validate(tok, A1.v)); const r1 = await reserveD(del, A1); all.push(await validate(tok, A2.v)); const r2 = await reserveD(del, A2);
    const c2 = await commitD(del, rid(r2)); all.push(r1, r2, c2); if (c2.statusCode !== 200) fail(`S: the one legitimate commit (S2) failed ${cm(c2)}`);
    const t: Record<string, any> = {};
    t.validateS1 = await validate(tok, A1.v); t.delegReserveS1 = await reserveD(del, A1); t.delegCommitOldS1 = await commitD(del, rid(r1));
    t.neutralReserveS1 = await postK(`/v1/visits/${A1.v}/students/${RILEY}/reserve-release`, RCC, { sessionId: A1.s, authorizationRevision: 1, edgeEpoch: 1 });
    t.neutralCommitOldS1 = await postK(`/v1/release-reservations/${rid(r1)}/commit-consumption`, RCC, {});
    t.verifyS1 = await verify(A1); t.handoffS1 = await handoff(A1, vid(t.verifyS1));
    t.handoffS1deleg = await postK(`/v1/dismissals/${A1.d}/handoff`, RCC, { expectedVersion: await dVer(A1.d), visitId: A1.v, verificationId: vid(t.verifyS1), delegationId: del });
    t.confirmS1withS2commit = await confirmPh(A1, commitId(c2));
    t.guardianArrivalS1 = await postK(`/v1/visits/${A1.v}/guardian-arrival`, VER, { studentId: RILEY, guardianUserId: await guardian() });
    all.push(...Object.values(t));
    const d1 = await dRow(A1.d);
    if (d1.release_commit_id || ['release_authorized', 'handed_over'].includes(String(d1.state))) fail(`S: S1 dismissal released (${d1.state})`);
    for (const [k, r] of Object.entries(t)) if (!['verifyS1', 'guardianArrivalS1'].includes(k) && r.statusCode === 200 && !(k === 'validateS1' && r.json().valid === false)) fail(`S: ${k} returned 200`);
    const v2 = await vHand(A2); const p2 = await confirmPh(A2, commitId(c2)); all.push(v2.vr, v2.h, p2); if (v2.h.statusCode !== 200 || p2.statusCode !== 200) fail(`S: S2 legit handoff/confirm ${cm(v2.h)} ${cm(p2)}`);
    row('S', `S2 commit ${cm(c2)} handoff ${cm(v2.h)} confirm ${cm(p2)} | ${Object.entries(t).map(([k, r]) => `${k} ${cm(r)}`).join(' ; ')} | S1 dismissal ${d1.state} | ${await tally('S', date, RILEY, all, 'one', del)}`);
  });

  it('M (OBS-13): malformed reservationId on delegation commit-consumption -> 422 before any domain DB read, no idempotency record', async () => {
    const date = freshDate(); const del = await delegation(date); const out: string[] = [];
    const orig = { get: db.get.bind(db), all: db.all.bind(db), run: db.run.bind(db) }; let log: string[] = [];
    for (const m of ['get', 'all', 'run'] as const) db[m] = (sql: string, p?: any[]) => { log.push(sql.replace(/\s+/g, ' ').slice(0, 80)); return (orig as any)[m](sql, p); };
    const DOMAIN = /release_reservation|delegation|visit_party|student_dismissal|vehicle_visit|qr_presentation|pg_advisory/i;
    try {
      for (const [name, val] of [['empty', ''], ['not-uuid', 'not-a-uuid'], ['upper', randomUUID().toUpperCase()], ['number', 123], ['missing', undefined], ['spaced', ` ${randomUUID()}`]] as const) {
        log = []; const key = randomUUID(); const r = await commitD(del, val, key); const dom = log.filter((s) => DOMAIN.test(s)); const ik = await idem(key);
        out.push(`${name}: ${cm(r)} sql=${log.length} domainSql=${dom.length}${dom.length ? `[${dom[0]}]` : ''} idem=${ik}`);
        if (FIXED && (cm(r) !== '422/VALIDATION' || dom.length !== 0 || ik !== 0)) fail(`M ${name}: expected 422/VALIDATION, 0 domain SQL, 0 idem; got ${cm(r)} domainSql=${dom.length} idem=${ik}`);
        if (FIXED && r.statusCode >= 500) fail(`M ${name}: 5xx`);
      }
      log = []; const pn = await postK(`/v1/release-reservations/not-a-uuid/commit-consumption`, RCC, {}); out.push(`party-neutral path 'not-a-uuid': ${cm(pn)} domainSql=${log.filter((s) => DOMAIN.test(s)).length} (residual, record only)`);
      if (FIXED && pn.statusCode >= 500) fail('M party-neutral 5xx');
    } finally { Object.assign(db, orig); }
    row('M', out.join(' ; '));
  });

  const NS = Number(process.env.PROBE_STRESS ?? (DRIVER === 'pg' ? 20 : 3));
  it(`LOCK (c) crossed stress ${NS} rounds: 2 sessions x 2 students, concurrent commit->handoff->confirm chains in crossed order + holds`, async () => {
    const hist: Record<string, number> = {}; let maxMs = 0;
    for (let i = 0; i < NS; i++) {
      const date = freshDate(); const S1 = await apiSession(date); const S2 = await apiSession(date);
      const R1 = await apiVisit(S1, RILEY), B1 = await apiVisit(S1, BOB), R2 = await apiVisit(S2, RILEY), B2 = await apiVisit(S2, BOB);
      const gR = await guardian(RILEY), gB = await guardian(BOB); const all: any[] = [];
      const res = new Map<Leg, any>(); for (const [L, g] of [[R1, gR], [B1, gB], [R2, gR], [B2, gB]] as const) res.set(L, await gPrep(L, g, all));
      const chain = async (L: Leg) => { const c = await gCommit(res.get(L)); const v = await vHand(L); const p = await confirmPh(L, commitId(c)); all.push(c, v.vr, v.h, p); return `${cm(c)}>${cm(v.h)}>${cm(p)}`; };
      const holdLate = async (L: Leg) => { await new Promise((r) => setTimeout(r, i % 3)); const h = await hold(L); all.push(h); return `hold:${cm(h)}`; };
      const t0 = Date.now(); const TO = new Promise<string[]>((_, rej) => setTimeout(() => rej(new Error('HANG >30s')), 30_000));
      let outs: string[] = [];
      try { outs = await Promise.race([Promise.all(i % 2 ? [chain(R1), chain(B2), chain(B1), chain(R2), holdLate(R2), holdLate(B1)] : [chain(B2), chain(R1), chain(R2), chain(B1), holdLate(B1), holdLate(R2)]), TO]); }
      catch (e) { fail(`LOCK#${i}: ${(e as Error).message}`); }
      maxMs = Math.max(maxMs, Date.now() - t0);
      const k = outs.join(' ').replace(/[0-9a-f-]{36}/g, ''); hist[k] = (hist[k] ?? 0) + 1;
      for (const s of [RILEY, BOB]) await tally(`LOCK#${i}/${s === RILEY ? 'R' : 'B'}`, date, s, all, FIXED ? 'atMostOne' : 'record');
      const dl = all.filter((r) => r && /40P01|deadlock/i.test(String(r.body))).length; if (dl) fail(`LOCK#${i}: deadlock text in ${dl} responses`);
    }
    row(`LOCK ${NS}`, `maxRoundMs=${maxMs} distinctOutcomes=${Object.keys(hist).length} | ${JSON.stringify(hist).slice(0, 1500)}`);
  });

  it('verdict', () => { assert.deepEqual(BAD, [], BAD.join(' ; ')); });
});
