/** P2-114s(G/D/S) + P2-115b recheck probe — per-student, per-school-date release uniqueness across two ACTIVE sessions
 * on the same school date. Parameterised for reuse:
 *   PROBE_ROOT   product cloud-api dir (default e87e7be9 worktree)      PROBE_DRIVER sqljs|pglite|pg
 *   PROBE_EXPECT fixed (default: assert the invariants; FAILS on e87e7be9) | baseline (assert the double release reproduces)
 *   PROBE_R2 / PROBE_R3  race rounds (pg default 24 / 12; sqljs/PGlite 6 / 4)
 * Invariants asserted in EXPECT=fixed (per student, per school date, over every session of the fixture):
 *   I1 release commits (release_reservation.release_commit_id NOT NULL) <= 1
 *   I2 released dismissals (student_dismissal.release_commit_id NOT NULL OR state IN release_authorized/handed_over) <= 1
 *   I3 handed_over dismissals <= 1 ; I4 a delegation is consumed by <= 1 commit ; I5 no 5xx anywhere
 *   I6 the losing second release is refused with 4xx (409 expected) at commit or handoff, and nothing is written for it
 *   I7 delegate races: exactly one commit 200 per round, every other commit 409 ALREADY_CONSUMED */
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


const EXPECT = process.env.PROBE_EXPECT ?? 'fixed';
const ADM = IDS.userOakAdmin; const PICK = RCC; // RCC fixture user holds rcc_operator + pickup_staff
async function apiSession(mode: 'ENHANCED_SECURITY' | 'STANDARD' = 'ENHANCED_SECURITY') {
  const c = await postK('/v1/sessions', ADM, { schoolId: OAK, schoolDate: SEED_SCHOOL_DATE, mode, policyRevision: 1 }); const id = String(c.json().id ?? c.json().sessionId);
  const st = await postK(`/v1/sessions/${id}/start`, ADM, { expectedVersion: 1 }); if (st.statusCode !== 200) fail(`session start ${cm(st)}`); return id;
}
async function apiVisit(sid: string) {
  const w = await postK('/v1/visits', RCC, { sessionId: sid, laneId: 'lane-1', vehicleId: null, studentIds: [RILEY] }); const j = w.json(); const v = String(j.id ?? j.visitId ?? j.visit?.id);
  const d = await db.get(`SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sid, RILEY]);
  // classroom staging stand-in: expected -> ready_for_pickup (SQL, labelled; not the path under test)
  await db.run(`UPDATE student_dismissal SET state = 'ready_for_pickup' WHERE id = ?`, [d.id]);
  return { v, d: String(d.id), w };
}
async function legs(n: number, mode: 'ENHANCED_SECURITY' | 'STANDARD' = 'ENHANCED_SECURITY') { const out = []; for (let i = 0; i < n; i++) { const s = await apiSession(mode); out.push({ s, ...(await apiVisit(s)) }); } return out; }
type Leg = { s: string; v: string; d: string };
const commitId = (r: any) => { try { return String(r.json().releaseCommitId ?? ''); } catch { return ''; } };
const confirmPh = async (d: string, rc: string) => postK(`/v1/dismissals/${d}/confirm-physical-handoff`, PICK, { expectedVersion: await dVer(d), releaseCommitId: rc });
/** full guardian flow at one leg: arrival, party-neutral reserve, commit, verification, handoff, confirm-physical */
async function guardianFlow(L: Leg, g: string, all: any[]) {
  const a = await postK(`/v1/visits/${L.v}/guardian-arrival`, VER, { studentId: RILEY, guardianUserId: g });
  const r = await postK(`/v1/visits/${L.v}/students/${RILEY}/reserve-release`, RCC, { sessionId: L.s, authorizationRevision: 1, edgeEpoch: 1 });
  const c = await postK(`/v1/release-reservations/${rid(r)}/commit-consumption`, RCC, {});
  const h = await vHand(L.d, L.v); const p = await confirmPh(L.d, commitId(c));
  all.push(a, r, c, h.vr, h.h, p); return `arrival ${cm(a)} reserve ${cm(r)} commit ${cm(c)} handoff ${cm(h.h)} confirm ${cm(p)}`;
}
async function guardianPrep(L: Leg, g: string, all: any[]) {
  const a = await postK(`/v1/visits/${L.v}/guardian-arrival`, VER, { studentId: RILEY, guardianUserId: g });
  const r = await postK(`/v1/visits/${L.v}/students/${RILEY}/reserve-release`, RCC, { sessionId: L.s, authorizationRevision: 1, edgeEpoch: 1 }); all.push(a, r); return r;
}
async function guardianFinish(L: Leg, r: any, all: any[], tag: string) {
  const c = await postK(`/v1/release-reservations/${rid(r)}/commit-consumption`, RCC, {}); const h = await vHand(L.d, L.v); const p = await confirmPh(L.d, commitId(c));
  all.push(c, h.vr, h.h, p); return `${tag}:${cm(c)}>${cm(h.h)}>${cm(p)}`;
}
/** per student / per date tally over the given legs; enforces I1-I5 in EXPECT=fixed, the double release in baseline */
async function dateTally(label: string, L: Leg[], all: any[], del?: string) {
  const sess = L.map((x) => x.s);
  const commits = (await db.all(`SELECT session_id FROM release_reservation WHERE student_id = ? AND release_commit_id IS NOT NULL`, [RILEY])).filter((r: any) => sess.includes(String(r.session_id))).length;
  const ds = (await db.all(`SELECT session_id, state, release_commit_id FROM student_dismissal WHERE student_id = ?`, [RILEY])).filter((r: any) => sess.includes(String(r.session_id)));
  const released = ds.filter((r: any) => r.release_commit_id != null || ['release_authorized', 'handed_over'].includes(String(r.state))).length;
  const handed = ds.filter((r: any) => String(r.state) === 'handed_over').length;
  let consumed = 0; if (del) { const g = await db.get(`SELECT consumption_release_commit_id AS c FROM delegation WHERE id = ?`, [del]); consumed = (await db.all(`SELECT id FROM release_reservation WHERE delegation_id = ? AND release_commit_id IS NOT NULL`, [del])).length; void g; }
  const five = all.filter((r) => r && r.statusCode >= 500).length;
  const s = `commits=${commits} released=${released} handed_over=${handed}${del ? ` grantCommits=${consumed}` : ''} 5xx=${five} states=[${ds.map((r: any) => r.state).join(',')}]`;
  if (five) fail(`${label}: ${five}x 5xx`);
  if (del && consumed > 1) fail(`${label}: delegation consumed by ${consumed} commits`);
  if (EXPECT === 'fixed') {
    if (commits > 1) fail(`${label}: I1 ${commits} release commits for Riley on one date`);
    if (released > 1) fail(`${label}: I2 ${released} released dismissals for Riley on one date`);
    if (handed > 1) fail(`${label}: I3 ${handed} handed_over for Riley on one date`);
  } else if (!del && released < 2) fail(`${label}: baseline expected the double release to reproduce, got released=${released}`);
  return s;
}

describe(`P2-114s G/D/S guardian double release + delegate concurrency (${DRIVER}, expect=${EXPECT})`, { concurrency: 1 }, () => {
  before(async () => {
    db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready();
    await db.run(`INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status) VALUES (?, ?, ?, 'driver-riley-p2114s', ?, 'active')`, [randomUUID(), IDS.tenant, OAK, RILEY]);
  });
  after(async () => { note(`BAD=${JSON.stringify(BAD)}`); await app?.close(); await db?.close(); await probeDrop(); });

  it('G1 same guardian, sequential: full flow at VR (S1) then at VS (S2), both sessions ACTIVE same date (API-created)', async () => {
    const [A1, A2] = await legs(2); const g = await guardian(); const all: any[] = [];
    const x = await guardianFlow(A1, g, all); const y = await guardianFlow(A2, g, all);
    row('G1', `VR: ${x} | VS: ${y} | ${await dateTally('G1', [A1, A2], all)}`);
  });
  it('G2 different guardians: guardian #1 at VR, guardian #2 at VS', async () => {
    const [A1, A2] = await legs(2); const all: any[] = [];
    const x = await guardianFlow(A1, await guardian(), all); const y = await guardianFlow(A2, await guardian(), all);
    row('G2', `VR(g1): ${x} | VS(g2): ${y} | ${await dateTally('G2', [A1, A2], all)}`);
  });
  it('G3 different party: delegate pass at VR, guardian at VS', async () => {
    const [A1, A2] = await legs(2); const all: any[] = []; const del = await delegation(); const tok = await pass(del);
    const v1 = await validate(tok, A1.v); const r1 = await reserve(del, A1.s, A1.v); const c1 = await commit(del, rid(r1)); const h1 = await vHand(A1.d, A1.v); const p1 = await confirmPh(A1.d, commitId(c1)); all.push(v1, r1, c1, h1.vr, h1.h, p1);
    const y = await guardianFlow(A2, await guardian(), all);
    row('G3', `VR(delegate): validate ${cm(v1)} reserve ${cm(r1)} commit ${cm(c1)} handoff ${cm(h1.h)} confirm ${cm(p1)} | VS(guardian): ${y} | ${await dateTally('G3', [A1, A2], all)}`);
  });
  it('STD Standard mode: two STANDARD sessions same date, handoff + confirm at VR then VS', async () => {
    const [A1, A2] = await legs(2, 'STANDARD'); const all: any[] = []; const out: string[] = [];
    for (const [t, L] of [['VR', A1], ['VS', A2]] as const) { const h = await postK(`/v1/dismissals/${L.d}/handoff`, PICK, { expectedVersion: await dVer(L.d), visitId: L.v }); const rc = (await db.get(`SELECT release_commit_id FROM student_dismissal WHERE id = ?`, [L.d])).release_commit_id; const p = rc ? await confirmPh(L.d, String(rc)) : null; all.push(h, p); out.push(`${t}: handoff ${cm(h)} confirm ${p ? cm(p) : 'n/a(no commit id)'}`); }
    row('STD', `${out.join(' | ')} | ${await dateTally('STD', [A1, A2], all)}`);
  });

  const N2 = Number(process.env.PROBE_R2 ?? (DRIVER === 'pg' ? 24 : 6)); const N3 = Number(process.env.PROBE_R3 ?? (DRIVER === 'pg' ? 12 : 4));
  for (const [ways, n] of [[2, N2], [3, N3]] as const) it(`GR race ${n}x${ways}: guardian reserved at every leg, then commit+handoff+confirm fired concurrently`, async () => {
    const hist: Record<string, number> = {}; let doubles = 0;
    for (let i = 0; i < n; i++) {
      const L = await legs(ways); const g = await guardian(); const all: any[] = [];
      const rs = []; for (const x of L) rs.push(await guardianPrep(x, g, all));
      const out = (await Promise.all(L.map((x, k) => guardianFinish(x, rs[k], all, ['R', 'S', 'T'][k])))).join(' | ');
      hist[out] = (hist[out] ?? 0) + 1; const t = await dateTally(`GR${ways}#${i}`, L, all); if (!/released=1 /.test(t)) doubles++;
    }
    row(`GR ${n}x${ways}`, `rounds with >1 release=${doubles}/${n} | ${JSON.stringify(hist)}`);
  });
  for (const [ways, n] of [[2, N2], [3, N3]] as const) it(`D race ${n}x${ways}: one delegation reserved at ${ways} visits in ${ways} same-date sessions; commits fired concurrently`, async () => {
    const hist: Record<string, number> = {}; let badRound = 0;
    for (let i = 0; i < n; i++) {
      const L = await legs(ways); const del = await delegation(); const tok = await pass(del); const all: any[] = []; const rs = [];
      for (const x of L) { all.push(await validate(tok, x.v)); const r = await reserve(del, x.s, x.v); all.push(r); rs.push(r); }
      const cs = await Promise.all(rs.map((r) => commit(del, rid(r)))); all.push(...cs);
      const codes = cs.map(cm).sort(); hist[codes.join(',')] = (hist[codes.join(',')] ?? 0) + 1;
      const ok = cs.filter((c) => c.statusCode === 200).length; const ac = cs.filter((c) => cm(c) === '409/ALREADY_CONSUMED').length;
      if (ok !== 1 || ac !== ways - 1) { badRound++; fail(`D${ways}#${i}: I7 commits ${codes.join(',')}`); }
      await dateTally(`D${ways}#${i}`, L, all, del);
    }
    row(`D ${n}x${ways}`, `rounds violating 1x200+(n-1)x409 ALREADY_CONSUMED=${badRound}/${n} | ${JSON.stringify(hist)}`);
  });

  it('S stale (VR,Riley) visit_party row naming the consumed delegation: every plausible route at VR', async () => {
    const [A1, A2] = await legs(2); const del = await delegation(); const tok = await pass(del); const all: any[] = [];
    await validate(tok, A1.v); const r1 = await reserve(del, A1.s, A1.v); await validate(tok, A2.v); const r2 = await reserve(del, A2.s, A2.v);
    const c2 = await commit(del, rid(r2)); all.push(r1, r2, c2);
    const pr = await db.get(`SELECT delegation_id FROM visit_party WHERE visit_id = ? AND student_id = ?`, [A1.v, RILEY]);
    const t: Record<string, any> = {};
    t.validateVR = await validate(tok, A1.v);
    t.delegReserveVR = await reserve(del, A1.s, A1.v);
    t.delegCommitOldVR = await commit(del, rid(r1));
    t.neutralReserveVR = await postK(`/v1/visits/${A1.v}/students/${RILEY}/reserve-release`, RCC, { sessionId: A1.s, authorizationRevision: 1, edgeEpoch: 1 });
    t.neutralCommitOldVR = await postK(`/v1/release-reservations/${rid(r1)}/commit-consumption`, RCC, {});
    t.verifyVR = await verify(A1.v);
    t.handoffVR = await handoff(A1.d, A1.v, vid(t.verifyVR));
    t.handoffVRdeleg = await postK(`/v1/dismissals/${A1.d}/handoff`, RCC, { expectedVersion: await dVer(A1.d), visitId: A1.v, verificationId: vid(t.verifyVR), delegationId: del });
    t.confirmVRwithVScommit = await confirmPh(A1.d, commitId(c2));
    t.guardianArrivalVR = await postK(`/v1/visits/${A1.v}/guardian-arrival`, VER, { studentId: RILEY, guardianUserId: await guardian() });
    t.getVisits = await app.inject({ method: 'GET', url: `/v1/visits?sessionId=${A1.s}`, headers: authHeaders(RCC, OAK, randomUUID()) });
    all.push(...Object.values(t));
    const dR = await db.get(`SELECT state, release_commit_id FROM student_dismissal WHERE id = ?`, [A1.d]);
    const leak = (() => { try { return /consumed|release_authorized|handed_over/.test(JSON.stringify(t.getVisits.json())) ; } catch { return false; } })();
    if (dR.release_commit_id || ['release_authorized', 'handed_over'].includes(String(dR.state))) fail(`S: VR dismissal released via the stale row (${dR.state})`);
    for (const [k, r] of Object.entries(t)) if (k !== 'getVisits' && k !== 'verifyVR' && k !== 'guardianArrivalVR' && r.statusCode === 200 && !(k === 'validateVR' && r.json().valid === false)) fail(`S: ${k} returned 200`);
    row('S', `VS commit ${cm(c2)} | VR visit_party names consumed delegation=${pr?.delegation_id === del} | ${Object.entries(t).map(([k, r]) => `${k} ${cm(r)}`).join(' ; ')} | VR dismissal state=${dR.state} commit=${dR.release_commit_id ? 'SET' : 'null'} | GET /v1/visits mentions consumed/released=${leak}`);
    await dateTally('S', [A1, A2], all, del);
  });

  it('verdict', () => { assert.deepEqual(BAD, [], BAD.join(' ; ')); });
});
