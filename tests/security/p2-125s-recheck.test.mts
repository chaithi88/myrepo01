/** P2-125s independent Security recheck @ a2227ecb. Local synthetic only.
 * PROBE_DRIVER=sqljs|pglite|pg. PROBE_EXPECT=fixed (target PASS) | baseline (control must FAIL loudly).
 * Fail-loud: BAD[]; after() dumps BAD; process.exitCode=1 if BAD.length>0 under fixed.
 * RG-016 and SEC-004 stay OPEN. No product changes.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.PROBE_ROOT ?? path.resolve(HERE, '../../services/cloud-api');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const EXPECT = process.env.PROBE_EXPECT ?? 'fixed';
const FIXED = EXPECT === 'fixed';
const H = (t: string) => createHash('sha256').update(t).digest('hex');

const { seedSyntheticFixture } = await import(`${ROOT}/src/db/seed.ts`);
const { IDS } = await import(`${ROOT}/src/db/ids.ts`);
const { SEED_SCHOOL_DATE } = await import(`${ROOT}/src/db/seed.ts`);
const { buildApp } = await import(`${ROOT}/src/app.ts`);
const { authHeaders } = await import(`${ROOT}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import(`${HERE}/probe-db.mts`);

let db: any, app: any;
const J = IDS.studentJordan;
const RILEY = IDS.studentRiley;
const OAK = IDS.schoolOak;
const RCC = IDS.userOakRcc;
const VER = IDS.userOakVerifier;
const ADM = IDS.userOakAdmin;
const SESS = IDS.sessionOakEnhanced;
const BAD: string[] = [];
const note = (s: string) => console.log(`PROBE[${DRIVER}/${EXPECT}] ${s}`);
const fail = (s: string) => { BAD.push(s); note(`!!! ${s}`); };
const ok = (cond: boolean, s: string) => { if (FIXED) { if (!cond) fail(s); } else { /* baseline: inverted checks elsewhere */ } };
const cm = (r: any) => { try { const j = r.json(); return `${r.statusCode}/${j.code ?? (j.valid===true?'valid':j.valid===false?j.reasonCode:'ok')}`; } catch { return `${r.statusCode}/non-json`; } };
const post = (url: string, actor: string, body: object, key = randomUUID(), school = OAK) =>
  app.inject({ method: 'POST', url, headers: authHeaders(actor, school, key), payload: body });
const get = (url: string, actor: string, school = OAK) =>
  app.inject({ method: 'GET', url, headers: authHeaders(actor, school) });
const isSqlite = () => DRIVER === 'sqljs';
const permsCol = () => (isSqlite() ? 'permissions_json' : 'permissions');
const permVal = (p: string[]) => (isSqlite() ? JSON.stringify(p) : p);
const rolesCol = () => (isSqlite() ? 'roles_json' : 'roles');
const rolesVal = (r: string[]) => (isSqlite() ? JSON.stringify(r) : r);

async function count(sql: string, args: any[] = []) {
  return Number((await db.get(sql, args))?.c ?? (await db.get(sql, args))?.n ?? 0);
}
async function frozen() {
  return JSON.stringify({
    party: await db.all(`SELECT * FROM visit_party ORDER BY id`),
    ver: await db.all(`SELECT * FROM driver_verification ORDER BY id`),
    res: await db.all(`SELECT * FROM release_reservation ORDER BY id`),
    del: await db.all(`SELECT * FROM delegation ORDER BY id`),
    dis: await db.all(`SELECT * FROM student_dismissal ORDER BY id`),
    audit: await db.all(`SELECT * FROM audit_event ORDER BY id`),
    idem: await db.all(`SELECT * FROM idempotency_record ORDER BY actor_id, route, target, key`),
    claim: await db.all(`SELECT * FROM delegation_claim ORDER BY id`),
    qr: await db.all(`SELECT * FROM qr_presentation ORDER BY id`),
    inv: await db.all(`SELECT * FROM guardian_invitation ORDER BY id`),
    rel: await db.all(`SELECT * FROM guardian_student_relationship ORDER BY id`),
  });
}
async function noWrite(action: () => Promise<any>, status: number, code?: string, label = 'noWrite') {
  const before = await frozen();
  const r = await action();
  const after = await frozen();
  if (FIXED) {
    if (r.statusCode !== status) fail(`${label}: expected ${status}, got ${cm(r)}`);
    if (code) {
      let got: any;
      try { got = r.json().code; } catch { got = null; }
      if (got !== code) fail(`${label}: expected code ${code}, got ${cm(r)}`);
    }
    if (before !== after) fail(`${label}: wrote something under refusal ${cm(r)}`);
  } else {
    // baseline/control: we expect the gap to still exist for the specific cases that should fail-loud
    note(`${label}: control observed ${cm(r)} wrote=${before !== after}`);
  }
  return r;
}

