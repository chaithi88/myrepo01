/** P2-114s — QA P2-108f observation: a Riley delegate pass reserved (not committed) on visit VR validates valid:true
 * at another Riley visit VS in a second ACTIVE session on the same school date. Reproduce + try to turn it into a
 * second release. Product e87e7be9, synthetic/local only, no product code. FAIL LOUD on: >1 release commit for Riley
 * on the date, >1 handoff/release-authorized dismissal for Riley on the date, >1 consumption of the single-use grant,
 * >1 visit_party row that leads to a release, or any 5xx. */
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

describe(`P2-114s cross-visit reservation (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => {
    db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready();
    await db.run(`INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status) VALUES (?, ?, ?, 'driver-riley-p2114s', ?, 'active')`, [randomUUID(), IDS.tenant, OAK, RILEY]);
  });
  after(async () => { note(`BAD=${JSON.stringify(BAD)}`); await app?.close(); await db?.close(); await probeDrop(); });

  it('1 reproduce: two active sessions same date, Riley on VR (SR) and VS (SS), dismissal bound per session; validate at VS while VR reserved', async () => {
    const f = await fx();
    const dsR = await db.get(`SELECT visit_id FROM student_dismissal WHERE id = ?`, [f.dR]); const dsS = await db.get(`SELECT visit_id FROM student_dismissal WHERE id = ?`, [f.dS]);
    const v1 = await validate(f.tok, f.VR); const r1 = await reserve(f.del, f.SR, f.VR);
    const a0 = (await db.all(`SELECT id FROM audit_event`)).length; const p0 = (await db.all(`SELECT id FROM visit_party WHERE visit_id = ?`, [f.VS])).length;
    const v2 = await validate(f.tok, f.VS);
    const p1 = await db.all(`SELECT delegation_id, actor_id, source FROM visit_party WHERE visit_id = ?`, [f.VS]);
    const aud = await db.all(`SELECT action, session_id, actor_id FROM audit_event`); const newAud = aud.slice(a0);
    const j = v2.json();
    row('1 reproduce', `how: visit_student(VR,Riley)+visit_student(VS,Riley) in two sessions same school_date (no unique on student across visits/sessions; student_dismissal UNIQUE(session_id,student_id) -> one dismissal per session) | dismissal SR->${dsR.visit_id === f.VR ? 'VR' : dsR.visit_id} SS->${dsS.visit_id === f.VS ? 'VS' : dsS.visit_id} (one row cannot bind both; one per session can) | validate VR ${cm(v1)} reserve VR ${cm(r1)} | validate VS ${cm(v2)} consumed=${j.consumed} sessionEcho=${j.sessionId === f.SS ? 'SS' : j.sessionId} | visit_party@VS ${p0}->${p1.length} delegation=${p1[0]?.delegation_id === f.del ? 'same grant' : p1[0]?.delegation_id} source=${p1[0]?.source} actor=${p1[0]?.actor_id === VER ? 'verifier' : p1[0]?.actor_id} | audit +${newAud.length} [${newAud.map((a: any) => `${a.action}@${a.session_id === f.SS ? 'SS' : a.session_id === f.SR ? 'SR' : a.session_id}`).join(',')}]`);
    assert.equal(r1.statusCode, 200, 'setup reserve VR');
    row('1 tally', await tally(f, '1', [v1, r1, v2]));
  });

  it('2a sequential: VR reserved; VS reserve, VS commit, VS handoff; then VR commit + VR handoff', async () => {
    const f = await fx();
    const v1 = await validate(f.tok, f.VR); const r1 = await reserve(f.del, f.SR, f.VR);
    const v2 = await validate(f.tok, f.VS); const r2 = await reserve(f.del, f.SS, f.VS);
    const c2 = await commit(f.del, rid(r2)); const h2 = await vHand(f.dS, f.VS);
    const c1 = await commit(f.del, rid(r1)); const h1 = await vHand(f.dR, f.VR);
    row('2a', `validate VR ${cm(v1)} reserve VR ${cm(r1)} | validate VS ${cm(v2)} reserve VS ${cm(r2)} commit VS ${cm(c2)} verify VS ${cm(h2.vr)} handoff VS ${cm(h2.h)} | commit VR ${cm(c1)} handoff VR ${cm(h1.h)}`);
    row('2a tally', await tally(f, '2a', [v1, r1, v2, r2, c2, h2.vr, h2.h, c1, h1.h]));
  });

  it('2b reverse: VR reserved; VS reserve; VR commit + handoff first; then VS commit + handoff', async () => {
    const f = await fx();
    await validate(f.tok, f.VR); const r1 = await reserve(f.del, f.SR, f.VR);
    const v2 = await validate(f.tok, f.VS); const r2 = await reserve(f.del, f.SS, f.VS);
    const c1 = await commit(f.del, rid(r1)); const h1 = await vHand(f.dR, f.VR);
    const v3 = await validate(f.tok, f.VS);
    const c2 = await commit(f.del, rid(r2)); const h2 = await vHand(f.dS, f.VS);
    const h2b = await handoff(f.dS, f.VS, vid(h2.vr));
    row('2b', `reserve VR ${cm(r1)} | validate VS ${cm(v2)} reserve VS ${cm(r2)} | commit VR ${cm(c1)} handoff VR ${cm(h1.h)} | validate VS after VR commit ${cm(v3)} | commit VS ${cm(c2)} handoff VS ${cm(h2.h)} handoff VS (re-try) ${cm(h2b)}`);
    row('2b tally', await tally(f, '2b', [r1, v2, r2, c1, h1.h, v3, c2, h2.h, h2b]));
  });

  it('2c same session: VR and VS in one session, dismissal unbound; both reserve; commit both; handoff both', async () => {
    const f = await fx(true, false);
    await validate(f.tok, f.VR); const r1 = await reserve(f.del, f.SR, f.VR);
    const v2 = await validate(f.tok, f.VS); const r2 = await reserve(f.del, f.SS, f.VS);
    const c2 = await commit(f.del, rid(r2)); const c1 = await commit(f.del, rid(r1));
    const h2 = await vHand(f.dS, f.VS); const h1 = await vHand(f.dR, f.VR);
    row('2c', `reserve VR ${cm(r1)} | validate VS ${cm(v2)} reserve VS ${cm(r2)} | commit VS ${cm(c2)} commit VR ${cm(c1)} | handoff VS ${cm(h2.h)} handoff VR ${cm(h1.h)}`);
    row('2c tally', await tally(f, '2c', [r1, v2, r2, c2, c1, h2.h, h1.h]));
  });

  it('3a expiry: VR reserved with short ttl, expires; VS proceeds; VR commit afterwards', async () => {
    const f = await fx();
    await validate(f.tok, f.VR); const r1 = await reserve(f.del, f.SR, f.VR, undefined, 200);
    const v2a = await validate(f.tok, f.VS);
    await new Promise((res) => setTimeout(res, 400));
    const r2 = await reserve(f.del, f.SS, f.VS); const c2 = await commit(f.del, rid(r2)); const h2 = await vHand(f.dS, f.VS);
    const c1 = await commit(f.del, rid(r1));
    row('3a', `reserve VR ttl=200ms ${cm(r1)} | validate VS (live VR res) ${cm(v2a)} | after expiry: reserve VS ${cm(r2)} commit VS ${cm(c2)} handoff VS ${cm(h2.h)} | commit expired VR ${cm(c1)} | reservation cancel route: none in e87e7be9 (only expiry)`);
    row('3a tally', await tally(f, '3a', [r1, v2a, r2, c2, h2.h, c1]));
  });

  it('3b second session close: after VR release, close SS (Riley dismissal still pending there)', async () => {
    const f = await fx();
    await validate(f.tok, f.VR); const r1 = await reserve(f.del, f.SR, f.VR); const c1 = await commit(f.del, rid(r1)); const h1 = await vHand(f.dR, f.VR);
    const v2 = await validate(f.tok, f.VS);
    const sv = Number((await db.get(`SELECT version FROM dismissal_session WHERE id = ?`, [f.SS])).version);
    const cl = await postK(`/v1/sessions/${f.SS}/close`, IDS.userOakAdmin, { expectedVersion: sv });
    const st = await db.get(`SELECT status FROM dismissal_session WHERE id = ?`, [f.SS]); const dS = await db.get(`SELECT state FROM student_dismissal WHERE id = ?`, [f.dS]);
    let body = ''; try { body = JSON.stringify(cl.json()).replace(/[0-9a-f-]{36}/g, '<id>').slice(0, 200); } catch {}
    row('3b', `VR commit ${cm(c1)} handoff ${cm(h1.h)} | validate VS after VR consumed ${cm(v2)} | close SS ${cm(cl)} ${body} -> SS.status=${st.status} dS.state=${dS.state}`);
    row('3b tally', await tally(f, '3b', [c1, h1.h, v2, cl]));
  });

  it('3c cross-session replay of the same Idempotency-Key (reserve, commit, handoff)', async () => {
    const f = await fx(); const K1 = randomUUID(), K2 = randomUUID(), K3 = randomUUID();
    await validate(f.tok, f.VR); await validate(f.tok, f.VS);
    const r1 = await reserve(f.del, f.SR, f.VR, K1); const r2 = await reserve(f.del, f.SS, f.VS, K1);
    const c1 = await commit(f.del, rid(r1), K2); const c2 = await commit(f.del, rid(r2), K2);
    const vr1 = await verify(f.VR); const h1 = await handoff(f.dR, f.VR, vid(vr1), K3); const vr2 = await verify(f.VS); const h2 = await handoff(f.dS, f.VS, vid(vr2), K3);
    row('3c', `same key reserve VR ${cm(r1)} then VS ${cm(r2)} distinctReservation=${rid(r1) !== rid(r2)} | same key commit VR ${cm(c1)} then VS ${cm(c2)} | same key handoff VR ${cm(h1)} then VS ${cm(h2)}`);
    row('3c tally', await tally(f, '3c', [r1, r2, c1, c2, h1, h2]));
  });

  it('3d audit attribution for the VS validate / VS reserve', async () => {
    const f = await fx(); await validate(f.tok, f.VR); await reserve(f.del, f.SR, f.VR);
    const a0 = (await db.all(`SELECT id FROM audit_event`)).length;
    await validate(f.tok, f.VS); const r2 = await reserve(f.del, f.SS, f.VS);
    const all = await db.all(`SELECT action, session_id, actor_id, entity_id FROM audit_event`); const n = all.slice(a0);
    row('3d', `reserve VS ${cm(r2)} | new audit rows: ${n.map((a: any) => `${a.action} session=${a.session_id === f.SS ? 'SS' : a.session_id === f.SR ? 'SR' : a.session_id} actor=${a.actor_id === VER ? 'verifier' : a.actor_id === RCC ? 'rcc' : a.actor_id}`).join(' ; ') || 'none'} | reservation rows for grant: ${(await db.all(`SELECT id FROM release_reservation WHERE delegation_id = ?`, [f.del])).length}`);
  });

  it('G other party: after the delegate release at VR (SR), Riley guardian arrives at VS (SS) and releases there', async () => {
    const f = await fx();
    await validate(f.tok, f.VR); const r1 = await reserve(f.del, f.SR, f.VR); const c1 = await commit(f.del, rid(r1)); const h1 = await vHand(f.dR, f.VR);
    const g = await guardian();
    const ga = await postK(`/v1/visits/${f.VS}/guardian-arrival`, VER, { studentId: RILEY, guardianUserId: g });
    const gr = await postK(`/v1/visits/${f.VS}/students/${RILEY}/reserve-release`, RCC, { sessionId: f.SS, authorizationRevision: 1, edgeEpoch: 1 });
    const gc = await postK(`/v1/release-reservations/${rid(gr)}/commit-consumption`, RCC, {});
    const h2 = await vHand(f.dS, f.VS);
    row('G', `delegate @VR: commit ${cm(c1)} handoff ${cm(h1.h)} | guardian @VS(SS): arrival ${cm(ga)} reserve ${cm(gr)} commit ${cm(gc)} handoff ${cm(h2.h)}`);
    // recorded separately: a guardian is a different party (not the single-use grant); judged against the "same student, same date" criterion
    row('G tally', await tally(f, 'G(other party, 2 sessions same date)', [ga, gr, gc, h2.h]));
  });

  it('P API reachability: two sessions same date via POST /v1/sessions + /start; Riley visit per session via POST /v1/visits; then delegate release at VR + guardian release at VS', async () => {
    const ADM = IDS.userOakAdmin; const mk = async () => { const c = await postK('/v1/sessions', ADM, { schoolId: OAK, schoolDate: SEED_SCHOOL_DATE, mode: 'ENHANCED_SECURITY', policyRevision: 1 }); const id = String(c.json().id ?? c.json().sessionId); const st = await postK(`/v1/sessions/${id}/start`, ADM, { expectedVersion: 1 }); return { id, c, st }; };
    const s1 = await mk(); const s2 = await mk();
    const mv = (sid: string) => postK('/v1/visits', RCC, { sessionId: sid, laneId: 'lane-1', vehicleId: null, studentIds: [RILEY] });
    const w1 = await mv(s1.id); const w2 = await mv(s2.id); const w1b = await mv(s1.id);
    const VR = String(w1.json().id ?? w1.json().visitId ?? w1.json().visit?.id); const VS = String(w2.json().id ?? w2.json().visitId ?? w2.json().visit?.id);
    const dR = await db.get(`SELECT id, visit_id, state FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [s1.id, RILEY]);
    const dS = await db.get(`SELECT id, visit_id, state FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [s2.id, RILEY]);
    const st = await db.all(`SELECT status FROM dismissal_session WHERE id IN (?, ?)`, [s1.id, s2.id]);
    row('P api', `create S1 ${cm(s1.c)} start ${cm(s1.st)} | create S2 same date ${cm(s2.c)} start ${cm(s2.st)} -> statuses=${st.map((x: any) => x.status).join(',')} | POST /v1/visits Riley S1 ${cm(w1)} S2 ${cm(w2)} second Riley visit in S1 ${cm(w1b)} | dismissal S1 bound VR=${dR?.visit_id === VR} state=${dR?.state}, S2 bound VS=${dS?.visit_id === VS} state=${dS?.state}`);
    assert.equal(s2.st.statusCode, 200, 'second same-date session could not be started via API');
    const f: Fx = { SR: s1.id, SS: s2.id, VR, VS, dR: String(dR.id), dS: String(dS.id), del: await delegation(), tok: '' }; f.tok = await pass(f.del);
    // classroom staging stand-in (state expected -> ready_for_pickup by SQL; labelled, not a product path under test)
    await db.run(`UPDATE student_dismissal SET state = 'ready_for_pickup' WHERE id IN (?, ?)`, [f.dR, f.dS]);
    // delegate pass at VR only (VS left free for the other party)
    const v1 = await validate(f.tok, VR); const r1 = await reserve(f.del, f.SR, VR); const c1 = await commit(f.del, rid(r1)); const h1 = await vHand(f.dR, VR);
    const v2 = await validate(f.tok, VS);
    row('P delegate@VR', `validate VR ${cm(v1)} reserve ${cm(r1)} commit ${cm(c1)} handoff ${cm(h1.h)} | validate VS after consume ${cm(v2)}`);
    const r2 = r1, c2 = c1, h2d = h1;
    const g = await guardian();
    const ga = await postK(`/v1/visits/${VS}/guardian-arrival`, VER, { studentId: RILEY, guardianUserId: g });
    const gr = await postK(`/v1/visits/${VS}/students/${RILEY}/reserve-release`, RCC, { sessionId: f.SS, authorizationRevision: 1, edgeEpoch: 1 });
    const gc = await postK(`/v1/release-reservations/${rid(gr)}/commit-consumption`, RCC, {});
    const h2 = await vHand(f.dS, VS);
    row('P guardian@VS', `arrival ${cm(ga)} reserve ${cm(gr)} commit ${cm(gc)} handoff ${cm(h2.h)}`);
    row('P tally', await tally(f, 'P(api fixtures; other party at VS)', [v1, r1, v2, r2, c1, h1.h, c2, h2d.h, ga, gr, gc, h2.h]));
  });

  it('M malformed reservationId on the delegate commit route (seen as a 5xx in the PGlite race when a refused VS reserve fed an empty id)', async () => {
    const f = await fx(); const out: string[] = []; const BADS: any[] = [];
    for (const [k, v] of [['empty', ''], ['non-uuid', 'not-a-uuid'], ['random-uuid', randomUUID()]] as const) { const r = await commit(f.del, v); out.push(`${k}=${cm(r)}`); BADS.push(r); }
    row('M', out.join(' ') + ' (src authorizationProtocolService.ts:870-876: isUuid guards the lock UPDATE but not the SELECT)');
    for (const r of BADS) if (r.statusCode >= 500) fail(`M: malformed reservationId -> 5xx (input validation, not a release path)`);
  });

  const RACE2 = Number(process.env.PROBE_R2 ?? (DRIVER === 'pg' ? 24 : 6)); const RACE3 = Number(process.env.PROBE_R3 ?? (DRIVER === 'pg' ? 12 : 4));
  async function raceOnce(label: string, ways: 2 | 3) {
    const f = await fx(); await validate(f.tok, f.VR); const r1 = await reserve(f.del, f.SR, f.VR); await validate(f.tok, f.VS);
    const all: any[] = [r1];
    const chainR = async () => { const c = await commit(f.del, rid(r1)); const h = await vHand(f.dR, f.VR); all.push(c, h.vr, h.h); return `R:${cm(c)}>${cm(h.h)}`; };
    const chainS = async () => { const r = await reserve(f.del, f.SS, f.VS); if (r.statusCode !== 200) { const h = await vHand(f.dS, f.VS); all.push(r, h.vr, h.h); return `S:${cm(r)}>commit-skipped(no reservation)>${cm(h.h)}`; } const c = await commit(f.del, rid(r)); const h = await vHand(f.dS, f.VS); all.push(r, c, h.vr, h.h); return `S:${cm(r)}>${cm(c)}>${cm(h.h)}`; };
    const chains = ways === 2 ? [chainR(), chainS()] : [chainR(), chainS(), chainS()];
    const out = await Promise.all(chains);
    const t = await tally(f, label, all);
    return { out: out.join(' | '), t };
  }
  for (const [ways, n] of [[2, RACE2], [3, RACE3]] as const) it(`race ${n}x${ways}: VR commit+handoff concurrent with VS reserve+commit+handoff`, async () => {
    const hist: Record<string, number> = {}; let wins = { VR: 0, VS: 0, none: 0 };
    for (let i = 0; i < n; i++) {
      const { out, t } = await raceOnce(`race${ways}#${i}`, ways);
      hist[out] = (hist[out] ?? 0) + 1;
      const m = /releasedDismissals=(\d)\[(SR|SS)?/.exec(t); if (m && m[1] === '1') wins[m[2] === 'SR' ? 'VR' : 'VS']++; else wins.none++;
    }
    row(`race ${n}x${ways}`, `release winner VR=${wins.VR} VS=${wins.VS} none=${wins.none} | outcomes ${JSON.stringify(hist)}`);
  });

  for (const n of [Number(process.env.PROBE_R2 ?? (DRIVER === 'pg' ? 24 : 6))]) it(`race ${n}x2 commit-vs-commit: VR and VS both reserved, then VR commit+handoff || VS commit+handoff`, async () => {
    const hist: Record<string, number> = {}; const wins = { VR: 0, VS: 0, none: 0 };
    for (let i = 0; i < n; i++) {
      const f = await fx(); await validate(f.tok, f.VR); const r1 = await reserve(f.del, f.SR, f.VR); await validate(f.tok, f.VS); const r2 = await reserve(f.del, f.SS, f.VS);
      const all: any[] = [r1, r2];
      const ch = async (r: any, d: string, v: string, tag: string) => { const c = await commit(f.del, rid(r)); const h = await vHand(d, v); all.push(c, h.vr, h.h); return `${tag}:${cm(c)}>${cm(h.h)}`; };
      const out = (await Promise.all([ch(r1, f.dR, f.VR, 'R'), ch(r2, f.dS, f.VS, 'S')])).join(' | ');
      const t = await tally(f, `racecc#${i}`, all); hist[out] = (hist[out] ?? 0) + 1;
      const m = /releasedDismissals=(\d)\[(SR|SS)?/.exec(t); if (m && m[1] === '1') wins[m[2] === 'SR' ? 'VR' : 'VS']++; else wins.none++;
    }
    row(`race ${n}x2 cc`, `release winner VR=${wins.VR} VS=${wins.VS} none=${wins.none} | outcomes ${JSON.stringify(hist)}`);
  });

  it('verdict: no double release / double commit / double consume / 5xx', () => { assert.deepEqual(BAD, [], BAD.join(' ; ')); });
});
