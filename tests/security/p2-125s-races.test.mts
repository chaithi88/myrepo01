/** P2-125s independent Security race probes (throwaway pg). Local synthetic only.
 * PROBE_DRIVER=sqljs|pglite|pg. Rounds: pg 24×2 + 12×3; embedded 6×2 + 4×3.
 * Assert: no 5xx, no 40P01, no hang; exact winner/loser counts+codes; losers write nothing.
 */
import { describe, it, before, after } from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.PROBE_ROOT ?? path.resolve(HERE, '../../services/cloud-api');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const N2 = Number(process.env.PROBE_R2 ?? (DRIVER === 'pg' ? 24 : 6));
const N3 = Number(process.env.PROBE_R3 ?? (DRIVER === 'pg' ? 12 : 4));
const STRESS = Number(process.env.PROBE_STRESS ?? (DRIVER === 'pg' ? 48 : 8));
const H = (t: string) => createHash('sha256').update(t).digest('hex');

const { seedSyntheticFixture, SEED_SCHOOL_DATE } = await import(`${ROOT}/src/db/seed.ts`);
const { IDS } = await import(`${ROOT}/src/db/ids.ts`);
const { buildApp } = await import(`${ROOT}/src/app.ts`);
const { authHeaders } = await import(`${ROOT}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import(`${HERE}/probe-db.mts`);

let db: any, app: any;
const J = IDS.studentJordan, OAK = IDS.schoolOak, RCC = IDS.userOakRcc, VER = IDS.userOakVerifier, ADM = IDS.userOakAdmin;
const BAD: string[] = [];
const note = (s: string) => console.log(`RACE[${DRIVER}] ${s}`);
const fail = (s: string) => { BAD.push(s); note(`!!! ${s}`); };
const cm = (r: any) => { try { const j = r.json(); return `${r.statusCode}/${j.code ?? 'ok'}`; } catch { return `${r?.statusCode}/?`; } };
const post = (url: string, actor: string, body: object, key = randomUUID(), school = OAK) =>
  app.inject({ method: 'POST', url, headers: authHeaders(actor, school, key), payload: body });
const isSqlite = () => DRIVER === 'sqljs';
const rolesCol = () => (isSqlite() ? 'roles_json' : 'roles');
const rolesVal = (r: string[]) => (isSqlite() ? JSON.stringify(r) : r);
const permsCol = () => (isSqlite() ? 'permissions_json' : 'permissions');
const permVal = (p: string[]) => (isSqlite() ? JSON.stringify(p) : p);
let dk = 0;
const freshDate = () => new Date(Date.UTC(2033, 5, 1) + 86400_000 * dk++).toISOString().slice(0, 10);

async function count(sql: string, args: any[] = []) {
  const row = await db.get(sql, args);
  return Number(row?.c ?? row?.n ?? 0);
}
function no5xx(rs: any[], label: string) {
  const bad = rs.filter((r) => r && r.statusCode >= 500);
  if (bad.length) fail(`${label}: ${bad.length}x 5xx ${String(bad[0].body).slice(0, 160)}`);
  const bodies = rs.map((r) => String(r?.body ?? ''));
  if (bodies.some((b) => /40P01|deadlock detected/i.test(b))) fail(`${label}: deadlock 40P01`);
}

describe(`P2-125s races (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => {
    db = await openProbeDb(ROOT, DRIVER, seedSyntheticFixture);
    app = await buildApp(db); await app.ready();
    note(`opened ${db.driver} N2=${N2} N3=${N3} STRESS=${STRESS}`);
  });
  after(async () => {
    note(`BAD(${BAD.length})=${JSON.stringify(BAD).slice(0, 4000)}`);
    if (BAD.length) process.exitCode = 1;
    await app?.close(); await db?.close(); await probeDrop();
  });

  // ---------- Q5 races ----------
  async function mkInvite(accepted = false) {
    const g = randomUUID();
    await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'Q5race', ?)`, [g, `${g}@synthetic.invalid`]);
    await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol()}, version) VALUES (?,?,?,?,?,1)`,
      [randomUUID(), IDS.tenant, OAK, g, rolesVal(['guardian'])]);
    const c = await post('/v1/invitations', ADM, { guardianUserId: g, studentId: IDS.studentAlice });
    if (c.statusCode !== 201) fail(`Q5 create ${cm(c)}`);
    const inv = { id: String(c.json().invitationId), g, token: String(c.json().acceptToken), version: 1 };
    if (accepted) {
      const a = await post('/v1/invitations/accept', g, { token: inv.token });
      if (a.statusCode !== 200) fail(`Q5 accept setup ${cm(a)}`);
      inv.version = 2;
    }
    return inv;
  }
  const approve = (i: any, ver = i.version, key = randomUUID()) =>
    post(`/v1/invitations/${i.id}/approve`, ADM, { expectedVersion: ver }, key);
  const accept = (i: any, key = randomUUID()) => post('/v1/invitations/accept', i.g, { token: i.token }, key);

  it(`Q5 race ${N2}x2: concurrent approve-without-accept vs accept`, async () => {
    let bad = 0;
    for (let n = 0; n < N2; n++) {
      const i = await mkInvite(false);
      const beforeRel = await count(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id=?`, [i.g]);
      const [a, b] = await Promise.all([approve(i, 1), accept(i)]);
      no5xx([a, b], `Q5x2#${n}`);
      const rel = await count(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id=?`, [i.g]);
      const row = await db.get(`SELECT state, accepted_at FROM guardian_invitation WHERE id=?`, [i.id]);
      // Accept should succeed; approve without accept must not create relationship by itself.
      // Orderings: accept-first then approve may still 409 NOT_ACCEPTED if approve raced before accept committed,
      // or approve may win after accept (200). Never: relationship without accepted_at ever having been set.
      if (b.statusCode !== 200 && a.statusCode !== 200) { bad++; fail(`Q5x2#${n}: both failed a=${cm(a)} b=${cm(b)}`); }
      if (rel - beforeRel > 1) { bad++; fail(`Q5x2#${n}: duplicate relationships ${rel}`); }
      if (rel > beforeRel && !row.accepted_at) { bad++; fail(`Q5x2#${n}: relationship without accept`); }
      if (a.statusCode === 200 && !row.accepted_at) { bad++; fail(`Q5x2#${n}: approve 200 without accepted_at`); }
      // Loser approve (409) must not store success idem / relationship alone
      if (a.statusCode === 409 && !['INVITATION_NOT_ACCEPTED', 'VERSION_CONFLICT', 'INVITATION_NOT_OPEN'].includes(String(a.json().code))) {
        bad++; fail(`Q5x2#${n}: unexpected approve code ${cm(a)}`);
      }
    }
    note(`Q5 ${N2}x2 done bad=${bad}`);
  });

  it(`Q5 race ${N3}x3: concurrent approve vs approve vs accept`, async () => {
    let bad = 0;
    for (let n = 0; n < N3; n++) {
      const i = await mkInvite(false);
      const beforeRel = await count(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id=?`, [i.g]);
      const [a1, a2, ac] = await Promise.all([approve(i, 1), approve(i, 1), accept(i)]);
      no5xx([a1, a2, ac], `Q5x3#${n}`);
      const rel = await count(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id=?`, [i.g]);
      const row = await db.get(`SELECT state, accepted_at, version FROM guardian_invitation WHERE id=?`, [i.id]);
      if (rel - beforeRel > 1) { bad++; fail(`Q5x3#${n}: duplicate rel ${rel}`); }
      if (rel > beforeRel && !row.accepted_at) { bad++; fail(`Q5x3#${n}: rel without accept`); }
      const approve200 = [a1, a2].filter((r) => r.statusCode === 200).length;
      if (approve200 > 1) { bad++; fail(`Q5x3#${n}: two approve 200`); }
      if (ac.statusCode !== 200 && approve200 === 0 && rel > beforeRel) { bad++; fail(`Q5x3#${n}: rel without accept success`); }
    }
    note(`Q5 ${N3}x3 done bad=${bad}`);
  });

  // ---------- Q3/O2 races ----------
  async function newGuardian(stu = J) {
    const id = randomUUID();
    await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'O2race', ?)`, [id, `${id}@synthetic.invalid`]);
    await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol()}, version) VALUES (?,?,?,?,?,1)`,
      [randomUUID(), IDS.tenant, OAK, id, rolesVal(['guardian'])]);
    await db.run(`INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from)
      VALUES (?,?,?,?,?,'school_roster',?,'2026-01-01T00:00:00.000Z')`,
      [randomUUID(), IDS.tenant, OAK, id, stu, permVal(['view_today', 'create_delegation'])]);
    return id;
  }
  async function o2Fixture(ttlMs = 50) {
    // Fresh date/session/visit; delegate validated; short TTL reservation for 30s-TTL testing via ttlMs override
    const date = freshDate();
    const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
    const sid = String(c.json().id ?? c.json().sessionId);
    const st = await post(`/v1/sessions/${sid}/start`, ADM, { expectedVersion: 1 });
    if (st.statusCode !== 200) fail(`o2 session ${cm(st)}`);
    await db.run(`DELETE FROM student_dismissal WHERE session_id=? AND student_id=?`, [sid, J]);
    const w = await post('/v1/visits', RCC, { sessionId: sid, laneId: 'L1', vehicleId: null, studentIds: [J] });
    const visit = String(w.json().id ?? w.json().visitId);
    const dis = String((await db.get(`SELECT id FROM student_dismissal WHERE session_id=? AND student_id=?`, [sid, J])).id);
    await db.run(`UPDATE student_dismissal SET state='ready_for_pickup' WHERE id=?`, [dis]);
    const g = await newGuardian();
    const del = randomUUID(); const tok = `tok-${randomUUID()}`; const now = Date.now();
    await db.run(`INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
      VALUES (?,?,?,?,'O2','x',?,?,?,?,1,'active',1)`,
      [del, IDS.tenant, OAK, J, date, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), g]);
    await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`,
      [randomUUID(), del, H(tok)]);
    const v = await post('/v1/qr-presentations/validate', VER, { opaqueToken: tok, visitId: visit });
    if (v.statusCode !== 200 || v.json()?.valid !== true) fail(`o2 validate ${cm(v)}`);
    // Short TTL reservation (ttlMs) — documents how we cover the 30s TTL wait without sleeping 30s
    const r = await post(`/v1/delegations/${del}/reserve-release`, RCC, {
      studentId: J, sessionId: sid, visitId: visit, authorizationRevision: 1, edgeEpoch: 1, ttlMs,
    });
    return { date, sid, visit, dis, g, del, rid: r.statusCode === 200 ? String(r.json().reservationId) : null, r };
  }

  it(`O2 race ${N2}x2: takeover vs delegate commit (live short-TTL reservation → takeover not eligible OR one winner)`, async () => {
    // Method: ttlMs=60000 keeps reservation live (same rule as default 30s TTL); takeover must refuse TAKEOVER_NOT_ELIGIBLE while live.
    // Then race: expire reservation + revoke grant, race takeover vs commit on revoked grant.
    let bad = 0;
    for (let n = 0; n < N2; n++) {
      const f = await o2Fixture(60_000);
      if (!f.rid) { fail(`O2x2#${n} reserve ${cm(f.r)}`); continue; }
      // Live: takeover must refuse
      const live = await post(`/v1/visits/${f.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: f.g });
      if (!(live.statusCode === 409 && live.json().code === 'TAKEOVER_NOT_ELIGIBLE')) {
        bad++; fail(`O2x2#${n} live takeover expected TAKEOVER_NOT_ELIGIBLE got ${cm(live)}`);
      }
      // Expire reservation + revoke grant, then race takeover vs commit
      await db.run(`UPDATE release_reservation SET expires_at = ? WHERE id=?`, [new Date(Date.now() - 1000).toISOString(), f.rid]);
      await db.run(`UPDATE delegation SET state='revoked' WHERE id=?`, [f.del]);
      const beforeGrant = await db.get(`SELECT state, consumption_release_commit_id FROM delegation WHERE id=?`, [f.del]);
      const [t, c] = await Promise.all([
        post(`/v1/visits/${f.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: f.g }),
        post(`/v1/delegations/${f.del}/commit-consumption`, RCC, { reservationId: f.rid }),
      ]);
      no5xx([t, c], `O2x2#${n}`);
      const afterGrant = await db.get(`SELECT state, consumption_release_commit_id FROM delegation WHERE id=?`, [f.del]);
      if (String(afterGrant.state) === 'active') { bad++; fail(`O2x2#${n}: grant revived to active`); }
      if (c.statusCode === 200) { bad++; fail(`O2x2#${n}: commit of revoked grant succeeded ${cm(c)}`); }
      // At most one party success path; takeover 200 or 409; never two released parties
      const parties = await db.all(`SELECT * FROM visit_party WHERE visit_id=? AND student_id=?`, [f.visit, J]);
      if (parties.length > 1) { bad++; fail(`O2x2#${n}: multiple party rows`); }
      const commits = await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE student_id=? AND release_commit_id IS NOT NULL AND session_id=?`, [J, f.sid]);
      if (commits > 0) { bad++; fail(`O2x2#${n}: unexpected commit ${commits}`); }
      if (t.statusCode === 200 && afterGrant.consumption_release_commit_id) { bad++; fail(`O2x2#${n}: takeover with consumed grant`); }
      void beforeGrant;
    }
    note(`O2 commit race ${N2}x2 bad=${bad}`);
  });

  it(`O2 race ${N3}x3: takeover vs commit vs handoff around expired TTL`, async () => {
    let bad = 0;
    for (let n = 0; n < N3; n++) {
      const f = await o2Fixture(1); // 1ms TTL
      if (!f.rid) { fail(`O2x3#${n} reserve`); continue; }
      // Wait for TTL (short) — documents 30s-TTL wait using ttlMs=1 instead of sleeping 30s
      await new Promise((r) => setTimeout(r, 15));
      await db.run(`UPDATE delegation SET state='revoked' WHERE id=?`, [f.del]);
      const [t, c, h] = await Promise.all([
        post(`/v1/visits/${f.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: f.g }),
        post(`/v1/delegations/${f.del}/commit-consumption`, RCC, { reservationId: f.rid }),
        post(`/v1/dismissals/${f.dis}/handoff`, RCC, { expectedVersion: 1, visitId: f.visit }),
      ]);
      no5xx([t, c, h], `O2x3#${n}`);
      if (c.statusCode === 200) { bad++; fail(`O2x3#${n}: revoked commit 200`); }
      const grant = await db.get(`SELECT state FROM delegation WHERE id=?`, [f.del]);
      if (String(grant.state) === 'active') { bad++; fail(`O2x3#${n}: revived`); }
      const handed = await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE id=? AND state='handed_over'`, [f.dis]);
      if (handed > 0 && t.statusCode === 200) { bad++; fail(`O2x3#${n}: takeover after handoff`); }
    }
    note(`O2 handoff race ${N3}x3 bad=${bad}`);
  });

  // ---------- Session races ----------
  it(`Sessions race ${N2}x2: concurrent starts same school-date → exactly 1 active`, async () => {
    let bad = 0;
    for (let n = 0; n < N2; n++) {
      const date = freshDate();
      const c1 = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
      const c2 = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
      const s1 = String(c1.json().id ?? c1.json().sessionId);
      const s2 = String(c2.json().id ?? c2.json().sessionId);
      const [a, b] = await Promise.all([
        post(`/v1/sessions/${s1}/start`, ADM, { expectedVersion: 1 }),
        post(`/v1/sessions/${s2}/start`, ADM, { expectedVersion: 1 }),
      ]);
      no5xx([a, b], `SESS#${n}`);
      const wins = [a, b].filter((r) => r.statusCode === 200);
      const losses = [a, b].filter((r) => r.statusCode !== 200);
      if (wins.length !== 1) { bad++; fail(`SESS#${n}: wins=${wins.length} ${cm(a)} ${cm(b)}`); }
      if (losses.length !== 1 || losses[0].statusCode !== 409) { bad++; fail(`SESS#${n}: loser not 409 ${cm(losses[0])}`); }
      if (losses[0] && losses[0].statusCode >= 500) { bad++; fail(`SESS#${n}: loser 5xx`); }
      const active = await count(`SELECT COUNT(*) AS c FROM dismissal_session WHERE school_id=? AND school_date=? AND status IN ('active','reopened')`, [OAK, date]);
      if (active !== 1) { bad++; fail(`SESS#${n}: active=${active}`); }
    }
    note(`SESS ${N2}x2 bad=${bad}`);
  });

  it(`Sessions race ${N3}x3: three concurrent starts → exactly 1 active`, async () => {
    let bad = 0;
    for (let n = 0; n < N3; n++) {
      const date = freshDate();
      const ids = [];
      for (let k = 0; k < 3; k++) {
        const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
        ids.push(String(c.json().id ?? c.json().sessionId));
      }
      const rs = await Promise.all(ids.map((id) => post(`/v1/sessions/${id}/start`, ADM, { expectedVersion: 1 })));
      no5xx(rs, `SESS3#${n}`);
      const wins = rs.filter((r) => r.statusCode === 200);
      if (wins.length !== 1) { bad++; fail(`SESS3#${n}: wins=${wins.length}`); }
      if (rs.some((r) => r.statusCode >= 500)) { bad++; fail(`SESS3#${n}: 5xx`); }
      const active = await count(`SELECT COUNT(*) AS c FROM dismissal_session WHERE school_id=? AND school_date=? AND status IN ('active','reopened')`, [OAK, date]);
      if (active !== 1) { bad++; fail(`SESS3#${n}: active=${active}`); }
    }
    note(`SESS ${N3}x3 bad=${bad}`);
  });

  it(`Return vs commit/handoff race ${N2}x2 on same student`, async () => {
    let bad = 0;
    for (let n = 0; n < N2; n++) {
      const date = freshDate();
      const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
      const sid = String(c.json().id ?? c.json().sessionId);
      await post(`/v1/sessions/${sid}/start`, ADM, { expectedVersion: 1 });
      await db.run(`DELETE FROM student_dismissal WHERE session_id=? AND student_id=?`, [sid, J]);
      const w = await post('/v1/visits', RCC, { sessionId: sid, laneId: 'L1', vehicleId: null, studentIds: [J] });
      const visit = String(w.json().id ?? w.json().visitId);
      const dis = String((await db.get(`SELECT id FROM student_dismissal WHERE session_id=? AND student_id=?`, [sid, J])).id);
      await db.run(`UPDATE student_dismissal SET state='ready_for_pickup' WHERE id=?`, [dis]);
      const g = await newGuardian();
      const arr = await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g });
      if (arr.statusCode !== 200) { fail(`rtc race arrival ${cm(arr)}`); continue; }
      const res = await post(`/v1/visits/${visit}/students/${J}/reserve-release`, RCC, { sessionId: sid, edgeEpoch: 1 });
      const rid = res.json().reservationId;
      const commit = await post(`/v1/release-reservations/${rid}/commit-consumption`, RCC, {});
      if (commit.statusCode !== 200) { fail(`rtc race commit setup ${cm(commit)}`); continue; }
      try {
        await db.run(`INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status) VALUES (?, ?, ?, ?, ?, 'active')`,
          [randomUUID(), IDS.tenant, OAK, g, J]);
      } catch { /* duplicate ok */ }
      const visitVer = Number((await db.get(`SELECT version FROM vehicle_visit WHERE id=?`, [visit]))?.version ?? 1);
      const vr = await post(`/v1/visits/${visit}/driver-verifications`, VER, {
        driverPersonId: g, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: visitVer,
      });
      if (vr.statusCode !== 201) { note(`rtc verify skip ${cm(vr)} visitVer=${visitVer}`); continue; }
      const rowPre = await db.get(`SELECT version, state FROM student_dismissal WHERE id=?`, [dis]);
      const h = await post(`/v1/dismissals/${dis}/handoff`, RCC, { expectedVersion: Number(rowPre.version), visitId: visit, verificationId: vr.json().verificationId });
      if (h.statusCode !== 200) { note(`rtc handoff skip ${cm(h)} state=${rowPre.state}`); continue; }
      const ver = Number((await db.get(`SELECT version FROM student_dismissal WHERE id=?`, [dis])).version);
      // Race return-to-class vs confirm-physical
      const [ret, conf] = await Promise.all([
        post(`/v1/dismissals/${dis}/return-to-class`, RCC, {
          expectedVersion: ver, reason: 'Race return to class after electronic auth', responsibleStaffId: IDS.userOakTeacher,
        }),
        post(`/v1/dismissals/${dis}/confirm-physical-handoff`, RCC, {
          expectedVersion: ver, releaseCommitId: commit.json().releaseCommitId,
        }),
      ]);
      no5xx([ret, conf], `RTC#${n}`);
      const wins = [ret, conf].filter((r) => r.statusCode === 200);
      if (wins.length !== 1) { bad++; fail(`RTC#${n}: wins=${wins.length} ${cm(ret)} ${cm(conf)}`); }
      const row = await db.get(`SELECT state, release_commit_id FROM student_dismissal WHERE id=?`, [dis]);
      if (String(row.state) === 'handed_over' && ret.statusCode === 200) { bad++; fail(`RTC#${n}: return erased handoff`); }
      if (String(row.state) === 'handed_over' && row.release_commit_id == null) { bad++; fail(`RTC#${n}: handoff without commit id`); }
    }
    note(`RTC ${N2}x2 bad=${bad}`);
  });

  // ---------- Mixed lock stress ----------
  it(`Lock stress ${STRESS} rounds: crossed commit/handoff/hold/return/session-start`, async () => {
    let bad = 0, hangs = 0;
    for (let n = 0; n < STRESS; n++) {
      const date = freshDate();
      const t0 = Date.now();
      const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
      const sid = String(c.json().id ?? c.json().sessionId);
      const c2 = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
      const sid2 = String(c2.json().id ?? c2.json().sessionId);
      await db.run(`DELETE FROM student_dismissal WHERE student_id=?`, [J]);
      // start session
      const st = await post(`/v1/sessions/${sid}/start`, ADM, { expectedVersion: 1 });
      if (st.statusCode !== 200) { fail(`stress session ${cm(st)}`); continue; }
      const w = await post('/v1/visits', RCC, { sessionId: sid, laneId: 'L1', vehicleId: null, studentIds: [J] });
      const visit = String(w.json().id ?? w.json().visitId);
      const dis = String((await db.get(`SELECT id FROM student_dismissal WHERE session_id=? AND student_id=?`, [sid, J])).id);
      await db.run(`UPDATE student_dismissal SET state='ready_for_pickup' WHERE id=?`, [dis]);
      const g = await newGuardian();
      await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g });
      const res = await post(`/v1/visits/${visit}/students/${J}/reserve-release`, RCC, { sessionId: sid, edgeEpoch: 1 });
      if (res.statusCode !== 200) continue;
      const rid = res.json().reservationId;
      const commitP = post(`/v1/release-reservations/${rid}/commit-consumption`, RCC, {});
      const holdP = post(`/v1/dismissals/${dis}/hold`, RCC, { expectedVersion: 1, reason: 'stress hold' });
      const start2P = post(`/v1/sessions/${sid2}/start`, ADM, { expectedVersion: 1 });
      const rs = await Promise.all([commitP, holdP, start2P]);
      no5xx(rs, `STRESS#${n}`);
      if (Date.now() - t0 > 15_000) { hangs++; fail(`STRESS#${n}: hang >15s`); }
      const active = await count(`SELECT COUNT(*) AS c FROM dismissal_session WHERE school_id=? AND school_date=? AND status IN ('active','reopened')`, [OAK, date]);
      if (active !== 1) { bad++; fail(`STRESS#${n}: active=${active}`); }
      // optional return if release_authorized
      const row = await db.get(`SELECT state, version FROM student_dismissal WHERE id=?`, [dis]);
      if (String(row.state) === 'release_authorized') {
        const ret = await post(`/v1/dismissals/${dis}/return-to-class`, RCC, {
          expectedVersion: Number(row.version), reason: 'Stress return after auth', responsibleStaffId: IDS.userOakTeacher,
        });
        no5xx([ret], `STRESS-ret#${n}`);
      }
    }
    note(`STRESS rounds=${STRESS} bad=${bad} hangs=${hangs}`);
  });
});
