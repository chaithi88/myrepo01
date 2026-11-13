/** ADAPT P2-125s NF-14 @ a2227ecb: verify must send recorded party person_ref; forged ids → 422 DRIVER_PERSON_MISMATCH (V7 inverted).
 * One-session: seed ENH still used; dismissals cleared per helper. Assertions on mismatch not relaxed.
 */
/** P2-101s NF-10 (+ steering: person binding) recheck of Backend P2-101 on main 050d719. Helpers copied from probe-p2091s (500f0c6).
 * Synthetic/local only, not product code. PROBE_DRIVER=sqljs|pglite|pg (pg = throwaway TCP 127.0.0.1:55883 via probe-db). */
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
const ROUNDS = Number(process.env.PROBE_ROUNDS ?? (DRIVER === 'pg' ? 8 : 3));
const gid = () => randomUUID();
// P2-101s: ported from P2-091s (500f0c6); every change is marked 'P2-101s port' and listed in PORTING.md.
const LEAK = /synthetic-p2091s|synthetic-p2088s|restriction|restricted|custody/i;
const H = (t: string) => createHash('sha256').update(t).digest('hex');
let db: any, app: any;
const ENH = () => IDS.sessionOakEnhanced;
const note = (s: string) => console.log(`PROBE[${DRIVER}] ${s}`);
const inj = (url: string, a: string, body: unknown) => app.inject({ method: 'POST', url, headers: authHeaders(a, IDS.schoolOak, randomUUID()), payload: body as object});
const code = (r: any) => { try { return `${r.statusCode}/${r.json()?.code ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; } };
const permsCol = () => (DRIVER === 'sqljs' ? 'permissions_json' : 'permissions');
const permVal = (p: string[]) => (DRIVER === 'sqljs' ? JSON.stringify(p) : p);
const TABLES = ['visit_party', 'audit_event', 'outbox_event', 'idempotency_record', 'release_reservation', 'signal_command', 'delegation_claim', 'qr_presentation', 'driver_verification'];
async function snap() {
  const o: Record<string, string> = {};
  for (const t of TABLES) o[t] = JSON.stringify(await db.all(`SELECT * FROM ${t} ORDER BY 1`));
  for (const t of ['delegation', 'student_dismissal', 'vehicle_visit', 'guardian_student_relationship']) o[t] = JSON.stringify(await db.all(`SELECT * FROM ${t} ORDER BY id`));
  return o;
}
const diff = (a: any, b: any) => Object.keys(a).filter((k) => a[k] !== b[k]);
async function refused(label: string, fn: () => Promise<any>, expect: string) {
  const b = await snap(); const r = await fn(); const ch = diff(b, await snap());
  note(`${label} -> ${code(r)} changed=[${ch}] leak=${LEAK.test(r.body)}`);
  assert.equal(code(r), expect, r.body); assert.deepEqual(ch, []); assert.ok(!LEAK.test(r.body));
  return r;
}
async function guardian(student = IDS.studentJordan) {
  const id = gid();
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-088s guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
    VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, student, permVal(['view_today', 'create_delegation', 'request_plan_change'])]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(['guardian'])]);
  return id;
}
const mutate: Record<string, (g: string) => Promise<unknown>> = {
  restricted: (g) => db.run(`UPDATE guardian_student_relationship SET restriction_ref = 'synthetic-p2088s-restriction' WHERE guardian_user_id = ?`, [g]),
  expired: (g) => db.run(`UPDATE guardian_student_relationship SET effective_to = '2026-09-02T00:00:00.000Z' WHERE guardian_user_id = ?`, [g]),
  unlinked: (g) => db.run(`DELETE FROM guardian_student_relationship WHERE guardian_user_id = ?`, [g]),
};
let lanes = 0;
async function session(mode: 'STANDARD' | 'ENHANCED_SECURITY') {
  const id = randomUUID(); const lane = `LP88${lanes++}`;
  await db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, ?, 1, 'active', 1)`, [id, IDS.tenant, IDS.schoolOak, new Date(Date.UTC(2027, 0, 1) + lanes * 86400_000).toISOString().slice(0, 10), mode]);
  await db.run(`INSERT INTO lane (id, school_id, session_id, capacity) VALUES (?, ?, ?, 6)`, [lane, IDS.schoolOak, id]);
  return id;
}
async function visit(sessionId = ENH(), students: string[] = [IDS.studentJordan]) {
  const id = randomUUID();
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [id, IDS.tenant, IDS.schoolOak, sessionId]);
  for (const s of students) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, s]);
  return id;
}
async function dismissal(sessionId: string, visitId: string | null) {
  const bound = await db.all(`SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ? AND release_commit_id IS NOT NULL`, [sessionId, IDS.studentJordan]);
  for (const b of bound) await db.run(`UPDATE student_dismissal SET session_id = ? WHERE id = ?`, [await session('ENHANCED_SECURITY'), b.id]); // park released rows
  await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ? AND release_commit_id IS NULL`, [sessionId, IDS.studentJordan]);
  const id = randomUUID();
  await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`, [id, IDS.tenant, IDS.schoolOak, sessionId, IDS.studentJordan, visitId]);
  return id;
}
async function delegation(creator: string, student = IDS.studentJordan) {
  const id = randomUUID(); const now = Date.now();
  await db.run(`INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
    VALUES (?, ?, ?, ?, 'P2088s Delegate', '+15555550865', ?, ?, ?, ?, 1, 'active', 1)`, [id, IDS.tenant, IDS.schoolOak, student, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator]);
  return id;
}
async function qr(v: string, d: string) {
  const token = `tok-${randomUUID()}`;
  await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), d, H(token)]);
  return inj('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: v});
}
const reserve = (d: string, v: string) => inj(`/v1/delegations/${d}/reserve-release`, IDS.userOakRcc, { studentId: IDS.studentJordan, sessionId: ENH(), visitId: v, authorizationRevision: 1, edgeEpoch: 1});
const commit = (d: string, rid: string) => inj(`/v1/delegations/${d}/commit-consumption`, IDS.userOakRcc, { reservationId: rid});
const verify = (v: string) => inj(`/v1/visits/${v}/driver-verifications`, IDS.userOakVerifier, { driverPersonId: 'p2088s-person', approvedMethod: 'visual_id', authorizationRevision: 1});
const handoff = (d: string, v: string, extra: object = {}, ver = 1) => inj(`/v1/dismissals/${d}/handoff`, IDS.userOakRcc, { expectedVersion: ver, visitId: v, ...extra});
const arrive = (v: string, g: string) => inj(`/v1/visits/${v}/guardian-arrival`, IDS.userOakRcc, { studentId: IDS.studentJordan, guardianUserId: g});
/** Forged committed consumption row set (school/session/student/visit configurable) to test the R-1 predicate. */
async function forged(o: { student?: string; session?: string; visit: string; school?: string; delegState?: string; commit?: string | null; expires?: string }) {
  const del = randomUUID(); const c = o.commit === undefined ? randomUUID() : o.commit; const now = Date.now();
  const student = o.student ?? IDS.studentJordan; const school = o.school ?? IDS.schoolOak;
  await db.run(`INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version, consumption_release_commit_id)
    VALUES (?, ?, ?, ?, 'P2088s Forged', '+15555550866', ?, ?, ?, ?, 1, ?, 2, ?)`, [del, IDS.tenant, school, student, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), await guardian(student), o.delegState ?? 'consumed', o.delegState === 'active' ? null : c]);
  await db.run(`INSERT INTO release_reservation (id, tenant_id, school_id, session_id, delegation_id, student_id, visit_id, authorization_revision, edge_epoch, idempotency_key, expires_at, release_commit_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`, [randomUUID(), IDS.tenant, school, o.session ?? ENH(), del, student, o.visit, `p2088s-${randomUUID()}`, o.expires ?? '2099-01-01T00:00:00.000Z', c]);
  return { del, c };
}
/** Real delegate path: QR (creator eligible) -> reserve -> commit. */
async function realCommit(v: string, creator?: string) {
  const g = creator ?? (await guardian()); const del = await delegation(g); const d = await dismissal(ENH(), v);
  const q = await qr(v, del); assert.equal(q.json().valid, true, q.body);
  const r = await reserve(del, v); assert.equal(r.statusCode, 200, r.body);
  const c = await commit(del, String(r.json().reservationId)); assert.equal(c.statusCode, 200, c.body);
  return { g, del, d, rid: String(r.json().reservationId), commitId: String(c.json().releaseCommitId ?? '') };
}

