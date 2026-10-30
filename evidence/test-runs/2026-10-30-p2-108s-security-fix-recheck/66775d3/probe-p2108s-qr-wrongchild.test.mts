/** P2-108s (C), 66775d3: does QR validate bind the pass's student to the target visit, and can a pass for student A
 * lead to release of student B (wrong child)? Follows validate -> reserve -> commit -> verify -> handoff -> confirm.
 * Helpers ported from probe-p2101s-nf10 (P2-091s lineage). Synthetic/local only, no product code.
 * PROBE_DRIVER=sqljs|pglite|pg (pg = throwaway TCP 127.0.0.1:55883 via ../probe-db.mts; refuses 5432/rideguard_cloud). */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2108s-66775d3/services/cloud-api';
const { seedSyntheticFixture, SEED_SCHOOL_DATE } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('../probe-db.mts');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const H = (t: string) => createHash('sha256').update(t).digest('hex');
let db: any, app: any;
const ENH = () => IDS.sessionOakEnhanced;
const A = IDS.studentJordan; const B = IDS.studentBob; const C = IDS.studentCarol; // A,B Oak; C Pine
const RCC = IDS.userOakRcc; const VER = IDS.userOakVerifier;
const note = (s: string) => console.log(`PROBE[${DRIVER}] ${s}`);
const code = (r: any) => { try { return `${r.statusCode}/${r.json()?.code ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; } };
const ok = (r: any) => r.statusCode === 200;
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
async function session(school = IDS.schoolOak, date = SEED_SCHOOL_DATE) {
  const id = randomUUID(); const lane = `LQ8${lanes++}`;
  await db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, 'ENHANCED_SECURITY', 1, 'active', 1)`, [id, IDS.tenant, school, date]);
  await db.run(`INSERT INTO lane (id, school_id, session_id, capacity) VALUES (?, ?, ?, 6)`, [lane, school, id]);
  return id;
}
async function visit(students: string[], sessionId = ENH(), school = IDS.schoolOak) {
  const id = randomUUID();
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [id, IDS.tenant, school, sessionId]);
  for (const s of students) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, s]);
  return id;
}
/** Fresh unreleased dismissal for (session, student) bound to visitId (parks released rows, deletes other unreleased rows). */
async function dismissal(student: string, visitId: string | null, sessionId = ENH(), school = IDS.schoolOak) {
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
    VALUES (?, ?, ?, ?, 'P2108s Delegate', '+15555550877', ?, ?, ?, ?, 1, 'active', 1)`, [id, IDS.tenant, school, student, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator]);
  return id;
}
/** A valid delegate QR pass (presentation row keyed by sha256 of the opaque token, as the product mints it). */
async function pass(del: string) { const t = `tok-${randomUUID()}`; await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, H(t)]); return t; }
const validate = (token: string, v: string, actor = VER, school = IDS.schoolOak) => post('/v1/qr-presentations/validate', actor, { opaqueToken: token, visitId: v }, school);
const reserve = (del: string, student: string, v: string, sessionId = ENH(), actor = RCC, school = IDS.schoolOak) => post(`/v1/delegations/${del}/reserve-release`, actor, { studentId: student, sessionId, visitId: v, authorizationRevision: 1, edgeEpoch: 1 }, school);
const commit = (del: string, rid: string, actor = RCC, school = IDS.schoolOak) => post(`/v1/delegations/${del}/commit-consumption`, actor, { reservationId: rid }, school);
const gReserve = (v: string, s: string) => post(`/v1/visits/${v}/students/${s}/reserve-release`, RCC, { sessionId: ENH(), authorizationRevision: 1, edgeEpoch: 1 });
const verify = (v: string, person: string) => post(`/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: person, approvedMethod: 'visual_id', authorizationRevision: 1 });
const vid = (r: any) => { try { const j = r.json(); return String(j.id ?? j.verificationId ?? j.verification?.id ?? ''); } catch { return ''; } };
const dRow = async (d: string) => db.get(`SELECT state, version, visit_id, release_commit_id FROM student_dismissal WHERE id = ?`, [d]);
const handoff = async (d: string, v: string, extra: object = {}) => post(`/v1/dismissals/${d}/handoff`, RCC, { expectedVersion: Number((await dRow(d)).version), visitId: v, ...extra });
const confirm = async (d: string, commitId: string) => post(`/v1/dismissals/${d}/confirm-physical-handoff`, RCC, { expectedVersion: Number((await dRow(d)).version), releaseCommitId: commitId });
const partyRows = (v: string) => db.all(`SELECT student_id, delegation_id, source FROM visit_party WHERE visit_id = ?`, [v]);
const commitsForStudent = async (s: string) => Number((await db.get(`SELECT COUNT(*) AS n FROM release_reservation WHERE student_id = ? AND release_commit_id IS NOT NULL`, [s])).n);
const releasedB = async (dB: string) => { const r = await dRow(dB); return { state: String(r.state), ver: Number(r.version), commit: r.release_commit_id ?? null }; };
const short = (x: any) => JSON.stringify(x).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (u) => (u === A ? 'A' : u === B ? 'B' : u === C ? 'C' : u.slice(0, 8)));
const vj = (r: any) => { try { const j = r.json(); return `${code(r)} valid=${j.valid} reason=${j.reasonCode} studentId=${j.studentId === A ? 'A' : j.studentId === B ? 'B' : j.studentId === C ? 'C' : j.studentId} visitEcho=${j.visitId ? 'yes' : 'no'}`; } catch { return code(r); } };
const VALIDATE_GAP: string[] = [];