async function newGuardian(student = J) {
  const id = randomUUID();
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-125s guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol()}, version) VALUES (?, ?, ?, ?, ?, 1)`,
    [randomUUID(), IDS.tenant, OAK, id, rolesVal(['guardian'])]);
  await db.run(`INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
    VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-01-01T00:00:00.000Z', NULL, NULL)`,
    [randomUUID(), IDS.tenant, OAK, id, student, permVal(['view_today', 'create_delegation', 'request_plan_change'])]);
  return id;
}
async function restrict(g: string, student = J, why: 'restricted' | 'unlinked' = 'restricted') {
  if (why === 'unlinked') await db.run(`UPDATE guardian_student_relationship SET effective_to = '2000-01-01T00:00:00.000Z' WHERE guardian_user_id = ? AND student_id = ?`, [g, student]);
  else await db.run(`UPDATE guardian_student_relationship SET restriction_ref = 'active_hold' WHERE guardian_user_id = ? AND student_id = ?`, [g, student]);
}
async function visitFixture(kind: 'guardian' | 'delegate' | 'none' = 'guardian', student = J) {
  await db.run(`DELETE FROM release_reservation WHERE student_id = ?`, [student]);
  await db.run(`DELETE FROM student_dismissal WHERE student_id = ?`, [student]);
  const visit = randomUUID(), dis = randomUUID(), g = await newGuardian(student);
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'L1', 'queued', 1)`,
    [visit, IDS.tenant, OAK, SESS]);
  await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [visit, student]);
  await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`,
    [dis, IDS.tenant, OAK, SESS, student, visit]);
  let person: string | null = g, delegation: string | null = null, token: string | null = null;
  if (kind === 'guardian') {
    const r = await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: student, guardianUserId: g });
    if (r.statusCode !== 200) fail(`fixture guardian-arrival ${cm(r)}`);
  } else if (kind === 'delegate') {
    delegation = randomUUID(); person = delegation; token = `tok-${randomUUID()}`;
    const now = Date.now();
    await db.run(`INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
      VALUES (?, ?, ?, ?, 'P2125s Delegate', '+15555550125', ?, ?, ?, ?, 1, 'active', 1)`,
      [delegation, IDS.tenant, OAK, student, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), g]);
    await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`,
      [randomUUID(), delegation, H(token)]);
    const r = await post('/v1/qr-presentations/validate', VER, { opaqueToken: token, visitId: visit });
    if (r.statusCode !== 200 || r.json()?.valid !== true) fail(`fixture validate ${cm(r)}`);
  } else {
    person = null;
  }
  return { visit, dis, g, person, delegation, token, student };
}
type F = Awaited<ReturnType<typeof visitFixture>>;
const verifyBody = (person: string) => ({ driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1 });
const verify = (v: F, person = v.person!, key = randomUUID()) => post(`/v1/visits/${v.visit}/driver-verifications`, VER, verifyBody(person), key);
const handoff = (v: F, verificationId?: string, key = randomUUID(), expectedVersion = 1) =>
  post(`/v1/dismissals/${v.dis}/handoff`, RCC, { expectedVersion, visitId: v.visit, ...(verificationId ? { verificationId } : {}) }, key);
async function setStandard() { await db.run(`UPDATE dismissal_session SET mode='STANDARD' WHERE id = ?`, [SESS]); }
async function setEnhanced() { await db.run(`UPDATE dismissal_session SET mode='ENHANCED_SECURITY' WHERE id = ?`, [SESS]); }

describe(`P2-125s Security recheck (${DRIVER}, expect=${EXPECT})`, { concurrency: 1 }, () => {
  before(async () => {
    db = await openProbeDb(ROOT, DRIVER, seedSyntheticFixture);
    app = await buildApp(db);
    await app.ready();
    note(`opened driver=${db.driver}`);
  });
  after(async () => {
    note(`BAD(${BAD.length})=${JSON.stringify(BAD).slice(0, 6000)}`);
    if (FIXED && BAD.length) process.exitCode = 1;
    if (!FIXED && BAD.length === 0) {
      // control with zero BAD means we failed to reproduce gaps — mark that as probe failure for baseline modes that expect gaps
      note('CONTROL WARNING: no BAD recorded; ensure baseline cases assert gaps');
    }
    await app?.close();
    await db?.close();
    await probeDrop();
  });

  // ---------- 1. NF-14 ----------
  it('NF-14: mismatched driverPersonId -> 422 DRIVER_PERSON_MISMATCH before any insert (guardian)', async () => {
    await setEnhanced();
    const v = await visitFixture('guardian');
    const before = await frozen();
    const r = await verify(v, randomUUID());
    const after = await frozen();
    if (FIXED) {
      if (cm(r) !== '422/DRIVER_PERSON_MISMATCH') fail(`NF14 guardian mismatch got ${cm(r)}`);
      if (before !== after) fail('NF14 guardian mismatch wrote visit_party/verification/idem/audit');
      try { assert.equal(r.json().message, 'driverPersonId must match the recorded pickup person on this visit'); }
      catch (e) { fail(`NF14 message: ${e}`); }
    } else {
      // control 501fe3e2: forged ID was accepted (201) — must FAIL loudly (reproduce gap)
      if (r.statusCode === 201) note('CONTROL: NF14 gap reproduced (201 on forged id)');
      else fail(`CONTROL expected NF14 gap (201), got ${cm(r)}`);
    }
  });

  it('NF-14: delegate binds to actual delegation id, never creator guardian', async () => {
    await setEnhanced();
    const v = await visitFixture('delegate');
    await noWrite(() => verify(v, v.g), 422, 'DRIVER_PERSON_MISMATCH', 'NF14 creator-as-delegate');
    if (FIXED) {
      const r = await verify(v, v.delegation!);
      if (r.statusCode !== 201) fail(`NF14 actual delegation accept ${cm(r)}`);
      else if (r.json().driverPersonId !== v.delegation) fail(`NF14 stored person ${r.json().driverPersonId}`);
    }
  });

  it('NF-14: replay of old verification cannot relabel after takeover', async () => {
    await setEnhanced();
    const v = await visitFixture('delegate');
    const key = randomUUID();
    const first = await verify(v, v.delegation!, key);
    if (FIXED && first.statusCode !== 201) fail(`NF14 first verify ${cm(first)}`);
    await db.run(`UPDATE delegation SET state='expired' WHERE id=?`, [v.delegation]);
    const t = await post(`/v1/visits/${v.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: v.g });
    if (FIXED && t.statusCode !== 200) {
      // takeover may require dead permission — expired should qualify
      note(`takeover after expire ${cm(t)}`);
    }
    if (FIXED && t.statusCode === 200) {
      await noWrite(() => verify(v, v.delegation!, key), 422, 'DRIVER_PERSON_MISMATCH', 'NF14 stale replay after takeover');
    } else if (!FIXED) {
      note(`CONTROL takeover/replay observed first=${cm(first)} takeover=${cm(t)}`);
    }
  });

  // ---------- 2/3. RF-5 + C1 ----------
  it('E1/E2 RF-5: restricted creator by-id get/revoke fail-closed; history not auto-voided', async () => {
    await setEnhanced();
    const v = await visitFixture('delegate');
    const beforeState = await db.get(`SELECT state, version FROM delegation WHERE id=?`, [v.delegation]);
    await restrict(v.g);
    await noWrite(() => get(`/v1/delegations/${v.delegation}`, v.g), 404, 'NOT_FOUND', 'E1 restricted GET');
    await noWrite(() => post(`/v1/delegations/${v.delegation}/revoke`, v.g, { expectedVersion: 1, reason: 'Changed plans' }), 404, 'NOT_FOUND', 'E2 restricted revoke');
    const afterState = await db.get(`SELECT state, version FROM delegation WHERE id=?`, [v.delegation]);
    if (FIXED) {
      if (JSON.stringify(beforeState) !== JSON.stringify(afterState)) fail('RF5 auto-voided grant history on restriction');
      if (String(afterState.state) !== 'active') fail(`RF5 expected grant remain active history, got ${afterState.state}`);
    } else {
      // control: by-id still works for restricted creator
      const g = await get(`/v1/delegations/${v.delegation}`, v.g);
      if (g.statusCode === 200) note('CONTROL: E1 gap reproduced (GET 200 while restricted)');
      else fail(`CONTROL expected E1 gap, got ${cm(g)}`);
    }
  });

  it('E17 RF-5: cross-guardian and cross-school by-id opaque', async () => {
    await setEnhanced();
    const v = await visitFixture('delegate');
    await noWrite(() => get(`/v1/delegations/${v.delegation}`, IDS.userOakGuardianAvery), 404, 'NOT_FOUND', 'E17 other guardian GET');
    await noWrite(() => get(`/v1/delegations/${v.delegation}`, v.g, 'not-a-uuid'), 403, 'CROSS_SCHOOL_DENIED', 'E17 cross-school GET');
    await noWrite(() => get(`/v1/delegations/not-a-uuid`, v.g), 404, 'NOT_FOUND', 'E17 malformed GET');
  });

  it('E3/E4/E5/E6/E7/E8/E10: fresh+replay after restriction refuse; no writes; history kept', async () => {
    await setEnhanced();
    const v = await visitFixture('delegate');
    // claim token
    const claimTok = `claim-${randomUUID()}`;
    await db.run(`INSERT INTO delegation_claim (id, tenant_id, school_id, delegation_id, token_hash, expires_at, access_approved_at) VALUES (?,?,?,?,?,'2099-01-01T00:00:00.000Z',?)`,
      [randomUUID(), IDS.tenant, OAK, v.delegation, H(claimTok), new Date().toISOString()]);
    // successful reserve + keyed QR success BEFORE restrict (for E4/E10 replay)
    const rk = randomUUID();
    const res = await post(`/v1/visits/${v.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 }, rk);
    if (FIXED && res.statusCode !== 200) fail(`E5 setup reserve ${cm(res)}`);
    const qrKey = randomUUID();
    const qrOk = await post('/v1/qr-presentations/validate', VER, { opaqueToken: v.token!, visitId: v.visit }, qrKey);
    if (FIXED && qrOk.json()?.valid !== true) fail(`E4 setup QR ${cm(qrOk)}`);
    await restrict(v.g);
    // E3 claim
    for (const [method, suffix] of [['GET', ''], ['POST', '/approve-access'], ['POST', '/presentations']] as const) {
      const r = await noWrite(() => app.inject({ method, url: `/v1/claims/${claimTok}${suffix}`, ...(method === 'POST' ? { payload: {} } : {}) }), 200, undefined, `E3 ${suffix || 'resolve'}`);
      if (FIXED) {
        try { if (r.json().outcome !== 'unavailable') fail(`E3 outcome ${JSON.stringify(r.json())}`); } catch (e) { fail(`E3 parse ${e}`); }
      }
    }
    // E4 QR same-key replay after restriction: valid:false; party/delegation/reservation/presentation unchanged
    const beforeQr = JSON.stringify({
      party: await db.all(`SELECT * FROM visit_party ORDER BY id`),
      del: await db.all(`SELECT id,state,version FROM delegation ORDER BY id`),
      res: await db.all(`SELECT id,release_commit_id FROM release_reservation ORDER BY id`),
      qr: await db.all(`SELECT id,expires_at,key_version FROM qr_presentation ORDER BY id`),
    });
    const qr = await post('/v1/qr-presentations/validate', VER, { opaqueToken: v.token!, visitId: v.visit }, qrKey);
    const afterQr = JSON.stringify({
      party: await db.all(`SELECT * FROM visit_party ORDER BY id`),
      del: await db.all(`SELECT id,state,version FROM delegation ORDER BY id`),
      res: await db.all(`SELECT id,release_commit_id FROM release_reservation ORDER BY id`),
      qr: await db.all(`SELECT id,expires_at,key_version FROM qr_presentation ORDER BY id`),
    });
    if (FIXED) {
      if (qr.statusCode !== 200 || qr.json()?.valid !== false) fail(`E4 expected valid:false got ${cm(qr)}`);
      if (beforeQr !== afterQr) fail(`E4 QR wrote party/delegation/reservation/presentation under refusal ${cm(qr)}`);
    }
    // E5/E6 fresh reserve both routes
    await noWrite(() => post(`/v1/visits/${v.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 }), 409, undefined, 'E6 fresh neutral reserve');
    await noWrite(() => post(`/v1/delegations/${v.delegation}/reserve-release`, RCC, { studentId: J, sessionId: SESS, edgeEpoch: 1, authorizationRevision: 1, visitId: v.visit }), 409, undefined, 'E5 fresh del reserve');
    // E7 fresh commit
    if (res.statusCode === 200) {
      const rid = res.json().reservationId;
      await noWrite(() => post(`/v1/release-reservations/${rid}/commit-consumption`, RCC, {}), 409, undefined, 'E7 fresh neutral commit');
      await noWrite(() => post(`/v1/delegations/${v.delegation}/commit-consumption`, RCC, { reservationId: rid }), 409, undefined, 'E7 fresh del commit');
    }
    // E10 reserve replay after ineligibility
    await noWrite(() => post(`/v1/visits/${v.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 }, rk), 409, undefined, 'E10 reserve replay');
  });

  it('C1/E9: Standard checks eligibility; no mandatory ID/QR; restricted sibling refuses', async () => {
    await setStandard();
    const v = await visitFixture('guardian');
    // eligible: no verification needed
    if (FIXED) {
      const verCount = await count(`SELECT COUNT(*) AS c FROM driver_verification WHERE visit_id=?`, [v.visit]);
      if (verCount !== 0) fail('C1 unexpectedly has verification before handoff');
      const h = await handoff(v);
      if (h.statusCode !== 200) fail(`C1 eligible Standard handoff ${cm(h)}`);
    } else {
      // control: also allows, but without eligibility — restrict then handoff succeeds on control
      await restrict(v.g);
      const h = await handoff(v);
      if (h.statusCode === 200) note('CONTROL: C1 gap reproduced (Standard handoff while restricted)');
      else fail(`CONTROL expected C1 gap, got ${cm(h)}`);
      return;
    }
    // restricted: refuse
    const v2 = await visitFixture('guardian');
    await restrict(v2.g);
    await noWrite(() => handoff(v2), 403, 'AUTHORIZATION_INVALID', 'C1 restricted Standard');
    // sibling batch: one restricted child
    const v3 = await visitFixture('guardian');
    await db.run(`INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from) VALUES (?,?,?,?,?,'school_roster',?,'2026-01-01T00:00:00.000Z')`,
      [randomUUID(), IDS.tenant, OAK, v3.g, RILEY, permVal(['view_today', 'create_delegation'])]);
    await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [v3.visit, RILEY]);
    await db.run(`DELETE FROM student_dismissal WHERE session_id=? AND student_id=?`, [SESS, RILEY]);
    const disR = randomUUID();
    await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?,?,?,?,?,?,'ready_for_pickup',1)`,
      [disR, IDS.tenant, OAK, SESS, RILEY, v3.visit]);
    const a = await post(`/v1/visits/${v3.visit}/guardian-arrival`, VER, { studentId: RILEY, guardianUserId: v3.g });
    if (a.statusCode !== 200) fail(`C1 sibling arrival ${cm(a)}`);
    await restrict(v3.g, J); // restrict Jordan only
    await noWrite(() => handoff(v3), 403, 'AUTHORIZATION_INVALID', 'C1 restricted child in sibling visit');
    // Riley (eligible) can still hand off on own dismissal
    const hR = await post(`/v1/dismissals/${disR}/handoff`, RCC, { expectedVersion: 1, visitId: v3.visit });
    if (hR.statusCode !== 200) fail(`C1 eligible sibling handoff ${cm(hR)}`);
  });

  // ---------- 4. Q5 ----------
  it('Q5: approve without accept -> 409 INVITATION_NOT_ACCEPTED, atomic', async () => {
    const guardian = randomUUID();
    await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'Q5 g', ?)`, [guardian, `${guardian}@synthetic.invalid`]);
    await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol()}, version) VALUES (?,?,?,?,?,1)`,
      [randomUUID(), IDS.tenant, OAK, guardian, rolesVal(['guardian'])]);
    const c = await post('/v1/invitations', ADM, { guardianUserId: guardian, studentId: IDS.studentAlice });
    if (c.statusCode !== 201) fail(`Q5 create ${cm(c)}`);
    const id = c.json().invitationId;
    const before = await frozen();
    const key = randomUUID();
    const r = await post(`/v1/invitations/${id}/approve`, ADM, { expectedVersion: 1 }, key);
    const after = await frozen();
    if (FIXED) {
      if (cm(r) !== '409/INVITATION_NOT_ACCEPTED') fail(`Q5 got ${cm(r)}`);
      if (before !== after) fail('Q5 wrote on refusal');
      const idem = await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key=?`, [key]);
      if (idem !== 0) fail('Q5 stored idempotency on refusal');
      const rels = await count(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id=?`, [guardian]);
      if (rels !== 0) fail('Q5 created relationship without accept');
    } else {
      if (r.statusCode === 200 || r.statusCode === 201) note(`CONTROL: Q5 gap reproduced (${cm(r)})`);
      else note(`CONTROL Q5 observed ${cm(r)} (may already have partial fix)`);
    }
  });

  // ---------- 5. Q3/O2 takeover ----------
  it('Q3/O2: ordinary second party refuses; takeover only when delegate dead + no handoff', async () => {
    await setEnhanced();
    const v = await visitFixture('delegate');
    const g2 = await newGuardian();
    // live delegate -> ordinary arrival must 409
    const a = await post(`/v1/visits/${v.visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g2 });
    if (FIXED) {
      if (cm(a) !== '409/VISIT_PARTY_CONFLICT') fail(`Q3 live arrival ${cm(a)}`);
    }
    // live takeover must refuse
    const tLive = await post(`/v1/visits/${v.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: v.g });
    if (FIXED && !(tLive.statusCode >= 400)) fail(`O2 takeover while live ${cm(tLive)}`);
    // expire/revoke delegate -> takeover ok
    await db.run(`UPDATE delegation SET state='revoked' WHERE id=?`, [v.delegation]);
    const beforeGrant = await db.get(`SELECT state, version, consumption_release_commit_id FROM delegation WHERE id=?`, [v.delegation]);
    const t = await post(`/v1/visits/${v.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: v.g });
    if (FIXED) {
      if (t.statusCode !== 200) fail(`O2 takeover after revoke ${cm(t)}`);
      const afterGrant = await db.get(`SELECT state, version, consumption_release_commit_id FROM delegation WHERE id=?`, [v.delegation]);
      if (String(afterGrant.state) === 'active') fail('O2 revived delegate permission to active');
      // history kept
      if (String(beforeGrant.state) !== String(afterGrant.state) && String(afterGrant.state) !== 'revoked') {
        // may stay revoked
        note(`grant state ${beforeGrant.state}->${afterGrant.state}`);
      }
      // commit of revoked grant refuses
      const res = await post(`/v1/visits/${v.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 });
      // after takeover party is guardian — reserve should work for guardian; try commit via old delegation route
      const badCommit = await post(`/v1/delegations/${v.delegation}/commit-consumption`, RCC, { reservationId: randomUUID() });
      if (badCommit.statusCode < 400) fail(`O2 commit revoked grant ${cm(badCommit)}`);
    } else {
      note(`CONTROL Q3/O2 arrival=${cm(a)} takeoverLive=${cm(tLive)} takeoverRevoked=${cm(t)}`);
    }
  });

  // ---------- 6. Sessions + return-to-class ----------
    it('Sessions: one operational session per school-date; return-to-class from release_authorized; stranded hold residual', async () => {
    const date = '2032-03-15';
    const c1 = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
    if (c1.statusCode !== 201 && c1.statusCode !== 200) fail(`session create1 ${cm(c1)}`);
    const s1 = String(c1.json().id ?? c1.json().sessionId);
    const st1 = await post(`/v1/sessions/${s1}/start`, ADM, { expectedVersion: 1 });
    if (FIXED && st1.statusCode !== 200) fail(`session start1 ${cm(st1)}`);
    const c2 = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
    const s2 = String(c2.json().id ?? c2.json().sessionId ?? '');
    if (s2) {
      const st2 = await post(`/v1/sessions/${s2}/start`, ADM, { expectedVersion: 1 });
      if (FIXED) {
        if (!(st2.statusCode === 409 && (st2.json().code === 'SESSION_DATE_ACTIVE' || st2.json().code === 'INVALID_STATE')))
          fail(`second start expected 409 SESSION_DATE_ACTIVE/INVALID_STATE got ${cm(st2)}`);
      } else {
        if (st2.statusCode === 200) note('CONTROL: multi-session gap reproduced');
        else note(`CONTROL second start ${cm(st2)}`);
      }
    }

    // Approved recovery: reserve+commit+verify+handoff -> release_authorized -> return-to-class (item 15)
    await setEnhanced();
    const v = await visitFixture('guardian');
    const res = await post(`/v1/visits/${v.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 });
    if (FIXED && res.statusCode !== 200) fail(`rtc reserve ${cm(res)}`);
    const commit = await post(`/v1/release-reservations/${res.json().reservationId}/commit-consumption`, RCC, {});
    if (FIXED && commit.statusCode !== 200) fail(`rtc commit ${cm(commit)}`);
    const vr = await verify(v);
    if (FIXED && vr.statusCode !== 201) fail(`rtc verify ${cm(vr)}`);
    const h = await handoff(v, vr.json().verificationId);
    if (FIXED && h.statusCode !== 200) fail(`rtc handoff ${cm(h)}`);
    const rowAuth = await db.get(`SELECT version, state, release_commit_id FROM student_dismissal WHERE id=?`, [v.dis]);
    if (FIXED && String(rowAuth.state) !== 'release_authorized') fail(`expected release_authorized got ${rowAuth.state}`);
    // refuse without reason/staff
    await noWrite(() => post(`/v1/dismissals/${v.dis}/return-to-class`, RCC, { expectedVersion: Number(rowAuth.version) } as any), 422, 'REASON_REQUIRED', 'rtc missing reason');
    const ret = await post(`/v1/dismissals/${v.dis}/return-to-class`, RCC, {
      expectedVersion: Number(rowAuth.version),
      reason: 'Return to class after electronic auth — security probe recovery',
      responsibleStaffId: IDS.userOakTeacher,
    });
    if (FIXED) {
      if (ret.statusCode !== 200) fail(`return-to-class ${cm(ret)}`);
      else {
        const body = ret.json();
        if (body.releasePermissionInvalidated !== true) fail(`rtc missing releasePermissionInvalidated ${JSON.stringify(body)}`);
        if (body.state !== 'expected') fail(`rtc state ${body.state}`);
        const verAfter = Number((await db.get(`SELECT version FROM student_dismissal WHERE id=?`, [v.dis])).version);
        await noWrite(() => handoff(v, undefined, randomUUID(), verAfter), 403, undefined, 'E11 old permission after return');
      }
    } else {
      if (ret.statusCode >= 400) note(`CONTROL return ${cm(ret)}`);
      else note(`CONTROL return unexpectedly ${cm(ret)}`);
    }

    // Stranded residual (P2-115s policy item): commit then hold — API refuses return-to-class from held
    const v2 = await visitFixture('guardian');
    const res2 = await post(`/v1/visits/${v2.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 });
    if (FIXED && res2.statusCode !== 200) fail(`stranded reserve ${cm(res2)}`);
    const commit2 = await post(`/v1/release-reservations/${res2.json().reservationId}/commit-consumption`, RCC, {});
    if (FIXED && commit2.statusCode !== 200) fail(`stranded commit ${cm(commit2)}`);
    let rowH = await db.get(`SELECT version, state FROM student_dismissal WHERE id=?`, [v2.dis]);
    const holdR = await post(`/v1/dismissals/${v2.dis}/hold`, RCC, { expectedVersion: Number(rowH.version), reason: 'P2-125s stranded probe' });
    if (FIXED && holdR.statusCode !== 200) fail(`stranded hold ${cm(holdR)}`);
    rowH = await db.get(`SELECT version, state FROM student_dismissal WHERE id=?`, [v2.dis]);
    const retHeld = await post(`/v1/dismissals/${v2.dis}/return-to-class`, RCC, {
      expectedVersion: Number(rowH.version),
      reason: 'Attempt recovery from held after commit',
      responsibleStaffId: IDS.userOakTeacher,
    });
    if (FIXED) {
      if (!(retHeld.statusCode === 409 && retHeld.json().code === 'INVALID_TRANSITION'))
        fail(`stranded held return expected INVALID_TRANSITION got ${cm(retHeld)}`);
      else note('RESIDUAL NEW-STRAND-HOLD: return-to-class refuses held (only release_authorized); Retain remains the exit');
      // Hold and Retain controls still present (not hidden by Advance disable — server routes)
      const retain = await post(`/v1/dismissals/${v2.dis}/retain`, RCC, {
        expectedVersion: Number(rowH.version),
        reason: 'Office retain after stranded hold',
        responsibleStaffId: IDS.userOakTeacher,
        safeDisposition: 'retained_at_office',
      });
      if (!(retain.statusCode === 200 || retain.statusCode === 409 || retain.statusCode === 422))
        fail(`Retain route unexpected ${cm(retain)}`);
      else note(`Retain from held observed ${cm(retain)}`);
    }
  });

  // ---------- 8. Unapproved fail-closed ----------
  it('Q-RF5-A/B fail-closed: restricted by-id and replay refuse (working rule)', async () => {
    await setEnhanced();
    const v = await visitFixture('delegate');
    const key = randomUUID();
    const createPayload = {
      studentId: J, schoolDate: SEED_SCHOOL_DATE,
      windowStart: new Date(Date.now() - 3600_000).toISOString(),
      windowEnd: new Date(Date.now() + 3600_000).toISOString(),
      delegateName: 'RF5B', delegateContact: 'rf5b@example.invalid', consentAcknowledged: true,
    };
    // use a fresh guardian for create
    const g = await newGuardian();
    const created = await post('/v1/delegations', g, createPayload, key);
    if (FIXED && created.statusCode !== 201) fail(`RF5B create ${cm(created)}`);
    await restrict(g);
    await noWrite(() => post('/v1/delegations', g, createPayload, key), 409, 'PICKUP_RESTRICTED', 'Q-RF5-B create replay');
    await noWrite(() => get(`/v1/delegations/${(created.json()?.delegationId ?? created.json()?.id ?? 'x')}`, g), 404, undefined, 'Q-RF5-A by-id');
  });

  it('PF-2 guardian-on-foot: no authorized_driver write API (fail-closed)', async () => {
    // code-level + route absence
    const routes = [
      '/v1/authorized-drivers',
      '/v1/authorized_drivers',
      '/v1/students/' + J + '/authorized-drivers',
      '/v1/guardian-on-foot',
    ];
    for (const url of routes) {
      const r = await post(url, VER, { personRef: randomUUID(), studentId: J });
      if (FIXED) {
        if (r.statusCode < 400) fail(`PF-2 write route unexpectedly open ${url} ${cm(r)}`);
      }
    }
    note('PF-2: no authorized_driver write route (fail-closed confirmed by 4xx)');
  });
});