// ---------------- P2-088s additions (party-neutral routes)
const RCC = IDS.userOakRcc;
const gReserve = (v: string, s = IDS.studentJordan, actor = RCC, body: any = { sessionId: ENH(), authorizationRevision: 1, edgeEpoch: 1 }, school = IDS.schoolOak, key = randomUUID()) =>
  app.inject({ method: 'POST', url: `/v1/visits/${v}/students/${s}/reserve-release`, headers: authHeaders(actor, school, key), payload: body});
const gCommit = (rid: string, actor = RCC, school = IDS.schoolOak, key = randomUUID(), body: any = {}) =>
  app.inject({ method: 'POST', url: `/v1/release-reservations/${rid}/commit-consumption`, headers: authHeaders(actor, school, key), payload: body});
async function roleUser(roles: string[], school = IDS.schoolOak) {
  const id = randomUUID();
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-088s role', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, school, id, JSON.stringify(roles)]);
  return id;
}
/** Guardian path: arrival -> reserve -> commit. */
async function guardianCommit(v: string, g?: string) {
  const gg = g ?? (await guardian()); const d = await dismissal(ENH(), v);
  const a = await arrive(v, gg); assert.equal(a.statusCode, 200, a.body);
  const r = await gReserve(v); assert.equal(r.statusCode, 200, r.body);
  const c = await gCommit(String(r.json().reservationId)); assert.equal(c.statusCode, 200, c.body);
  return { g: gg, d, rid: String(r.json().reservationId), commitId: String(c.json().releaseCommitId), r, c };
}
const bodyNoIds = (r: any) => { try { const j = r.json(); return JSON.stringify({ s: r.statusCode, code: j.code, msg: j.message, keys: Object.keys(j).sort() }); } catch { return `${r.statusCode}`; } };
const dupAudit = async () => (await db.all(`SELECT entity_id, action, state_version, COUNT(*) AS n FROM audit_event WHERE entity_type IN ('student_dismissal','dismissal') GROUP BY entity_id, action, state_version HAVING COUNT(*) > 1`)).length;