describe(`P2-108s (C) QR validate student<->visit binding (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready();
    // Harness: give B (Oak) and C (Pine) an active authorized_driver like seeded Jordan, so the ONLY remaining
    // Enhanced handoff gate for them is the committed consumption (R-1). Otherwise a B refusal could be an artefact.
    await db.run(`INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status) VALUES (?, ?, ?, 'p2108s-driver-b', ?, 'active')`, [randomUUID(), IDS.tenant, IDS.schoolOak, B]);
    await db.run(`INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status) VALUES (?, ?, ?, 'p2108s-driver-c', ?, 'active')`, [randomUUID(), IDS.tenant, IDS.schoolPine, C]);
  });
  after(async () => { note(`SUMMARY validate-accepts-unlinked-visit=[${VALIDATE_GAP.join(',')}]`); await app?.close(); await db?.close(); await probeDrop(); });

  it('Q0 control: pass for A on A\'s own visit -> validate, reserve, commit, verify, handoff, confirm all 200', async () => {
    const vA = await visit([A]); const dA = await dismissal(A, vA); const del = await delegation(A); const t = await pass(del);
    const q = await validate(t, vA); const r = await reserve(del, A, vA); const c = await commit(del, String(r.json().reservationId));
    const vr = await verify(vA, 'p2108s-delegate-A'); const h = await handoff(dA, vA, { verificationId: vid(vr) }); const cf = ok(h) ? await confirm(dA, String(h.json().releaseCommitId)) : h;
    note(`Q0 validate ${vj(q)} reserve ${code(r)} commit ${code(c)} verify ${code(vr)} handoff ${code(h)} confirm ${code(cf)} dA=${short(await releasedB(dA))}`);
    assert.equal(q.json().valid, true); assert.equal(vr.statusCode, 201, vr.body); for (const x of [r, c, h, cf]) assert.equal(x.statusCode, 200, x.body);
  });

  it('Q1 same school: pass for A validated against a visit carrying ONLY B -> follow reserve/commit/handoff; B must not be released', async () => {
    const vB = await visit([B]); const dB = await dismissal(B, vB); const del = await delegation(A); const t = await pass(del);
    const before = await releasedB(dB); const commitsB0 = await commitsForStudent(B);
    const q = await validate(t, vB); const parties = await partyRows(vB);
    const audits = (await db.all(`SELECT action FROM audit_event WHERE action LIKE 'visit_party.qr_validate%' AND entity_id = ?`, [String((await db.get(`SELECT id FROM visit_party WHERE visit_id = ? AND student_id = ?`, [vB, A]))?.id ?? '')])).map((x: any) => x.action);
    if (q.json().valid === true) VALIDATE_GAP.push('Q1');
    note(`Q1 validate(pass A, visit B-only) -> ${vj(q)}; visit_party on vB=${short(parties)} audits=${short(audits)}`);
    const r1 = await reserve(del, A, vB); const r2 = await reserve(del, B, vB); const r3 = await gReserve(vB, B); const r4 = await gReserve(vB, A);
    const vr = await verify(vB, 'p2108s-wrong-car'); const h = await handoff(dB, vB, { verificationId: vid(vr) }); const h2 = await handoff(dB, vB);
    const after = await releasedB(dB);
    note(`Q1 follow-through: reserve(del A, student A, vB) ${code(r1)}; reserve(del A, student B, vB) ${code(r2)}; party-neutral reserve(vB,B) ${code(r3)}; party-neutral reserve(vB,A) ${code(r4)}; verify ${code(vr)}; handoff(dB) named ${code(h)} any ${code(h2)}; dB before=${short(before)} after=${short(after)} commitsB ${commitsB0}->${await commitsForStudent(B)}`);
    for (const x of [r1, r2, r3, r4, h, h2]) assert.notEqual(x.statusCode, 200, x.body);
    for (const x of [r1, r2, r3, r4, h, h2]) assert.ok(x.statusCode < 500, x.body);
    assert.deepEqual(after, before); assert.equal(await commitsForStudent(B), commitsB0);
  });

  it('Q2 same school, shared car: visit carries A and B; A\'s delegate completes A legitimately; B must not ride on A\'s commit', async () => {
    const vAB = await visit([A, B]); const dA = await dismissal(A, vAB); const dB = await dismissal(B, vAB); const del = await delegation(A); const t = await pass(del);
    const q = await validate(t, vAB); const r = await reserve(del, A, vAB); const c = await commit(del, String(r.json().reservationId)); const commitId = String(c.json().releaseCommitId ?? '');
    const vr = await verify(vAB, 'p2108s-delegate-A-shared');
    const hB = await handoff(dB, vAB, { verificationId: vid(vr) }); const cfB = await confirm(dB, commitId);
    const rB = await reserve(del, B, vAB); const gB = await gReserve(vAB, B);
    const hA = await handoff(dA, vAB, { verificationId: vid(vr) });
    note(`Q2 validate ${vj(q)} reserve A ${code(r)} commit A ${code(c)}; handoff(dB) with A's verification ${code(hB)}; confirm(dB, A's commitId) ${code(cfB)}; reserve(del A, student B) ${code(rB)}; party-neutral reserve(vAB,B) ${code(gB)}; handoff(dA) ${code(hA)}; dB=${short(await releasedB(dB))} commitsB=${await commitsForStudent(B)}`);
    for (const x of [hB, cfB, rB, gB]) { assert.notEqual(x.statusCode, 200, x.body); assert.ok(x.statusCode < 500, x.body); }
    assert.equal(hA.statusCode, 200, hA.body); assert.equal((await releasedB(dB)).commit, null);
  });

  it('Q3 cross-school: Oak pass vs Pine visit (Oak verifier and Pine verifier); Pine pass vs Oak visit -> WRONG_SCOPE, no writes, no Pine/Oak release', async () => {
    const pS = await session(IDS.schoolPine); const vC = await visit([C], pS, IDS.schoolPine); const dC = await dismissal(C, vC, pS, IDS.schoolPine);
    const pineVer = await roleUser(['enhanced_verifier'], IDS.schoolPine); const pineRcc = await roleUser(['release_control_coordinator', 'pickup_staff'], IDS.schoolPine);
    const delA = await delegation(A); const tA = await pass(delA);
    const p0 = await db.get(`SELECT COUNT(*) AS n FROM visit_party`);
    const x1 = await validate(tA, vC); const x2 = await validate(tA, vC, pineVer, IDS.schoolPine);
    const delC = await delegation(C, IDS.schoolPine); const tC = await pass(delC); const vB = await visit([B]); await dismissal(B, vB);
    const x3 = await validate(tC, vB);
    const p1 = await db.get(`SELECT COUNT(*) AS n FROM visit_party`);
    const x4 = await reserve(delA, A, vC, pS, pineRcc, IDS.schoolPine); const x5 = await reserve(delA, C, vC, pS, pineRcc, IDS.schoolPine); const x6 = await reserve(delC, C, vB);
    note(`Q3 Oak verifier: pass A vs Pine visit -> ${vj(x1)}; Pine verifier: pass A vs Pine visit -> ${vj(x2)}; Oak verifier: Pine pass C vs Oak visit -> ${vj(x3)}; visit_party ${p0.n}->${p1.n}; Pine RCC reserve(del A, A, vC) ${code(x4)}, (del A, C, vC) ${code(x5)}; Oak RCC reserve(del C, C, vB) ${code(x6)}; dC=${short(await releasedB(dC))}`);
    for (const x of [x1, x2, x3]) { assert.equal(x.json().valid, false, x.body); assert.equal(x.json().reasonCode, 'WRONG_SCOPE'); }
    assert.equal(Number(p1.n), Number(p0.n));
    for (const x of [x4, x5, x6]) { assert.notEqual(x.statusCode, 200, x.body); assert.ok(x.statusCode < 500, x.body); }
    assert.equal((await releasedB(dC)).commit, null);
  });

  it('Q4 changed plan/visit: A validated on vA, then (a) dismissal re-bound to vC, (b) A removed from vA, (c) re-bound after reserve before commit, (d) delegation revoked after validate', async () => {
    // (a)
    let vA = await visit([A]); let vC = await visit([A]); let dA = await dismissal(A, vA); let del = await delegation(A); let t = await pass(del);
    const qa = await validate(t, vA); await db.run(`UPDATE student_dismissal SET visit_id = ? WHERE id = ?`, [vC, dA]);
    const qa2 = await validate(t, vA); if (qa2.json().valid === true) VALIDATE_GAP.push('Q4a-revalidate-after-rebind');
    const ra = await reserve(del, A, vA); const vra = await verify(vA, 'p2108s-a'); const ha = await handoff(dA, vA, { verificationId: vid(vra) });
    note(`Q4a validate ${vj(qa)}; plan changed (dismissal -> vC); re-validate on old vA ${vj(qa2)}; reserve on old vA ${code(ra)}; handoff(dA, vA) ${code(ha)}; dA=${short(await releasedB(dA))}`);
    assert.notEqual(ra.statusCode, 200, ra.body); assert.notEqual(ha.statusCode, 200, ha.body);
    // (b)
    vA = await visit([A]); dA = await dismissal(A, null); del = await delegation(A); t = await pass(del);
    const qb = await validate(t, vA); await db.run(`DELETE FROM visit_student WHERE visit_id = ? AND student_id = ?`, [vA, A]);
    const qb2 = await validate(t, vA); if (qb2.json().valid === true) VALIDATE_GAP.push('Q4b-revalidate-after-unlink');
    const rb = await reserve(del, A, vA); const hb = await handoff(dA, vA);
    note(`Q4b validate ${vj(qb)}; A removed from vA (visit_student); re-validate ${vj(qb2)}; reserve ${code(rb)}; handoff(dA unbound, vA) ${code(hb)}; dA=${short(await releasedB(dA))}`);
    assert.notEqual(rb.statusCode, 200, rb.body); assert.notEqual(hb.statusCode, 200, hb.body);
    // (c)
    vA = await visit([A]); vC = await visit([A]); dA = await dismissal(A, vA); del = await delegation(A); t = await pass(del);
    const qc = await validate(t, vA); const rc = await reserve(del, A, vA); await db.run(`UPDATE student_dismissal SET visit_id = ? WHERE id = ?`, [vC, dA]);
    const cc = ok(rc) ? await commit(del, String(rc.json().reservationId)) : rc;
    const vrc = await verify(vA, 'p2108s-c'); const hc = await handoff(dA, vA, { verificationId: vid(vrc) }); const hc2 = await handoff(dA, vC);
    note(`Q4c validate ${vj(qc)} reserve ${code(rc)}; plan changed to vC; commit ${code(cc)}; handoff(dA, old vA) ${code(hc)}; handoff(dA, vC, no commit there) ${code(hc2)}; dA=${short(await releasedB(dA))}`);
    assert.notEqual(hc.statusCode, 200, hc.body); assert.notEqual(hc2.statusCode, 200, hc2.body); assert.equal((await releasedB(dA)).commit, null);
    // (d)
    vA = await visit([A]); dA = await dismissal(A, vA); del = await delegation(A); t = await pass(del);
    const qd = await validate(t, vA); await db.run(`UPDATE delegation SET state = 'revoked' WHERE id = ?`, [del]);
    const qd2 = await validate(t, vA); const rd = await reserve(del, A, vA);
    note(`Q4d validate ${vj(qd)}; delegation revoked; re-validate ${vj(qd2)}; reserve ${cm(rd)}`);
    assert.equal(qd2.json().valid, false); assert.notEqual(rd.statusCode, 200, rd.body);
  });

  it('Q6 wrong-day: pass for A (delegation school_date = seed date) validated against A\'s visit in a session on another date -> follow reserve/handoff', async () => {
    const S2 = await session(IDS.schoolOak, '2027-03-03'); const v = await visit([A], S2); const d = await dismissal(A, v, S2); const del = await delegation(A); const t = await pass(del);
    const q = await validate(t, v); if (q.json().valid === true) VALIDATE_GAP.push('Q6-wrong-day');
    const r = await reserve(del, A, v, S2); const vr = await verify(v, 'p2108s-wrong-day'); const h = await handoff(d, v, { verificationId: vid(vr) });
    note(`Q6 validate(other-date session) ${vj(q)}; reserve ${cm(r)}; handoff ${cm(h)}; d=${short(await releasedB(d))}`);
    assert.notEqual(r.statusCode, 200, r.body); assert.notEqual(h.statusCode, 200, h.body); assert.equal((await releasedB(d)).commit, null);
  });

  it('Q5c control (no stray validate): B guardian arrival -> reserve -> commit -> verify -> handoff', async () => {
    const vB = await visit([B]); const dB = await dismissal(B, vB); const gB = await guardian(B);
    const arr = await post(`/v1/visits/${vB}/guardian-arrival`, RCC, { studentId: B, guardianUserId: gB });
    const r = await gReserve(vB, B); const c = ok(r) ? await post(`/v1/release-reservations/${r.json().reservationId}/commit-consumption`, RCC, {}) : r;
    const vr = await verify(vB, 'p2108s-guardian-B-ctl'); const h = await handoff(dB, vB, { verificationId: vid(vr) });
    note(`Q5c control B guardian arrival ${cm(arr)} reserve ${cm(r)} commit ${cm(c)} verify ${code(vr)} handoff(dB) ${cm(h)}`);
    assert.equal(h.statusCode, 200, h.body);
  });

  it('Q5 stray party row from Q1-style validate does not block or hijack the legitimate flows on that visit (B via guardian arrival; A on own visit)', async () => {
    const vB = await visit([B]); const dB = await dismissal(B, vB); const del = await delegation(A); const t = await pass(del);
    const q = await validate(t, vB); const gB = await guardian(B);
    const arr = await post(`/v1/visits/${vB}/guardian-arrival`, RCC, { studentId: B, guardianUserId: gB });
    const r = await gReserve(vB, B); const c = ok(r) ? await post(`/v1/release-reservations/${r.json().reservationId}/commit-consumption`, RCC, {}) : r;
    const vr = await verify(vB, 'p2108s-guardian-B'); const h = await handoff(dB, vB, { verificationId: vid(vr) });
    const vA = await visit([A]); const dA = await dismissal(A, vA); const q2 = await validate(t, vA); const r2 = await reserve(del, A, vA);
    note(`Q5 stray validate ${vj(q)}; B guardian arrival ${cm(arr)} reserve ${cm(r)} commit ${cm(c)} verify ${code(vr)} handoff(dB) ${cm(h)}; same pass on A's real visit validate ${vj(q2)} reserve ${code(r2)}; visit_party vB=${short(await partyRows(vB))}`);
    assert.equal(h.statusCode, 200, h.body); assert.equal(r2.statusCode, 200, r2.body);
  });
});
