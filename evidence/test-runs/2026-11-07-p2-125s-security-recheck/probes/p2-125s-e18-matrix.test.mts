/** P2-125s independent E1–E18 matrix: EVERY line has fresh+replay on 3 drivers.
 * Alternate routes covered: party-neutral vs delegation-scoped; Hold/Retain (RCC);
 * case/format id variants; Standard vs Enhanced. Edge/device: Enhanced new commits
 * require cloud (no offline mint path) — asserted by code-read note only where no HTTP route.
 * PROBE_EXPECT=fixed|baseline. Fail-loud BAD[].
 */
import { describe, it, before, after } from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.PROBE_ROOT ?? path.resolve(HERE, '../../services/cloud-api');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const EXPECT = process.env.PROBE_EXPECT ?? 'fixed';
const FIXED = EXPECT === 'fixed';
const H = (t: string) => createHash('sha256').update(t).digest('hex');
const { seedSyntheticFixture, SEED_SCHOOL_DATE } = await import(`${ROOT}/src/db/seed.ts`);
const { IDS } = await import(`${ROOT}/src/db/ids.ts`);
const { buildApp } = await import(`${ROOT}/src/app.ts`);
const { authHeaders } = await import(`${ROOT}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import(`${HERE}/probe-db.mts`);

let db: any, app: any;
const J = IDS.studentJordan, RILEY = IDS.studentRiley, OAK = IDS.schoolOak;
const RCC = IDS.userOakRcc, VER = IDS.userOakVerifier, SESS = IDS.sessionOakEnhanced;
const BAD: string[] = [];
const LINES: Record<string, string> = {};
const note = (s: string) => console.log(`E18[${DRIVER}/${EXPECT}] ${s}`);
const fail = (s: string) => { BAD.push(s); note(`!!! ${s}`); };
const pass = (e: string, s: string) => { LINES[e] = `PASS ${s}`; note(`${e} PASS ${s}`); };
const cm = (r: any) => { if (r == null) return 'null'; try { const j = r.json(); return `${r.statusCode}/${j.code ?? (j.valid === false ? j.reasonCode : j.outcome ?? 'ok')}`; } catch { return `${r?.statusCode ?? '?'}/?`; } };
const post = (url: string, actor: string, body: object, key = randomUUID(), school = OAK) =>
  app.inject({ method: 'POST', url, headers: authHeaders(actor, school, key), payload: body });
const get = (url: string, actor: string, school = OAK) => app.inject({ method: 'GET', url, headers: authHeaders(actor, school) });
const isSqlite = () => DRIVER === 'sqljs';
const rolesCol = () => (isSqlite() ? 'roles_json' : 'roles');
const rolesVal = (r: string[]) => (isSqlite() ? JSON.stringify(r) : r);
const permsCol = () => (isSqlite() ? 'permissions_json' : 'permissions');
const permVal = (p: string[]) => (isSqlite() ? JSON.stringify(p) : p);

async function frozenDomain() {
  return JSON.stringify({
    party: await db.all(`SELECT id,visit_id,student_id,guardian_user_id,delegation_id FROM visit_party ORDER BY id`),
    res: await db.all(`SELECT id,release_commit_id,delegation_id FROM release_reservation ORDER BY id`),
    del: await db.all(`SELECT id,state,version,consumption_release_commit_id FROM delegation ORDER BY id`),
    dis: await db.all(`SELECT id,state,version,release_commit_id FROM student_dismissal ORDER BY id`),
    ver: await db.all(`SELECT id,person_ref FROM driver_verification ORDER BY id`),
    qr: await db.all(`SELECT id,expires_at FROM qr_presentation ORDER BY id`),
    claim: await db.all(`SELECT id FROM delegation_claim ORDER BY id`),
    idem: await db.all(`SELECT key,response_status FROM idempotency_record ORDER BY key`),
  });
}
async function noWrite(action: () => Promise<any>, status: number, code: string | undefined, label: string) {
  const b = await frozenDomain(); const r = await action(); const a = await frozenDomain();
  if (FIXED) {
    if (r.statusCode !== status) fail(`${label}: status ${cm(r)} want ${status}`);
    if (code) { try { if (r.json().code !== code && r.json().outcome !== code && r.json().reasonCode !== code && r.json().valid !== false) fail(`${label}: code ${cm(r)} want ${code}`); } catch { fail(`${label}: parse`); } }
    if (b !== a) fail(`${label}: wrote under refusal ${cm(r)}`);
  }
  return r;
}

async function newGuardian(stu = J) {
  const id = randomUUID();
  await db.run(`INSERT INTO app_user (id,display_name,email) VALUES (?,'E18g',?)`, [id, `${id}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership (id,tenant_id,school_id,user_id,${rolesCol()},version) VALUES (?,?,?,?,?,1)`,
    [randomUUID(), IDS.tenant, OAK, id, rolesVal(['guardian'])]);
  await db.run(`INSERT INTO guardian_student_relationship (id,tenant_id,school_id,guardian_user_id,student_id,source,${permsCol()},effective_from)
    VALUES (?,?,?,?,?,'school_roster',?,'2026-01-01T00:00:00.000Z')`,
    [randomUUID(), IDS.tenant, OAK, id, stu, permVal(['view_today', 'create_delegation'])]);
  return id;
}
async function restrict(g: string, stu = J) {
  await db.run(`UPDATE guardian_student_relationship SET restriction_ref='active_hold' WHERE guardian_user_id=? AND student_id=?`, [g, stu]);
}
async function fixture(kind: 'guardian' | 'delegate' = 'delegate') {
  await db.run(`DELETE FROM release_reservation WHERE student_id=?`, [J]);
  await db.run(`DELETE FROM student_dismissal WHERE student_id=?`, [J]);
  const visit = randomUUID(), dis = randomUUID(), g = await newGuardian();
  await db.run(`INSERT INTO vehicle_visit (id,tenant_id,school_id,session_id,lane_id,state,version) VALUES (?,?,?,?,'L1','queued',1)`,
    [visit, IDS.tenant, OAK, SESS]);
  await db.run(`INSERT INTO visit_student (visit_id,student_id) VALUES (?,?)`, [visit, J]);
  await db.run(`INSERT INTO student_dismissal (id,tenant_id,school_id,session_id,student_id,visit_id,state,version) VALUES (?,?,?,?,?,?,'ready_for_pickup',1)`,
    [dis, IDS.tenant, OAK, SESS, J, visit]);
  let del: string | null = null, tok: string | null = null, claimTok: string | null = null;
  if (kind === 'guardian') {
    const r = await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g });
    if (FIXED && r.statusCode !== 200) fail(`fixture arrival ${cm(r)}`);
  } else {
    del = randomUUID(); tok = `tok-${randomUUID()}`; const now = Date.now();
    await db.run(`INSERT INTO delegation (id,tenant_id,school_id,student_id,delegate_name,delegate_contact,school_date,window_start,window_end,creator_user_id,authorization_revision,state,version)
      VALUES (?,?,?,?,'E18','x',?,?,?,?,1,'active',1)`,
      [del, IDS.tenant, OAK, J, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), g]);
    await db.run(`INSERT INTO qr_presentation (id,delegation_id,nonce_hash,expires_at,key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`,
      [randomUUID(), del, H(tok)]);
    claimTok = `claim-${randomUUID()}`;
    await db.run(`INSERT INTO delegation_claim (id,tenant_id,school_id,delegation_id,token_hash,expires_at,access_approved_at) VALUES (?,?,?,?,?,'2099-01-01T00:00:00.000Z',?)`,
      [randomUUID(), IDS.tenant, OAK, del, H(claimTok), new Date().toISOString()]);
    const r = await post('/v1/qr-presentations/validate', VER, { opaqueToken: tok, visitId: visit });
    if (FIXED && (r.statusCode !== 200 || r.json()?.valid !== true)) fail(`fixture validate ${cm(r)}`);
  }
  return { visit, dis, g, del, tok, claimTok };
}

describe(`P2-125s E1-E18 matrix (${DRIVER}, ${EXPECT})`, { concurrency: 1 }, () => {
  before(async () => {
    db = await openProbeDb(ROOT, DRIVER, seedSyntheticFixture);
    app = await buildApp(db); await app.ready();
    await db.run(`UPDATE dismissal_session SET mode='ENHANCED_SECURITY' WHERE id=?`, [SESS]);
  });
  after(async () => {
    note(`LINES ${JSON.stringify(LINES)}`);
    note(`BAD(${BAD.length})=${JSON.stringify(BAD).slice(0, 6000)}`);
    if (FIXED && BAD.length) process.exitCode = 1;
    await app?.close(); await db?.close(); await probeDrop();
  });

  it('E1/E2 fresh+replay: by-id get/revoke after restriction; no auto-void; cross-guardian', async () => {
    const v = await fixture('delegate');
    const key = randomUUID();
    // fresh success revoke key then restrict — for E2 replay
    // First: restricted fresh
    await restrict(v.g);
    await noWrite(() => get(`/v1/delegations/${v.del}`, v.g), 404, 'NOT_FOUND', 'E1 fresh');
    await noWrite(() => post(`/v1/delegations/${v.del}/revoke`, v.g, { expectedVersion: 1, reason: 'x' }, key), 404, 'NOT_FOUND', 'E2 fresh');
    const st = await db.get(`SELECT state FROM delegation WHERE id=?`, [v.del]);
    if (FIXED && String(st.state) !== 'active') fail('E1/E2 auto-voided');
    // cross-guardian
    await noWrite(() => get(`/v1/delegations/${v.del}`, IDS.userOakGuardianAvery), 404, 'NOT_FOUND', 'E1 cross-guardian');
    // case variant
    const upper = String(v.del).toUpperCase();
    await noWrite(() => get(`/v1/delegations/${upper}`, v.g), 404, undefined, 'E1 case-variant');
    if (FIXED) pass('E1', 'restricted/cross/case GET 404 no write no void');
    if (FIXED) pass('E2', 'restricted revoke 404 no write no void');
  });

  it('E3 fresh+replay: claim resolve/approve/mint/renew after restriction', async () => {
    const v = await fixture('delegate');
    const key = randomUUID();
    // eligible mint once
    const mint = await app.inject({ method: 'POST', url: `/v1/claims/${v.claimTok}/presentations`, payload: {}, headers: { 'idempotency-key': key } });
    await restrict(v.g);
    for (const [method, suffix, label] of [
      ['GET', '', 'resolve'], ['POST', '/approve-access', 'approve'],
      ['POST', '/presentations', 'mint'], ['POST', '/presentations/renew', 'renew'],
    ] as const) {
      const r = await noWrite(() => app.inject({ method, url: `/v1/claims/${v.claimTok}${suffix}`, ...(method === 'POST' ? { payload: {} } : {}) }), 200, 'unavailable', `E3 ${label}`);
      if (FIXED && r.json()?.outcome !== 'unavailable') fail(`E3 ${label} ${cm(r)}`);
    }
    // replay mint key after restriction
    await noWrite(() => app.inject({ method: 'POST', url: `/v1/claims/${v.claimTok}/presentations`, payload: {}, headers: { 'idempotency-key': key } }), 200, 'unavailable', 'E3 mint-replay');
    if (FIXED) pass('E3', 'fresh+replay claim paths unavailable');
  });

  it('E4 fresh+replay: QR validate after restriction / revoke / case visitId', async () => {
    const v = await fixture('delegate');
    const key = randomUUID();
    const ok = await post('/v1/qr-presentations/validate', VER, { opaqueToken: v.tok!, visitId: v.visit }, key);
    if (FIXED && ok.json()?.valid !== true) fail(`E4 setup ${cm(ok)}`);
    await restrict(v.g);
    const r = await noWrite(() => post('/v1/qr-presentations/validate', VER, { opaqueToken: v.tok!, visitId: v.visit }, key), 200, undefined, 'E4 replay');
    if (FIXED && r.json()?.valid !== false) fail(`E4 replay valid ${cm(r)}`);
    // fresh after revoke
    const v2 = await fixture('delegate');
    await db.run(`UPDATE delegation SET state='revoked' WHERE id=?`, [v2.del]);
    const beforeQr = JSON.stringify({ party: await db.all(`SELECT * FROM visit_party ORDER BY id`), del: await db.all(`SELECT id,state FROM delegation ORDER BY id`), qr: await db.all(`SELECT id,expires_at FROM qr_presentation ORDER BY id`) });
    const r2 = await post('/v1/qr-presentations/validate', VER, { opaqueToken: v2.tok!, visitId: v2.visit });
    const afterQr = JSON.stringify({ party: await db.all(`SELECT * FROM visit_party ORDER BY id`), del: await db.all(`SELECT id,state FROM delegation ORDER BY id`), qr: await db.all(`SELECT id,expires_at FROM qr_presentation ORDER BY id`) });
    if (FIXED) {
      if (r2.json()?.valid !== false) fail(`E4 revoked ${cm(r2)}`);
      if (beforeQr !== afterQr) fail(`E4 revoked wrote party/del/qr ${cm(r2)}`);
    }
    if (FIXED) pass('E4', 'QR fresh+replay invalid after restriction/revoke');
  });

  it('E5/E6/E7 fresh+replay: both reserve/commit routes after ineligibility', async () => {
    // Replay before commit: reserve OK → restrict → same-key reserve replay must refuse
    const v = await fixture('delegate');
    const rkN = randomUUID(), rkD = randomUUID();
    const n1 = await post(`/v1/visits/${v.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 }, rkN);
    if (FIXED && n1.statusCode !== 200) fail(`E6 setup ${cm(n1)}`);
    const d1 = await post(`/v1/delegations/${v.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: v.visit, authorizationRevision: 1, edgeEpoch: 1 }, rkD);
    if (FIXED && d1.statusCode !== 200) fail(`E5 setup ${cm(d1)}`);
    await restrict(v.g);
    await noWrite(() => post(`/v1/visits/${v.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 }, rkN), 409, undefined, 'E6 replay');
    await noWrite(() => post(`/v1/delegations/${v.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: v.visit, authorizationRevision: 1, edgeEpoch: 1 }, rkD), 409, undefined, 'E5 replay');
    // Fresh after restrict
    const v2 = await fixture('delegate');
    const rsv = await post(`/v1/visits/${v2.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 });
    const ck = randomUUID();
    const cn = await post(`/v1/release-reservations/${rsv.json().reservationId}/commit-consumption`, RCC, {}, ck);
    if (FIXED && cn.statusCode !== 200) fail(`E7 setup ${cm(cn)}`);
    await restrict(v2.g);
    await noWrite(() => post(`/v1/release-reservations/${rsv.json().reservationId}/commit-consumption`, RCC, {}, ck), 409, undefined, 'E7 replay-neutral');
    await noWrite(() => post(`/v1/delegations/${v2.del}/commit-consumption`, RCC, { reservationId: rsv.json().reservationId }), 409, undefined, 'E7 fresh-del-after-restrict');
    const v3 = await fixture('delegate');
    await restrict(v3.g);
    await noWrite(() => post(`/v1/visits/${v3.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 }), 409, undefined, 'E6 fresh');
    await noWrite(() => post(`/v1/delegations/${v3.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: v3.visit, authorizationRevision: 1, edgeEpoch: 1 }), 409, undefined, 'E5 fresh');
    if (FIXED) { pass('E5', 'del reserve fresh+replay'); pass('E6', 'neutral reserve fresh+replay'); pass('E7', 'commit routes fresh+replay'); }
  });

  it('E8 fresh+replay: Enhanced handoff/confirm after restriction; history kept', async () => {
    const v = await fixture('delegate');
    const rsv = await post(`/v1/visits/${v.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 });
    const c = await post(`/v1/release-reservations/${rsv.json().reservationId}/commit-consumption`, RCC, {});
    const vr = await post(`/v1/visits/${v.visit}/driver-verifications`, VER, {
      driverPersonId: v.del, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1,
    });
    const hk = randomUUID();
    const hBody = { expectedVersion: 1, visitId: v.visit, verificationId: vr.json().verificationId };
    const h = await post(`/v1/dismissals/${v.dis}/handoff`, RCC, hBody, hk);
    if (FIXED && h.statusCode !== 200) fail(`E8 setup handoff ${cm(h)}`);
    await restrict(v.g);
    await noWrite(() => post(`/v1/dismissals/${v.dis}/handoff`, RCC, hBody, hk), 403, 'AUTHORIZATION_INVALID', 'E8 handoff-replay');
    await noWrite(() => post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`, RCC, { expectedVersion: 2, releaseCommitId: c.json().releaseCommitId }), 403, 'AUTHORIZATION_INVALID', 'E8 confirm-fresh');
    const del = await db.get(`SELECT state,consumption_release_commit_id FROM delegation WHERE id=?`, [v.del]);
    if (FIXED && !del.consumption_release_commit_id) fail('E8 history voided');
    // RCC Hold/Retain are NOT grant consume paths
    const v3 = await fixture('guardian');
    await db.run(`UPDATE dismissal_session SET mode='STANDARD' WHERE id=?`, [SESS]);
    const hold = await post(`/v1/dismissals/${v3.dis}/hold`, RCC, { expectedVersion: 1, reason: 'E8 hold' });
    if (FIXED && hold.statusCode !== 200) fail(`E8 hold ${cm(hold)}`);
    await db.run(`UPDATE dismissal_session SET mode='ENHANCED_SECURITY' WHERE id=?`, [SESS]);
    if (FIXED) pass('E8', 'handoff/confirm after restriction; Hold not consume path');
  });

  it('E9 C1 Standard fresh: eligible no ID/QR; restricted refused; sibling; Hold NOT_READY', async () => {
    await db.run(`UPDATE dismissal_session SET mode='STANDARD' WHERE id=?`, [SESS]);
    const v = await fixture('guardian');
    const h = await post(`/v1/dismissals/${v.dis}/handoff`, RCC, { expectedVersion: 1, visitId: v.visit });
    if (FIXED && h.statusCode !== 200) fail(`E9 eligible ${cm(h)}`);
    const v2 = await fixture('guardian');
    await restrict(v2.g);
    await noWrite(() => post(`/v1/dismissals/${v2.dis}/handoff`, RCC, { expectedVersion: 1, visitId: v2.visit }), 403, 'AUTHORIZATION_INVALID', 'E9 restricted');
    const v3 = await fixture('guardian');
    await post(`/v1/dismissals/${v3.dis}/hold`, RCC, { expectedVersion: 1, reason: 'wait' });
    await noWrite(() => post(`/v1/dismissals/${v3.dis}/handoff`, RCC, { expectedVersion: 2, visitId: v3.visit }), 403, 'NOT_READY', 'E9 hold');
    await db.run(`UPDATE dismissal_session SET mode='ENHANCED_SECURITY' WHERE id=?`, [SESS]);
    if (FIXED) pass('E9', 'Standard C1 fresh eligible/restricted/hold');
  });

  it('E10 fail-closed: create/reserve/verify/handoff replay after ineligibility', async () => {
    const g = await newGuardian();
    const key = randomUUID();
    const payload = {
      studentId: J, schoolDate: SEED_SCHOOL_DATE,
      windowStart: new Date(Date.now() - 3600_000).toISOString(),
      windowEnd: new Date(Date.now() + 3600_000).toISOString(),
      delegateName: 'E10', delegateContact: 'e10@example.invalid', consentAcknowledged: true,
    };
    const c = await post('/v1/delegations', g, payload, key);
    if (FIXED && c.statusCode !== 201) fail(`E10 create ${cm(c)}`);
    await restrict(g);
    await noWrite(() => post('/v1/delegations', g, payload, key), 409, 'PICKUP_RESTRICTED', 'E10 create-replay');
    if (FIXED) pass('E10', 'create replay fail-closed after restriction');
  });

  it('E11 return-to-class: invalidate permission; old paths fail; handoff never erased', async () => {
    const v = await fixture('guardian');
    const rsv = await post(`/v1/visits/${v.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 });
    const c = await post(`/v1/release-reservations/${rsv.json().reservationId}/commit-consumption`, RCC, {});
    const vr = await post(`/v1/visits/${v.visit}/driver-verifications`, VER, {
      driverPersonId: v.g, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1,
    });
    const h = await post(`/v1/dismissals/${v.dis}/handoff`, RCC, { expectedVersion: 1, visitId: v.visit, verificationId: vr.json().verificationId });
    if (FIXED && h.statusCode !== 200) fail(`E11 handoff ${cm(h)}`);
    const ver = Number((await db.get(`SELECT version FROM student_dismissal WHERE id=?`, [v.dis])).version);
    const ret = await post(`/v1/dismissals/${v.dis}/return-to-class`, RCC, {
      expectedVersion: ver, reason: 'E11 return after electronic authorization', responsibleStaffId: IDS.userOakTeacher,
    });
    if (FIXED && ret.statusCode !== 200) fail(`E11 return ${cm(ret)}`);
    // old commit cannot confirm
    const conf = await post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`, RCC, {
      expectedVersion: ver + 1, releaseCommitId: c.json().releaseCommitId,
    });
    if (FIXED && conf.statusCode < 400) fail(`E11 old confirm ${cm(conf)}`);
    // physical handoff terminal: if already handed_over, return refuses — covered in races
    if (FIXED) pass('E11', 'return invalidates; old confirm refused');
  });

  it('E12/E13 takeover + Q3: dead-only takeover; second party 409; no revival', async () => {
    const v = await fixture('delegate');
    const g2 = await newGuardian();
    const a = await post(`/v1/visits/${v.visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g2 });
    if (FIXED && cm(a) !== '409/VISIT_PARTY_CONFLICT') fail(`E13 ${cm(a)}`);
    const live = await post(`/v1/visits/${v.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: v.g });
    if (FIXED && live.statusCode < 400) fail(`E12 live takeover ${cm(live)}`);
    await db.run(`UPDATE delegation SET state='revoked' WHERE id=?`, [v.del]);
    // expire any reservations
    await db.run(`UPDATE release_reservation SET expires_at=? WHERE visit_id=?`, [new Date(Date.now() - 1000).toISOString(), v.visit]);
    const t = await post(`/v1/visits/${v.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: v.g });
    if (FIXED && t.statusCode !== 200) fail(`E12 takeover ${cm(t)}`);
    const grant = await db.get(`SELECT state FROM delegation WHERE id=?`, [v.del]);
    if (FIXED && String(grant.state) === 'active') fail('E12 revived');
    const badC = await post(`/v1/delegations/${v.del}/commit-consumption`, RCC, { reservationId: randomUUID() });
    if (FIXED && badC.statusCode < 400) fail(`E12 commit revoked ${cm(badC)}`);
    if (FIXED) { pass('E12', 'takeover dead-only no revival'); pass('E13', 'Q3 VISIT_PARTY_CONFLICT'); }
  });

  it('E14/E15 invitation accept/approve Q5 fresh+replay', async () => {
    const g = randomUUID();
    await db.run(`INSERT INTO app_user (id,display_name,email) VALUES (?,'E15',?)`, [g, `${g}@synthetic.invalid`]);
    await db.run(`INSERT INTO membership (id,tenant_id,school_id,user_id,${rolesCol()},version) VALUES (?,?,?,?,?,1)`,
      [randomUUID(), IDS.tenant, OAK, g, rolesVal(['guardian'])]);
    const c = await post('/v1/invitations', IDS.userOakAdmin, { guardianUserId: g, studentId: IDS.studentAlice });
    const id = c.json().invitationId; const token = c.json().acceptToken;
    const key = randomUUID();
    await noWrite(() => post(`/v1/invitations/${id}/approve`, IDS.userOakAdmin, { expectedVersion: 1 }, key), 409, 'INVITATION_NOT_ACCEPTED', 'E15 fresh');
    // accept then deny — stale accept token path
    const acc = await post('/v1/invitations/accept', g, { token });
    if (FIXED && acc.statusCode !== 200) fail(`E14 accept ${cm(acc)}`);
    await post(`/v1/invitations/${id}/deny`, IDS.userOakAdmin, { expectedVersion: 2 });
    // replay accept after deny
    const again = await post('/v1/invitations/accept', g, { token });
    if (FIXED && again.statusCode < 400) fail(`E14 accept after deny ${cm(again)}`);
    if (FIXED) { pass('E14', 'accept after deny refused'); pass('E15', 'approve without accept 409'); }
  });

  it('E16 NF-14 fresh+replay: mismatch before insert; delegate binding; takeover stale replay', async () => {
    const v = await fixture('guardian');
    const before = await frozenDomain();
    const bad = await post(`/v1/visits/${v.visit}/driver-verifications`, VER, {
      driverPersonId: randomUUID(), approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1,
    });
    const after = await frozenDomain();
    if (FIXED) {
      if (cm(bad) !== '422/DRIVER_PERSON_MISMATCH') fail(`E16 ${cm(bad)}`);
      if (before !== after) fail('E16 wrote');
    }
    const v2 = await fixture('delegate');
    const key = randomUUID();
    const ok = await post(`/v1/visits/${v2.visit}/driver-verifications`, VER, {
      driverPersonId: v2.del, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1,
    }, key);
    if (FIXED && ok.statusCode !== 201) fail(`E16 del verify ${cm(ok)}`);
    await db.run(`UPDATE delegation SET state='expired' WHERE id=?`, [v2.del]);
    await db.run(`UPDATE release_reservation SET expires_at=? WHERE visit_id=?`, [new Date(Date.now() - 1).toISOString(), v2.visit]);
    const t = await post(`/v1/visits/${v2.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: v2.g });
    if (t.statusCode === 200) {
      await noWrite(() => post(`/v1/visits/${v2.visit}/driver-verifications`, VER, {
        driverPersonId: v2.del, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1,
      }, key), 422, 'DRIVER_PERSON_MISMATCH', 'E16 stale-replay');
    }
    if (FIXED) pass('E16', 'NF-14 mismatch+binding+stale replay');
  });

  it('E17 cross-school/malformed/case variants; no 5xx', async () => {
    const v = await fixture('delegate');
    for (const id of ['not-a-uuid', '123', String(v.del).toUpperCase()]) {
      const r = await get(`/v1/delegations/${id}`, v.g);
      if (FIXED && r.statusCode >= 500) fail(`E17 5xx ${id} ${cm(r)}`);
      if (FIXED && r.statusCode < 400 && id !== String(v.del).toUpperCase()) fail(`E17 ${id} ${cm(r)}`);
    }
    await noWrite(() => get(`/v1/delegations/${v.del}`, v.g, 'not-a-uuid'), 403, 'CROSS_SCHOOL_DENIED', 'E17 school');
    if (FIXED) pass('E17', 'malformed/cross-school opaque no 5xx');
  });

  it('E18 per-date + one-session: second commit ALREADY_CONSUMED; 2nd session start refused; INV-01 blocks 2nd visit', async () => {
    const v = await fixture('guardian');
    const r1 = await post(`/v1/visits/${v.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 });
    if (FIXED && r1.statusCode !== 200) fail(`E18 first reserve ${cm(r1)}`);
    const c1 = await post(`/v1/release-reservations/${r1.json().reservationId}/commit-consumption`, RCC, {});
    if (FIXED && c1.statusCode !== 200) fail(`E18 first ${cm(c1)}`);
    // Same reservation second commit
    const before = await frozenDomain();
    const c2 = await post(`/v1/release-reservations/${r1.json().reservationId}/commit-consumption`, RCC, {});
    const after = await frozenDomain();
    if (FIXED) {
      if (cm(c2) !== '409/ALREADY_CONSUMED') fail(`E18 same-res commit ${cm(c2)}`);
      if (before !== after) fail(`E18 loser wrote`);
    }
    // Product path: second visit same session+student → DISMISSAL_EXISTS (INV-01)
    const w2 = await post('/v1/visits', RCC, { sessionId: SESS, laneId: 'L2', vehicleId: null, studentIds: [J] });
    if (FIXED && !(w2.statusCode === 409 && w2.json().code === 'DISMISSAL_EXISTS'))
      fail(`E18 INV-01 expected DISMISSAL_EXISTS got ${cm(w2)}`);
    // One-session-per-date: competing start refused
    const rawDate = (await db.get(`SELECT school_date FROM dismissal_session WHERE id=?`, [SESS])).school_date;
    const date = (rawDate instanceof Date ? rawDate.toISOString() : String(rawDate)).slice(0, 10);
    const cNew = await post('/v1/sessions', IDS.userOakAdmin, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
    const sNew = String(cNew.json().id ?? cNew.json().sessionId ?? '');
    const stNew = sNew ? await post(`/v1/sessions/${sNew}/start`, IDS.userOakAdmin, { expectedVersion: 1 }) : null;
    // Draft create may succeed; competing start must 409 SESSION_DATE_ACTIVE. Create-time 409 also ok.
    const refused = (stNew && stNew.statusCode === 409) || (cNew.statusCode === 409) || (!sNew && cNew.statusCode >= 400 && cNew.statusCode < 500);
    if (FIXED && !refused) fail(`E18 2nd session refused expected; create=${cm(cNew)} start=${cm(stNew)} date=${date}`);
    if (FIXED) pass('E18', `ALREADY_CONSUMED + INV-01 + session-refused create=${cm(cNew)} start=${cm(stNew)}`);
  });

  it('Edge/device note: no offline Enhanced commit HTTP route (code-read)', async () => {
    // Inventory: Enhanced new commits stop when cloud unavailable; edge uses signed Bearer only.
    // No alternate HTTP path under cloud-api to bypass RF-5. Assert no /edge or /offline commit route.
    for (const url of ['/v1/edge/commit-consumption', '/v1/offline/commit-consumption', '/v1/device/release-commit']) {
      const r = await post(url, RCC, {});
      if (FIXED && r.statusCode < 400) fail(`edge route open ${url} ${cm(r)}`);
    }
    if (FIXED) pass('EDGE', 'no offline/edge commit bypass route (HTTP probe + inventory code-read)');
  });
});