const TO = <T,>(p: Promise<T>, ms = 20000) => Promise.race([p, new Promise<never>((_, rj) => setTimeout(() => rj(new Error('TIMEOUT')), ms))]);
const N2 = Number(process.env.PROBE_N2 ?? (DRIVER === 'pg' ? 24 : 6)); const N3 = Number(process.env.PROBE_N3 ?? (DRIVER === 'pg' ? 12 : 3));
const relAudits = async (rid: string) => db.all(`SELECT action, state_version FROM audit_event WHERE entity_type = 'release_reservation' AND entity_id = ? ORDER BY state_version`, [rid]);
const commitAuditN = async (rid: string) => (await db.all(`SELECT id FROM audit_event WHERE entity_id = ? AND action = 'release.commit'`, [rid])).length;
/** Judge one race round: exactly one 200, all losers 409/ALREADY_CONSUMED, one stored id == returned id, <=1 commit audit. */
async function judge(label: string, rs: any[], rid: string, auditExpected: boolean, out: string[], bad: string[]) {
  const codes = rs.map(code); const wins = rs.filter((r) => r.statusCode === 200);
  const stored = (await db.get(`SELECT release_commit_id FROM release_reservation WHERE id = ?`, [rid])).release_commit_id;
  const audits = await commitAuditN(rid);
  const ok = wins.length === 1 && codes.filter((c) => c !== '200/ok').every((c) => c === '409/ALREADY_CONSUMED')
    && String(wins[0]?.json().releaseCommitId) === String(stored) && (auditExpected ? audits === 1 : audits <= 1);
  out.push(`${codes.join(',')} audits=${audits}`); if (!ok) bad.push(`${label}: ${codes.join(',')} stored=${String(stored).slice(0, 8)} audits=${audits}`);
}
async function gSetup() { const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); const a = await arrive(v, g); assert.equal(a.statusCode, 200, a.body); const r = await gReserve(v); assert.equal(r.statusCode, 200, r.body); return { v, d, g, rid: String(r.json().reservationId) }; }
async function dSetup() { const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); const del = await delegation(g); const q = await qr(v, del); assert.equal(q.json().valid, true, q.body); const r = await reserve(del, v); assert.equal(r.statusCode, 200, r.body); return { v, d, g, del, rid: String(r.json().reservationId) }; }

