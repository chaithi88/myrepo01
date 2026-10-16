/** P2-088s4 round-3 recheck of Backend 3487425: NF-5 delegation route (S7 strict) + NF-8 same-key concurrent reserves. Helpers copied from probe-p2088s2.
 * release probe. Synthetic/local only, not product code. PROBE_DRIVER=sqljs|pglite|pg (pg = throwaway TCP via probe-db). */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2088s4/services/cloud-api';
const { seedSyntheticFixture, SEED_SCHOOL_DATE } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('./probe-db.mts');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const ROUNDS = Number(process.env.PROBE_ROUNDS ?? (DRIVER === 'pg' ? 8 : 3));
const gid = () => randomUUID();
const LEAK = /synthetic-p2088s|restriction|restricted|custody/i;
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
const isIso = (x: unknown) => typeof x === 'string' && ISO.test(x) && new Date(x).toISOString() === (x.includes('.') ? x : x.replace('Z', '.000Z'));
const NR = Number(process.env.PROBE_NR ?? (DRIVER === 'pg' ? 24 : 4));

describe(`P2-088s4 recheck (${DRIVER}) NR=${NR}`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready();});
  after(async () => { await app?.close(); await db?.close(); await probeDrop();});

  it('T0 guard: pg probe is on a throwaway port', async () => {
    if (DRIVER === 'pg') { const p = await db.get(`SELECT inet_server_port() AS p, current_database() AS d`); note(`T0 server port=${p.p} db=${p.d}`); assert.notEqual(Number(p.p), 5432); assert.ok(!/rideguard_cloud/.test(p.d)); }
});

  it('S7 NF-5 delegation route: key scoped to actor/student/visit; replay; reuse; cross-school', async () => {
    const K = randomUUID(); const a = await dReady();
    const r1 = await dReserveK(a.del, a.v, RCC, K); assert.equal(r1.statusCode, 200, r1.body); const rid1 = String(r1.json().reservationId);
    note(`S7 first reserve -> ${code(r1)} replay=${r1.json().replay}`);
    const rp = await dReserveK(a.del, a.v, RCC, K); note(`S7 same actor/key/body -> ${code(rp)} replay=${rp.json().replay} sameId=${rp.json().reservationId === rid1}`);
    assert.equal(rp.statusCode, 200); assert.equal(rp.json().replay, true); assert.equal(rp.json().reservationId, rid1);
    note(`S7 expiresAt first=${r1.json().expiresAt} replay=${rp.json().expiresAt} iso=${isIso(r1.json().expiresAt)} identical=${rp.json().expiresAt === r1.json().expiresAt}`);
    assert.ok(isIso(r1.json().expiresAt)); assert.equal(rp.json().expiresAt, r1.json().expiresAt);
    const rb = await dReserveK(a.del, a.v, RCC, K, IDS.schoolOak, { edgeEpoch: 2 }); note(`S7 same actor/key, different body -> ${code(rb)} leaksRid=${rb.body.includes(rid1)}`);
    assert.equal(code(rb), '409/IDEMPOTENCY_KEY_REUSE'); assert.ok(!rb.body.includes(rid1));
    const staff2 = await roleUser(['pickup_staff']); const b = await dReady();
    const r2 = await dReserveK(b.del, b.v, staff2, K); const n2 = await resN(b.v);
    note(`S7 other staff, same key, other delegation/visit -> ${code(r2)} replay=${r2.json().replay} returnsFirstReservation=${r2.body.includes(rid1)} returnedDelegation=${r2.json().delegationId === a.del ? 'FIRST' : r2.json().delegationId === b.del ? 'own' : '-'} reservationsForVisit2=${n2}`);
    assert.ok(!r2.body.includes(rid1)); assert.notEqual(r2.json().replay, true); assert.equal(r2.statusCode, 200); assert.equal(r2.json().delegationId, b.del); assert.equal(n2, 1);
    const c = await dReady();
    const r3 = await dReserveK(c.del, c.v, RCC, K); note(`S7 same actor+key, other delegation/visit -> ${code(r3)} replay=${r3.json().replay} leaksRid=${r3.body.includes(rid1)}`);
    assert.ok(!r3.body.includes(rid1)); assert.notEqual(r3.json().replay, true);
    const r4 = await dReserveK(a.del, a.v, staff2, K); note(`S7 other staff, same key, SAME delegation/visit -> ${code(r4)} replay=${r4.json().replay} leaksRid=${r4.body.includes(rid1)}`);
    assert.ok(!r4.body.includes(rid1)); assert.notEqual(r4.json().replay, true); assert.ok(r4.statusCode < 500);
    const rx = await dReserveK(a.del, a.v, IDS.userPineRcc, K, IDS.schoolPine); note(`S7 pine rcc, pine header, same key/target -> ${code(rx)} leaksRid=${rx.body.includes(rid1)}`);
    assert.ok(rx.statusCode >= 400 && rx.statusCode < 500); assert.ok(!rx.body.includes(rid1));
    const rxo = await dReserveK(a.del, a.v, IDS.userPineRcc, K, IDS.schoolOak); note(`S7 pine rcc, oak header, same key -> ${code(rxo)} leaksRid=${rxo.body.includes(rid1)}`);
    assert.ok(rxo.statusCode >= 400 && rxo.statusCode < 500); assert.ok(!rxo.body.includes(rid1));
    const stored = (await db.get(`SELECT idempotency_key FROM release_reservation WHERE id = ?`, [rid1])).idempotency_key;
    note(`S7 stored key namespaced=${String(stored).startsWith('p2088d:')} containsActor=${String(stored).includes(RCC)} rawOnly=${stored === K}`);
    assert.notEqual(stored, K);
});

  const nf8 = async (label: string, ready: () => Promise<any>, fire: (x: any, key: string, i: number) => Promise<any>, k: number, sameBody: boolean) => {
    const bad: string[] = []; const hist: Record<string, number> = {}; let five = 0, allReplay = 0, nonIso = 0, expDiff = 0;
    for (let i = 0; i < NR; i++) {
      const x = await ready(); const K = randomUUID();
      let rs: any[]; try { rs = await TO(Promise.all(Array.from({ length: k }, (_, j) => fire(x, K, j)))); } catch (e) { bad.push(`#${i} ${(e as Error).message}`); continue; }
      const nres = await resN(x.v); const nidem = await idemN(K);
      const codes = rs.map((r) => `${code(r)}${r.statusCode === 200 && r.json().replay ? '+replay' : ''}`);
      for (const c of codes) hist[c] = (hist[c] ?? 0) + 1; five += rs.filter((r) => r.statusCode >= 500).length;
      const fresh = rs.filter((r) => r.statusCode === 200 && r.json().replay !== true);
      const ids = new Set(rs.filter((r) => r.statusCode === 200).map((r) => r.json().reservationId));
      // Coordinator criterion: every response is 200 (same id; replay:true for non-creators) or 409; same-body losers must be replay:true or 409 IDEMPOTENCY_KEY_REUSE.
      // Observation (not a fail): on pg the creator itself may also see replay:true when the loser stored the idempotency record first.
      if (fresh.length === 0) allReplay++;
      const losersOk = rs.every((r) => r.statusCode === 200 || (sameBody ? code(r) === '409/IDEMPOTENCY_KEY_REUSE' : r.statusCode === 409));
      const ok200 = rs.filter((r) => r.statusCode === 200); const exps = new Set(ok200.map((r) => r.json().expiresAt)); if (!ok200.every((r) => isIso(r.json().expiresAt))) nonIso++; if (exps.size > 1) expDiff++;
      const ok = exps.size === 1 && ok200.every((r) => isIso(r.json().expiresAt)) && fresh.length <= 1 && ids.size === 1 && losersOk && nres === 1 && nidem === 1;
      if (!ok) bad.push(`#${i} ${codes.join(',')} fresh=${fresh.length} ids=${ids.size} res=${nres} idem=${nidem}`);
    }
    note(`${label} rounds=${NR} x${k} histogram=${JSON.stringify(hist)} 5xx=${five} creatorAlsoReplayRounds=${allReplay} nonIsoRounds=${nonIso} expiresAtMismatchRounds=${expDiff} bad=${bad.length} ${bad.join(' | ')}`);
    assert.equal(five, 0); assert.deepEqual(bad, []);
  };
  it('S8 guardian route sequential replay: replay:true, same id, ISO expiresAt identical; diff body 409', async () => {
    const x = await gReady(); const K = randomUUID(); const b = { sessionId: ENH(), authorizationRevision: 1, edgeEpoch: 1 };
    const r1 = await gReserve(x.v, IDS.studentJordan, RCC, b, IDS.schoolOak, K); assert.equal(r1.statusCode, 200, r1.body);
    const r2 = await gReserve(x.v, IDS.studentJordan, RCC, b, IDS.schoolOak, K); const r3 = await gReserve(x.v, IDS.studentJordan, RCC, { ...b, edgeEpoch: 2 }, IDS.schoolOak, K);
    note(`S8 first=${code(r1)} exp=${r1.json().expiresAt} replay=${code(r2)} replayFlag=${r2.json().replay} sameId=${r2.json().reservationId === r1.json().reservationId} exp=${r2.json().expiresAt} identical=${r2.json().expiresAt === r1.json().expiresAt} diffBody=${code(r3)}`);
    assert.ok(isIso(r1.json().expiresAt)); assert.equal(r2.json().replay, true); assert.equal(r2.json().reservationId, r1.json().reservationId); assert.equal(r2.json().expiresAt, r1.json().expiresAt); assert.equal(code(r3), '409/IDEMPOTENCY_KEY_REUSE');
  });
  it('N1 NF-8 neutral/guardian route same-actor same-key x2', () => nf8('N1 neutral x2', gReady, (x, K) => gReserve(x.v, IDS.studentJordan, RCC, { sessionId: ENH(), authorizationRevision: 1, edgeEpoch: 1 }, IDS.schoolOak, K), 2, true));
  it('N2 NF-8 neutral/guardian route x3', () => nf8('N2 neutral x3', gReady, (x, K) => gReserve(x.v, IDS.studentJordan, RCC, { sessionId: ENH(), authorizationRevision: 1, edgeEpoch: 1 }, IDS.schoolOak, K), 3, true));
  it('N3 NF-8 delegation route same-actor same-key x2', () => nf8('N3 delegation x2', dReady, (x, K) => dReserveK(x.del, x.v, RCC, K), 2, true));
  it('N4 NF-8 delegation route x3', () => nf8('N4 delegation x3', dReady, (x, K) => dReserveK(x.del, x.v, RCC, K), 3, true));
  it('N5 NF-8 neutral same key DIFFERENT body x2 (one 200, other 409 reuse)', () => nf8('N5 neutral diffbody x2', gReady, (x, K, j) => gReserve(x.v, IDS.studentJordan, RCC, { sessionId: ENH(), authorizationRevision: 1, edgeEpoch: 1 + j }, IDS.schoolOak, K), 2, false));
  it('N6 NF-8 delegation same key DIFFERENT body x2', () => nf8('N6 delegation diffbody x2', dReady, (x, K, j) => dReserveK(x.del, x.v, RCC, K, IDS.schoolOak, { edgeEpoch: 1 + j }), 2, false));
  it('N8 NF-8 delegation same key, different body via extra field x2', () => nf8('N8 delegation diffbody-extra x2', dReady, (x, K, j) => dReserveK(x.del, x.v, RCC, K, IDS.schoolOak, { clientNote: `p2088s4-${j}` }), 2, false));
});
