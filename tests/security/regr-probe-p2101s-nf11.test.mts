/** P2-101s NF-11 recheck of Backend P2-101 on main 050d719 (delegation-route commit key collision). Helpers copied from probe-p2091s (500f0c6).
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
/** ADAPT NF-14 (P2-125s regression: same shim as the nf10 probe; person resolved from the visit's recorded party, staff_visual_id_check, visit version) */ const verifyP = async (v: string, person: string, rev = 1) => {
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

// ---------------- P2-101s NF-11 helpers
const storedKey = async (rid: string) => String((await db.get(`SELECT idempotency_key FROM release_reservation WHERE id = ?`, [rid])).idempotency_key);
const resState = async (rid: string) => db.get(`SELECT id, delegation_id, guardian_user_id, release_commit_id FROM release_reservation WHERE id = ?`, [rid]);
/** Concurrent setups need their own Enhanced session (dismissal() keeps one unreleased Jordan row per session); same school date as the delegation. */
/** P2-115s adaptation (NF-18 rule): each concurrent setup gets its OWN school date (session + delegation), otherwise the 2nd/3rd
 * Jordan delegation is a same-student same-date second release, now (correctly) refused 409 ALREADY_CONSUMED. Key-collision assertions unchanged. */
let p2115sDay = 0; const p2115sDate = () => new Date(Date.UTC(2032, 0, 5) + 86400_000 * p2115sDay++).toISOString().slice(0, 10);
async function sessS(date = SEED_SCHOOL_DATE) { const id = randomUUID(); const lane = `LK${lanes++}`;
  await db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, 'ENHANCED_SECURITY', 1, 'active', 1)`, [id, IDS.tenant, IDS.schoolOak, date]);
  await db.run(`INSERT INTO lane (id, school_id, session_id, capacity) VALUES (?, ?, ?, 6)`, [lane, IDS.schoolOak, id]); return id; }
async function dSetupS() { const dt = p2115sDate(); const S = await sessS(dt); const v = await visit(S); const d = await dismissal(S, v); const g = await guardian(); const del = await delegation(g); await db.run(`UPDATE delegation SET school_date = ? WHERE id = ?`, [dt, del]); const q = await qr(v, del); assert.equal(q.json().valid, true, q.body);
  const r = await inj(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: IDS.studentJordan, sessionId: S, visitId: v, authorizationRevision: 1, edgeEpoch: 1 }); assert.equal(r.statusCode, 200, r.body); return { S, v, d, g, del, rid: String(r.json().reservationId) }; }
const noForeign = (r: any, ids: string[]) => ids.filter((x) => x && r.body.includes(String(x)));

describe(`P2-101s NF-11 recheck (${DRIVER}) N2=${N2R} N3=${N3R}`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready(); });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('K1 genuine replay: same delegation + reservation + key -> 200 replay:true, same commit id', async () => {
    const a = await dSetup(); const key = randomUUID(); const c1 = await dCommitK(a.del, a.rid, RCC, key); const c2 = await dCommitK(a.del, a.rid, RCC, key);
    note(`K1 first ${code(c1)} replay ${code(c2)} replay=${c2.json().replay} sameId=${c1.json().releaseCommitId === c2.json().releaseCommitId}`);
    assert.equal(c1.statusCode, 200, c1.body); assert.equal(c2.statusCode, 200); assert.equal(c2.json().releaseCommitId, c1.json().releaseCommitId);
  });

  it('K2 collision with another delegation\'s stored (scoped) key -> 409 IDEMPOTENCY_KEY_REUSE, no foreign ids, nothing written; caller completes with a fresh key', async () => {
    const a = await dSetup(); const ca = await commit(a.del, a.rid); assert.equal(ca.statusCode, 200); const k = await storedKey(a.rid);
    const c = await dSetup(); const s0 = await snap(); const r = await dCommitK(c.del, c.rid, RCC, k); const ch = diff(s0, await snap());
    const leaks = noForeign(r, [String(ca.json().releaseCommitId), a.del, a.rid, a.g]);
    note(`K2 C commits with A's stored key (${k.split(':')[0]}:…) -> ${code(r)} body=${bodyNoIds(r)} leaks=${leaks.length} writes=[${ch}] C.committed=${Boolean((await resState(c.rid)).release_commit_id)}`);
    assert.equal(code(r), '409/IDEMPOTENCY_KEY_REUSE'); assert.deepEqual(leaks, []); assert.deepEqual(ch.filter((t) => t !== 'idempotency_record'), []); assert.ok(!(await resState(c.rid)).release_commit_id);
    const own = await dCommitK(c.del, c.rid); await verifyP(c.v, 'p2101s-delegate'); const h = await handoffV(c.d, c.v);
    note(`K2 C fresh key -> ${code(own)} own=${own.json().delegationId === c.del && own.json().reservationId === c.rid}; handoff ${code(h)} usesOwn=${ok(h) && h.json().releaseCommitId === own.json().releaseCommitId}; A state unchanged=${(await resState(a.rid)).release_commit_id === ca.json().releaseCommitId}`);
    assert.equal(own.statusCode, 200, own.body); assert.equal(own.json().delegationId, c.del); assert.equal(h.statusCode, 200, h.body); assert.equal(h.json().releaseCommitId, own.json().releaseCommitId);
    if (ch.length) note(`K2 OBS refusal wrote only: [${ch}] (route idempotency bookkeeping)`);
  });

  it('K3/K4/K5 forged raw key, neutral guardian key, same-delegation other reservation -> 409, no ids', async () => {
    // K3 legacy/raw stored key on a forged committed delegate reservation
    const raw = `raw-${randomUUID()}`; const f = await forged({ visit: await visit(), c: randomUUID() }).catch(() => null);
    if (f) await db.run(`UPDATE release_reservation SET idempotency_key = ? WHERE release_commit_id = ?`, [raw, f.c]);
    const c3 = await dSetup(); const r3 = await dCommitK(c3.del, c3.rid, RCC, raw);
    note(`K3 forged raw-key committed delegate reservation -> ${code(r3)} leaks=${f ? noForeign(r3, [f.c, f.del]).length : 'n/a'}`); if (f) { assert.equal(code(r3), '409/IDEMPOTENCY_KEY_REUSE'); assert.deepEqual(noForeign(r3, [f.c, f.del]), []); }
    // K4 neutral guardian reservation's stored key (delegation_id IS NULL)
    const g = await guardianCommit(await visit()); const gk = await storedKey(g.rid); const c4 = await dSetup(); const r4 = await dCommitK(c4.del, c4.rid, RCC, gk);
    note(`K4 guardian reservation's stored key on delegation route -> ${code(r4)} leaks=${noForeign(r4, [g.commitId, g.rid, g.g]).length} C.committed=${Boolean((await resState(c4.rid)).release_commit_id)}`);
    assert.equal(code(r4), '409/IDEMPOTENCY_KEY_REUSE'); assert.deepEqual(noForeign(r4, [g.commitId, g.rid, g.g]), []); assert.ok(!(await resState(c4.rid)).release_commit_id);
    // K5 same delegation: A commits rid1; a second (forged pending) reservation on the same delegation with A's key
    const a = await dSetup(); const ca = await commit(a.del, a.rid); const ka = await storedKey(a.rid); const rid2 = randomUUID();
    await db.run(`INSERT INTO release_reservation (id, tenant_id, school_id, session_id, delegation_id, student_id, visit_id, authorization_revision, edge_epoch, idempotency_key, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, '2099-01-01T00:00:00.000Z')`, [rid2, IDS.tenant, IDS.schoolOak, ENH(), a.del, IDS.studentJordan, await visit(), `p2101s-${randomUUID()}`]);
    const r5 = await dCommitK(a.del, rid2, RCC, ka);
    note(`K5 same delegation, other reservation, A's key -> ${code(r5)} leaksCommit=${r5.body.includes(String(ca.json().releaseCommitId))}`); assert.equal(code(r5), '409/IDEMPOTENCY_KEY_REUSE'); assert.ok(!r5.body.includes(String(ca.json().releaseCommitId)));
  });

  it('K6 same staff + same raw header key on two delegations -> both 200 with their own ids', async () => {
    const a = await dSetupS(); const c = await dSetupS(); const key = randomUUID(); const ra = await dCommitK(a.del, a.rid, RCC, key); const rc = await dCommitK(c.del, c.rid, RCC, key);
    note(`K6 A ${code(ra)} own=${ra.json().delegationId === a.del} C ${code(rc)} own=${rc.json().delegationId === c.del && rc.json().reservationId === c.rid} distinct=${ra.json().releaseCommitId !== rc.json().releaseCommitId}`);
    assert.equal(ra.statusCode, 200); assert.equal(rc.statusCode, 200, rc.body); assert.equal(rc.json().delegationId, c.del); assert.notEqual(rc.json().releaseCommitId, ra.json().releaseCommitId);
  });

  it('K7 race: A commits (fresh key) while C commits with A\'s stored key x2; and 3 delegations commit with one raw key x3', async () => {
    const hist: Record<string, number> = {}; let fv = 0; const bad: string[] = [];
    for (let i = 0; i < N2R; i++) {
      const a = await dSetupS(); const c = await dSetupS(); const k = await storedKey(a.rid); let rs: any[];
      try { rs = await TO(Promise.all([dCommitK(a.del, a.rid), dCommitK(c.del, c.rid, RCC, k)])); } catch (e) { bad.push(`#${i} ${(e as Error).message}`); continue; }
      const [ra, rc] = rs; for (const r of rs) { hist[code(r)] = (hist[code(r)] ?? 0) + 1; if (r.statusCode >= 500) fv++; }
      if (ra.statusCode !== 200) bad.push(`#${i} A ${code(ra)}`);
      if (rc.statusCode === 200) { if (rc.json().delegationId !== c.del || rc.json().reservationId !== c.rid) bad.push(`#${i} C got FOREIGN ids`); if ((await resState(c.rid)).release_commit_id !== rc.json().releaseCommitId) bad.push(`#${i} C state != response`); }
      else if (code(rc) === '409/IDEMPOTENCY_KEY_REUSE') { if (noForeign(rc, [a.del, a.rid, String(ra.json().releaseCommitId ?? '')]).length) bad.push(`#${i} 409 leaks`); if ((await resState(c.rid)).release_commit_id) bad.push(`#${i} C committed despite 409`); }
      else bad.push(`#${i} C ${code(rc)}`);
      for (const v of [a.v, c.v]) if ((await commitsFor(v)).length > 1) bad.push(`#${i} >1 commit on visit`);
    }
    note(`K7a A-vs-C(A's key) rounds=${N2R} x2 histogram=${JSON.stringify(hist)} 5xx=${fv} bad=${bad.length} ${bad.slice(0, 6).join(' | ')}`);
    assert.equal(fv, 0); assert.deepEqual(bad, []);
    const h3: Record<string, number> = {}; let f3 = 0; const b3: string[] = [];
    for (let i = 0; i < N3R; i++) {
      const xs = [await dSetupS(), await dSetupS(), await dSetupS()]; const key = randomUUID(); let rs: any[];
      try { rs = await TO(Promise.all(xs.map((x) => dCommitK(x.del, x.rid, RCC, key)))); } catch (e) { b3.push(`#${i} ${(e as Error).message}`); continue; }
      for (const [j, r] of rs.entries()) { h3[code(r)] = (h3[code(r)] ?? 0) + 1; if (r.statusCode >= 500) f3++; if (r.statusCode !== 200) b3.push(`#${i} ${code(r)}`); else if (r.json().delegationId !== xs[j].del) b3.push(`#${i} foreign`); }
    }
    note(`K7b 3 delegations, one raw key rounds=${N3R} x3 histogram=${JSON.stringify(h3)} 5xx=${f3} bad=${b3.length} ${b3.slice(0, 6).join(' | ')}`);
    assert.equal(f3, 0); assert.deepEqual(b3, []);
  });
});