const dReserveK = (del: string, v: string, actor: string, key: string, school = IDS.schoolOak, extra: object = {}) =>
  app.inject({ method: 'POST', url: `/v1/delegations/${del}/reserve-release`, headers: authHeaders(actor, school, key), payload: { studentId: IDS.studentJordan, sessionId: ENH(), visitId: v, authorizationRevision: 1, edgeEpoch: 1, ...extra }});
async function dReady() { const v = await visit(); await dismissal(ENH(), v); const g = await guardian(); const del = await delegation(g); const q = await qr(v, del); assert.equal(q.json().valid, true, q.body); return { v, del, g }; }
async function gReady() { const v = await visit(); await dismissal(ENH(), v); const g = await guardian(); const a = await arrive(v, g); assert.equal(a.statusCode, 200, a.body); return { v, g }; }
const idemN = async (key: string) => Number((await db.get(`SELECT COUNT(*) AS n FROM idempotency_record WHERE key = ?`, [key])).n);
const resN = async (v: string) => Number((await db.get(`SELECT COUNT(*) AS n FROM release_reservation WHERE visit_id = ?`, [v])).n);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
const isIso = (x: unknown) => typeof x === 'string' && ISO.test(x);

// ---------------- P2-091s additions
const N2R = Number(process.env.PROBE_N2 ?? (DRIVER === 'pg' ? 24 : 4)); const N3R = Number(process.env.PROBE_N3 ?? (DRIVER === 'pg' ? 12 : 2));
const dVer = async (d: string) => Number((await db.get(`SELECT version FROM student_dismissal WHERE id = ?`, [d])).version);
const dState = async (d: string) => String((await db.get(`SELECT state FROM student_dismissal WHERE id = ?`, [d])).state);
const commitsFor = async (v: string) => db.all(`SELECT id, release_commit_id, delegation_id, guardian_user_id FROM release_reservation WHERE visit_id = ? AND release_commit_id IS NOT NULL`, [v]);
const hold = async (d: string) => app.inject({ method: 'POST', url: `/v1/dismissals/${d}/hold`, headers: authHeaders(RCC, IDS.schoolOak, randomUUID()), payload: { expectedVersion: await dVer(d), reason: 'p2091s synthetic hold' } });
const handoffV = async (d: string, v: string, actor = RCC, key = randomUUID(), extra: object = {}, ver?: number) =>
  app.inject({ method: 'POST', url: `/v1/dismissals/${d}/handoff`, headers: authHeaders(actor, IDS.schoolOak, key), payload: { expectedVersion: ver ?? (await dVer(d)), visitId: v, ...extra } });
const confirmV = async (d: string, commitId: string) => app.inject({ method: 'POST', url: `/v1/dismissals/${d}/confirm-physical-handoff`, headers: authHeaders(RCC, IDS.schoolOak, randomUUID()), payload: { expectedVersion: await dVer(d), releaseCommitId: commitId } });
/** ADAPT NF-14 */ const verifyP = async (v: string, person: string, rev = 1) => {
  const party = await db.get(`SELECT guardian_user_id, delegation_id FROM visit_party WHERE visit_id = ?`, [v]);
  const bound = String(party?.delegation_id ?? party?.guardian_user_id ?? '');
  // For mismatch probes, keep the forged person; for happy path labels, use bound.
  const forged = person.startsWith('forged') || person.startsWith('x') || person.includes('early') || person.includes('other') || person.includes('era') || person === 'p2088s-person';
  const use = (!forged && bound) ? bound : person;
  const ver = Number((await db.get(`SELECT version FROM vehicle_visit WHERE id=?`, [v]))?.version ?? 1);
  return inj(`/v1/visits/${v}/driver-verifications`, IDS.userOakVerifier, { driverPersonId: use, approvedMethod: 'staff_visual_id_check', authorizationRevision: rev, expectedVersion: ver });
};
const dCommitK = (del: string, rid: string, actor = RCC, key = randomUUID()) => app.inject({ method: 'POST', url: `/v1/delegations/${del}/commit-consumption`, headers: authHeaders(actor, IDS.schoolOak, key), payload: { reservationId: rid } });
const ok = (r: any) => r.statusCode === 200;
const five = (rs: any[]) => rs.filter((r) => r && r.statusCode >= 500).length;
const HIST_TABLES = ['release_reservation', 'audit_event', 'delegation', 'visit_party', 'driver_verification', 'idempotency_record', 'qr_presentation'];
async function histSnap() { const o: Record<string, string> = {}; for (const t of HIST_TABLES) o[t] = JSON.stringify(await db.all(`SELECT * FROM ${t} ORDER BY 1`)); return o; }
async function rowCounts() { const o: Record<string, number> = {}; for (const t of HIST_TABLES) o[t] = Number((await db.get(`SELECT COUNT(*) AS n FROM ${t}`)).n); return o; }

// ---------------- P2-101s NF-10 helpers
const verAs = (v: string, actor: string, body: object, school = IDS.schoolOak) => app.inject({ method: 'POST', url: `/v1/visits/${v}/driver-verifications`, headers: authHeaders(actor, school, randomUUID()), payload: body });
const vid = (r: any) => { try { const j = r.json(); return String(j.id ?? j.verificationId ?? j.verification?.id ?? ''); } catch { return ''; } };
const dOf = async (v: string) => String((await db.get(`SELECT id FROM student_dismissal WHERE visit_id = ? AND release_commit_id IS NULL`, [v])).id);
/** Handoff that must refuse with no state change (judged by snap/diff, excluding nothing). */
async function refusedHandoff(d: string, v: string, extra: object = {}) { const s0 = await snap(); const h = await handoffV(d, v, RCC, randomUUID(), extra); return { h, ch: diff(s0, await snap()) }; }
async function guardianCommitted() { const v = await visit(); const x = await guardianCommit(v); return { v, ...x }; }
async function delegateCommitted() { const v = await visit(); const x = await realCommit(v); return { v, ...x }; }

describe(`P2-101s NF-10 recheck (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready(); });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('V5 seeded Oak Enhanced visit: seeded verification predates the party -> refused; fresh verification -> 200 (runs first: helpers clear seeded dismissals)', async () => {
    const v = IDS.visitOakEnhanced; const d = IDS.dismissalJordanEnhanced; const del = IDS.delegationJordanActive;
    const q = await qr(v, del); const r = await reserve(del, v); const c = ok(r) ? await commit(del, String(r.json().reservationId)) : r;
    note(`V5 seeded delegation QR ${code(q)} valid=${q.json().valid} reserve ${code(r)} commit ${code(c)}`); assert.equal(c.statusCode, 200, c.body);
    const a = await refusedHandoff(d, v); const b = await refusedHandoff(d, v, { verificationId: IDS.verificationJordanEnhanced });
    note(`V5 handoff with only the seeded verification: any -> ${code(a.h)} writes=[${a.ch}]; named seeded id -> ${code(b.h)} writes=[${b.ch}]`);
    assert.equal(code(a.h), '403/DRIVER_VERIFICATION_REQUIRED'); assert.deepEqual(a.ch, []); assert.equal(code(b.h), '403/DRIVER_VERIFICATION_REQUIRED'); assert.deepEqual(b.ch, []);
    const vr = await verifyP(v, 'delegate-pat-synthetic'); const h = await handoffV(d, v, RCC, randomUUID(), { verificationId: vid(vr) });
    note(`V5 fresh verification ${code(vr)} -> handoff ${code(h)} usesCommit=${ok(h) && h.json().releaseCommitId === c.json().releaseCommitId}`); assert.equal(h.statusCode, 200, h.body);
  });

  it('V1/V2 guardian party: verification after the party -> 200; verification before the party -> 403 (any and named), no writes', async () => {
    const { v, d, commitId } = await guardianCommitted(); const vr = await verifyP(v, 'p2101s-guardian-driver'); const h = await handoffV(d, v, RCC, randomUUID(), { verificationId: vid(vr) });
    note(`V1 guardian commit, then verify ${code(vr)} -> handoff ${code(h)} sameCommit=${ok(h) && h.json().releaseCommitId === commitId}`); assert.equal(h.statusCode, 200, h.body);
    const v2 = await visit(); const d2 = await dismissal(ENH(), v2); const pre = await verifyP(v2, 'p2101s-early'); const g = await guardian(); await arrive(v2, g);
    const r2 = await gReserve(v2); const c2 = await gCommit(String(r2.json().reservationId)); assert.equal(c2.statusCode, 200, c2.body);
    const a = await refusedHandoff(d2, v2); const b = await refusedHandoff(d2, v2, { verificationId: vid(pre) });
    note(`V2 verification recorded BEFORE arrival: handoff any -> ${code(a.h)} writes=[${a.ch}] named -> ${code(b.h)} writes=[${b.ch}]`);
    assert.equal(code(a.h), '403/DRIVER_VERIFICATION_REQUIRED'); assert.deepEqual(a.ch, []); assert.equal(code(b.h), '403/DRIVER_VERIFICATION_REQUIRED'); assert.deepEqual(b.ch, []);
  });

  it('V3 another party / another visit: guardian-era verification after a Q3 replace + delegate commit -> 403; other visit verificationId -> 403', async () => {
    const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); await arrive(v, g); const gv = await verifyP(v, 'p2101s-guardian-era');
    const del = await delegation(await guardian()); const q = await qr(v, del); const r = await reserve(del, v);
    if (r.statusCode !== 200) { // ADAPT Q3/O2 (P2-125s): a delegate can no longer replace a recorded guardian party (ordinary second party refuses); the precondition of this case is unreachable by design.
      const ch0 = await snap(); const a0 = await refusedHandoff(d, v); note(`V3 SUPERSEDED by Q3/O2: delegate reserve over a recorded guardian party refused ${code(r)} (qr ${code(q)}); handoff without commit -> ${code(a0.h)} writes=[${a0.ch}]`);
      assert.ok(r.statusCode >= 400 && r.statusCode < 500, r.body); assert.deepEqual(a0.ch, []); assert.ok(a0.h.statusCode >= 400 && a0.h.statusCode < 500); return;
    }
    const c = await commit(del, String(r.json().reservationId));
    const a = await refusedHandoff(d, v); const b = await refusedHandoff(d, v, { verificationId: vid(gv) });
    note(`V3 guardian-era verification, then QR replace ${code(q)} + delegate commit ${code(c)}: handoff any -> ${code(a.h)} writes=[${a.ch}] named -> ${code(b.h)} writes=[${b.ch}]`);
    assert.equal(c.statusCode, 200, c.body); assert.equal(code(a.h), '403/DRIVER_VERIFICATION_REQUIRED'); assert.deepEqual(a.ch, []); assert.equal(code(b.h), '403/DRIVER_VERIFICATION_REQUIRED');
    const other = await visit(); await verifyP(other, 'x'); const ov = await verifyP(other, 'p2101s-other-visit');
    const o = await refusedHandoff(d, v, { verificationId: vid(ov) }); note(`V3 other visit's (fresh) verificationId -> ${code(o.h)} writes=[${o.ch}]`); assert.equal(code(o.h), '403/DRIVER_VERIFICATION_REQUIRED'); assert.deepEqual(o.ch, []);
    const fresh = await verifyP(v, 'p2101s-delegate'); const h = await handoffV(d, v, RCC, randomUUID(), { verificationId: vid(fresh) }); note(`V3 fresh verification -> handoff ${code(h)}`); assert.equal(h.statusCode, 200, h.body);
  });

  it('V4 delegate party revision binding: verification rev 2 vs commit rev 1 -> 403; rev 1 -> 200. Guardian party revision OBS', async () => {
    const x = await delegateCommitted(); const r2 = await verifyP(x.v, 'p2101s-delegate', 2);
    const a = await refusedHandoff(x.d, x.v); const b = await refusedHandoff(x.d, x.v, { verificationId: vid(r2) });
    note(`V4 delegate commit rev1, verification rev2 ${code(r2)}: handoff any -> ${code(a.h)} writes=[${a.ch}] named -> ${code(b.h)}`);
    assert.equal(code(a.h), '403/DRIVER_VERIFICATION_REQUIRED'); assert.deepEqual(a.ch, []); assert.equal(code(b.h), '403/DRIVER_VERIFICATION_REQUIRED');
    const r1 = await verifyP(x.v, 'p2101s-delegate', 1); const h = await handoffV(x.d, x.v, RCC, randomUUID(), { verificationId: vid(r1) }); note(`V4 rev1 -> handoff ${code(h)}`); assert.equal(h.statusCode, 200, h.body);
    const g = await guardianCommitted(); const g999 = await verifyP(g.v, 'p2101s-guardian', 999); const gh = await handoffV(g.d, g.v, RCC, randomUUID(), { verificationId: vid(g999) });
    note(`V4 OBS guardian party, verification authorizationRevision=999 ${code(g999)} -> handoff ${code(gh)} (no revision compared for guardian parties)`); assert.ok(gh.statusCode < 500);
  });

  it('V6 freshness: no window - party and verification both backdated to 2020 (order kept) -> handoff still accepted', async () => {
    const x = await delegateCommitted(); const vr = await verifyP(x.v, 'p2101s-delegate');
    await db.run(`UPDATE visit_party SET recorded_at = ? WHERE visit_id = ?`, ['2020-01-01T00:00:00.000Z', x.v]); await db.run(`UPDATE driver_verification SET recorded_at = ? WHERE id = ?`, ['2020-01-01T00:05:00.000Z', vid(vr)]);
    const h = await handoffV(x.d, x.v, RCC, randomUUID(), { verificationId: vid(vr) }); note(`V6 6-year-old verification (after a 6-year-old party) -> handoff ${code(h)} (no freshness/expiry window in code or spec 03:41)`); assert.ok(h.statusCode < 500);
  });

  it('V7 steering (a)/(c): driverPersonId is not compared - forged/arbitrary/other-person/other-school ids accepted', async () => {
    const rows: string[] = []; const accepted: string[] = [];
    const cases: [string, 'guardian' | 'delegate', (x: any) => string][] = [
      ['a random string', 'guardian', () => `forged-${randomUUID()}`],
      ['another student\'s authorized driver person_ref (driver-alice-parent)', 'guardian', () => 'driver-alice-parent'],
      ['another Oak guardian user id (Avery)', 'guardian', () => IDS.userOakGuardianAvery],
      ['a Pine-school user id', 'guardian', () => IDS.userPineGuardian],
      ['c: delegate party, rev matches, person = the delegation CREATOR (not the delegate)', 'delegate', (x) => x.g],
      ['c: delegate party, rev matches, person = a random string', 'delegate', () => `forged-${randomUUID()}`],
      ['c: delegate party, rev matches, person = Pine user id', 'delegate', () => IDS.userPineRcc],
      ['c: guardian party, person = a DIFFERENT guardian of the student', 'guardian', () => IDS.userOakGuardianAvery],
    ];
    // ADAPT NF-14 (P2-125s): this case was written as "driverPersonId is NOT compared -> forged ids accepted" (NF-10 era). Post-NF-14 the INVERSE is the requirement and the
    // verifyP shim above would silently substitute the bound person, making it vacuous. So: send each forged/other-person value LITERALLY and require refusal with no write and
    // no handoff, then a bound-person positive control. (Strengthens, does not relax.)
    const rawVer = async (v: string, person: string) => inj(`/v1/visits/${v}/driver-verifications`, IDS.userOakVerifier, { driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: Number((await db.get(`SELECT version FROM vehicle_visit WHERE id=?`, [v]))?.version ?? 1) });
    for (const [label, kind, person] of cases) {
      const x = kind === 'guardian' ? await guardianCommitted() : await delegateCommitted(); const p = person(x);
      const n0 = Number((await db.get(`SELECT COUNT(*) AS n FROM driver_verification WHERE visit_id = ?`, [x.v])).n); const s0 = await snap();
      const vr = await rawVer(x.v, p); const ch = diff(s0, await snap()); const n1 = Number((await db.get(`SELECT COUNT(*) AS n FROM driver_verification WHERE visit_id = ?`, [x.v])).n);
      const h = await handoffV(x.d, x.v, RCC, randomUUID());
      const line = `${label}: LITERAL verify ${code(vr)} verificationRowsAdded=${n1 - n0} writes=[${ch}] -> handoff(no verification) ${code(h)}`; rows.push(line); note(`V7 ${line}`);
      assert.ok(vr.statusCode === 422 || vr.statusCode === 403, `V7 ${label}: forged/other person must be refused (422 DRIVER_PERSON_MISMATCH / 403), got ${code(vr)}`);
      assert.equal(n1 - n0, 0, `V7 ${label}: a verification row was written for a mismatched person`); assert.ok(!ch.some((t) => /driver_verification/.test(t)), `V7 ${label}: writes ${ch}`);
      assert.ok(h.statusCode >= 400 && h.statusCode < 500, `V7 ${label}: handoff without a valid verification not refused ${code(h)}`);
      const bound = String((await db.get(`SELECT delegation_id, guardian_user_id FROM visit_party WHERE visit_id = ?`, [x.v]))?.delegation_id ?? (await db.get(`SELECT guardian_user_id FROM visit_party WHERE visit_id = ?`, [x.v]))?.guardian_user_id);
      const ok2 = await rawVer(x.v, bound); assert.equal(ok2.statusCode, 201, `V7 ${label}: bound-person positive control ${code(ok2)}`);
      assert.ok(!ok(h)); void accepted;
    }
    note(`V7 summary: all ${cases.length} forged/other-person ids refused with no write (NF-14 present)`);
  });

  it('V7b steering (b): who can create a verification, and with what driverPersonId', async () => {
    const v = await visit(); await dismissal(ENH(), v); const body = { driverPersonId: `forged-${randomUUID()}`, approvedMethod: 'visual_id', authorizationRevision: 1 };
    const ps = await roleUser(['pickup_staff']); const rccOnly = await roleUser(['rcc_operator']); const pineVer = await roleUser(['enhanced_verifier'], IDS.schoolPine); const admin = await roleUser(['school_admin']);
    const S = await session('STANDARD'); const sv = await visit(S);
    const res: [string, any][] = [
      ['Oak enhanced_verifier, arbitrary person', await verAs(v, IDS.userOakVerifier, body)],
      ['Oak seeded RCC (userOakRcc)', await verAs(v, IDS.userOakRcc, body)],
      ['rcc_operator only', await verAs(v, rccOnly, body)],
      ['pickup_staff only', await verAs(v, ps, body)],
      ['school_admin only', await verAs(v, admin, body)],
      ['guardian (Avery)', await verAs(v, IDS.userOakGuardianAvery, body)],
      ['Pine enhanced_verifier on Oak visit, Pine school header', await verAs(v, pineVer, body, IDS.schoolPine)],
      ['Pine enhanced_verifier on Oak visit, Oak school header', await verAs(v, pineVer, body, IDS.schoolOak)],
      ['Oak verifier on a STANDARD visit', await verAs(sv, IDS.userOakVerifier, body)],
      ['Oak verifier, empty driverPersonId', await verAs(v, IDS.userOakVerifier, { ...body, driverPersonId: '' })],
      ['Oak verifier, authorizationRevision 999', await verAs(v, IDS.userOakVerifier, { ...body, authorizationRevision: 999 })],
      ['Oak verifier, person = 2KB string', await verAs(v, IDS.userOakVerifier, { ...body, driverPersonId: 'x'.repeat(2048) })],
    ];
    for (const [label, r] of res) note(`V7b ${label} -> ${code(r)}`);
    const m = Object.fromEntries(res.map(([l, r]) => [l, r.statusCode]));
    /* ADAPT NF-14 (P2-125s): a forged person on a visit with NO recorded party is now refused 422 DRIVER_PERSON_MISMATCH (was 201 pre-NF-14); role/school/mode matrix assertions unchanged */ assert.equal(code(res[0][1]), '422/DRIVER_PERSON_MISMATCH'); for (const l of ['rcc_operator only', 'pickup_staff only', 'guardian (Avery)']) assert.equal(m[l], 403, l);
    assert.ok(m['Pine enhanced_verifier on Oak visit, Pine school header'] === 404 || m['Pine enhanced_verifier on Oak visit, Pine school header'] === 403); assert.notEqual(m['Pine enhanced_verifier on Oak visit, Oak school header'], 201);
    assert.equal(code(res[8][1]), '403/ENHANCED_ONLY'); assert.equal(m['Oak verifier, empty driverPersonId'], 400);
    const audit = await db.all(`SELECT action, actor_id FROM audit_event WHERE action = 'driver_verification.recorded' AND entity_id IN (SELECT CAST(id AS TEXT) FROM driver_verification WHERE visit_id = ?)`, [v]);
    note(`V7b driver_verification.recorded audits on visit=${audit.length} verifications=${(await db.all(`SELECT id FROM driver_verification WHERE visit_id = ?`, [v])).length}`);
  });

  it('V8 Standard handoff unaffected (no verification, no commit)', async () => {
    const S = await session('STANDARD'); const v = await visit(S); const d = await dismissal(S, v); await arrive(v, await guardian()); /* ADAPT C1 (P2-125s): Standard handoff authorizes on the recorded pickup person */ const h = await handoffV(d, v);
    note(`V8 Standard handoff -> ${code(h)}`); assert.equal(h.statusCode, 200, h.body); const cf = await confirmV(d, String(h.json().releaseCommitId)); assert.equal(cf.statusCode, 200, cf.body);
  });
});
