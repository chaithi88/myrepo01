/** P2-091s independent security assessment of main 1fe6030: gaps after P2-079s..P2-088s4. Helpers copied from probe-p2088s4.
 * Synthetic/local only, not product code. PROBE_DRIVER=sqljs|pglite|pg (pg = throwaway TCP 127.0.0.1:55880 via probe-db). */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2111s/services/cloud-api';
const { seedSyntheticFixture, SEED_SCHOOL_DATE } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('./probe-db.mts');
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
const verifyP = (v: string, person: string, rev = 1) => inj(`/v1/visits/${v}/driver-verifications`, IDS.userOakVerifier, { driverPersonId: person, approvedMethod: 'visual_id', authorizationRevision: rev });
const dCommitK = (del: string, rid: string, actor = RCC, key = randomUUID()) => app.inject({ method: 'POST', url: `/v1/delegations/${del}/commit-consumption`, headers: authHeaders(actor, IDS.schoolOak, key), payload: { reservationId: rid } });
const ok = (r: any) => r.statusCode === 200;
const five = (rs: any[]) => rs.filter((r) => r && r.statusCode >= 500).length;
const HIST_TABLES = ['release_reservation', 'audit_event', 'delegation', 'visit_party', 'driver_verification', 'idempotency_record', 'qr_presentation'];
async function histSnap() { const o: Record<string, string> = {}; for (const t of HIST_TABLES) o[t] = JSON.stringify(await db.all(`SELECT * FROM ${t} ORDER BY 1`)); return o; }
async function rowCounts() { const o: Record<string, number> = {}; for (const t of HIST_TABLES) o[t] = Number((await db.get(`SELECT COUNT(*) AS n FROM ${t}`)).n); return o; }

type Ctx = { v: string; d: string; g: string; del: string | null };
const MUT: Record<string, (c: Ctx) => Promise<void>> = {
  restricted: async (c) => { await mutate.restricted(c.g); },
  expired: async (c) => { await mutate.expired(c.g); },
  unlinked: async (c) => { await mutate.unlinked(c.g); },
  disassociated: async (c) => { await db.run(`INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, prior_vehicle_id, prior_family_id, visit_version) VALUES (?, ?, ?, ?, ?, 'p2091s-synthetic', NULL, NULL, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, ENH(), c.v]); },
  visitLinkRemoved: async (c) => { await db.run(`DELETE FROM visit_student WHERE visit_id = ? AND student_id = ?`, [c.v, IDS.studentJordan]); },
  held: async (c) => { const h = await hold(c.d); assert.equal(h.statusCode, 200, h.body); },
  delegationRevoked: async (c) => { await db.run(`UPDATE delegation SET state = 'revoked' WHERE id = ?`, [c.del]); },
};
/** One Enhanced flow (guardian or delegate party) with a state change injected just before `stage`. */
async function flow(path: 'guardian' | 'delegate', mut: string, stage: 'reserve' | 'commit' | 'handoff') {
  const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); let del: string | null = null;
  if (path === 'guardian') { const a = await arrive(v, g); assert.equal(a.statusCode, 200, a.body); }
  else { del = await delegation(g); const q = await qr(v, del); assert.equal(q.json().valid, true, q.body); }
  // P2-101s port: verification moved after the party is recorded (NF-10: pre-party verifications no longer count).
  const vr = await verifyP(v, 'p2091s-person'); assert.equal(vr.statusCode, 201, vr.body);
  const c: Ctx = { v, d, g, del }; const steps: string[] = []; let refusedAt = 'none'; let writesOnRefusal: string[] = []; let fives = 0;
  const step = async (name: string, fn: () => Promise<any>) => {
    if (stage === name) await MUT[mut](c);
    const b = await snap(); const r = await fn(); const ch = diff(b, await snap());
    steps.push(`${name}=${code(r)}`); if (r.statusCode >= 500) fives++;
    if (r.statusCode !== 200) { refusedAt = name; writesOnRefusal = ch; }
    return r;
  };
  let rid = '';
  const r = await step('reserve', () => (path === 'guardian' ? gReserve(v) : reserve(del!, v)));
  if (ok(r)) { rid = String(r.json().reservationId);
    const cm = await step('commit', () => (path === 'guardian' ? gCommit(rid) : commit(del!, rid)));
    if (ok(cm)) await step('handoff', () => handoffV(d, v)); }
  const line = `A1 ${path} ${mut}@${stage}: ${steps.join(' ')} refusedAt=${refusedAt} writesOnRefusal=[${writesOnRefusal}]`;
  return { line, refusedAt, writesOnRefusal, fives, handoffOk: steps.includes('handoff=200/ok') };
}

describe(`P2-091s assessment (${DRIVER}) N2=${N2R} N3=${N3R}`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready(); });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('T0 guard: pg probe is on a throwaway port', async () => {
    if (DRIVER === 'pg') { const p = await db.get(`SELECT inet_server_port() AS p, current_database() AS d`); note(`T0 server port=${p.p} db=${p.d}`); assert.notEqual(Number(p.p), 5432); assert.ok(!/rideguard_cloud/.test(p.d)); }
  });

  it('A1 item 5: state change before EACH of reserve/commit/handoff, guardian + delegate paths', async () => {
    const bad: string[] = []; let n = 0; let fivesAll = 0; const holdObs: string[] = [];
    for (const path of ['guardian', 'delegate'] as const) for (const mut of Object.keys(MUT)) for (const stage of ['reserve', 'commit', 'handoff'] as const) {
      if (mut === 'delegationRevoked' && path === 'guardian') continue;
      const x = await flow(path, mut, stage); n++; fivesAll += x.fives; note(x.line);
      if (x.handoffOk) bad.push(`${path} ${mut}@${stage} HANDOFF SUCCEEDED`);
      if (x.writesOnRefusal.length) bad.push(`${path} ${mut}@${stage} refusal wrote [${x.writesOnRefusal}]`);
      if (mut === 'held') { holdObs.push(`${path}:${stage}->refusedAt=${x.refusedAt}`); continue; } // holds are handoff-level (state machine)
      if (x.refusedAt !== stage) bad.push(`${path} ${mut}@${stage} refused at ${x.refusedAt} (expected the step itself)`);
    }
    note(`A1 summary flows=${n} 5xx=${fivesAll} bad=${bad.length} heldObservation=[${holdObs.join(', ')}] ${bad.join(' | ')}`);
    assert.equal(fivesAll, 0); assert.deepEqual(bad, []);
  });

  it('A1b missing driver verification blocks Enhanced handoff (guardian + delegate), refusal writes nothing', async () => {
    for (const path of ['guardian', 'delegate'] as const) {
      const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); let rid: string; let c: any;
      if (path === 'guardian') { await arrive(v, g); const r = await gReserve(v); rid = String(r.json().reservationId); c = await gCommit(rid); }
      else { const del = await delegation(g); await qr(v, del); const r = await reserve(del, v); rid = String(r.json().reservationId); c = await commit(del, rid); }
      assert.equal(c.statusCode, 200, c.body);
      await refused(`A1b ${path} handoff without verification`, () => handoffV(d, v), '403/DRIVER_VERIFICATION_REQUIRED');
    }
  });

  it('A2 item 6 NF-2: restriction after commit blocks handoff; history preserved (no rows deleted/rewritten); lifting it restores (D9 no auto-void)', async () => {
    for (const path of ['guardian', 'delegate'] as const) {
      const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); let del: string | null = null; let rid: string; let c: any;
      if (path === 'guardian') { await arrive(v, g); const r = await gReserve(v); rid = String(r.json().reservationId); c = await gCommit(rid); }
      else { del = await delegation(g); await qr(v, del); const r = await reserve(del, v); rid = String(r.json().reservationId); c = await commit(del, rid); }
      await verifyP(v, 'p2091s-person'); // P2-101s port: after the party (NF-10)
      assert.equal(c.statusCode, 200, c.body);
      const before1 = await histSnap(); const cnt1 = await rowCounts(); const ra1 = await relAudits(rid);
      await mutate.restricted(g);
      const h = await handoffV(d, v); const after1 = await histSnap(); const cnt2 = await rowCounts(); const ra2 = await relAudits(rid);
      const changed = diff(before1, after1);
      const resRow = await db.get(`SELECT release_commit_id, delegation_id, guardian_user_id FROM release_reservation WHERE id = ?`, [rid]);
      const delRow = del ? await db.get(`SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`, [del]) : null;
      note(`A2 ${path} handoff after restriction -> ${code(h)} leak=${LEAK.test(h.body)} historyTablesChanged=[${changed}] counts before=${JSON.stringify(cnt1)} after=${JSON.stringify(cnt2)} reservationAudits=${JSON.stringify(ra2)} commitKept=${String(resRow.release_commit_id) === String(c.json().releaseCommitId)} delegation=${JSON.stringify(delRow)} dismissalState=${await dState(d)}`);
      assert.equal(code(h), '403/AUTHORIZATION_INVALID'); assert.ok(!LEAK.test(h.body)); assert.deepEqual(changed, []); assert.deepEqual(cnt1, cnt2); assert.deepEqual(ra1, ra2);
      assert.equal(String(resRow.release_commit_id), String(c.json().releaseCommitId)); assert.equal(await dState(d), 'ready_for_pickup');
      if (delRow) { assert.equal(delRow.state, 'consumed'); }
      await db.run(`UPDATE guardian_student_relationship SET restriction_ref = NULL WHERE guardian_user_id = ?`, [g]);
      const h2 = await handoffV(d, v); note(`A2 ${path} handoff after restriction lifted (D9: commit kept) -> ${code(h2)} commitMatches=${ok(h2) && h2.json().releaseCommitId === c.json().releaseCommitId}`);
      assert.equal(h2.statusCode, 200, h2.body);
    }
  });

  it('A3 OBS restriction after authorize_release (handoff), before confirm-physical-handoff', async () => {
    for (const path of ['guardian', 'delegate'] as const) {
      const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); let c: any;
      if (path === 'guardian') { await arrive(v, g); const r = await gReserve(v); c = await gCommit(String(r.json().reservationId)); }
      else { const del = await delegation(g); await qr(v, del); const r = await reserve(del, v); c = await commit(del, String(r.json().reservationId)); }
      await verifyP(v, 'p2091s-person'); // P2-101s port: after the party (NF-10)
      const h = await handoffV(d, v); assert.equal(h.statusCode, 200, h.body);
      await mutate.restricted(g);
      const cf = await confirmV(d, String(h.json().releaseCommitId));
      note(`A3 OBS ${path} restriction between authorize_release and confirm-physical-handoff -> confirm ${code(cf)} state=${await dState(d)}`);
      assert.ok(cf.statusCode < 500); void c;
    }
  });

  it('A4 OBS verification context binding (spec 03:41 / INV-04): any verification row on the visit satisfies handoff?', async () => {
    { const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); await arrive(v, g);
      const vr = await verifyP(v, 'p2091s-unrelated-person', 999); const r = await gReserve(v); const c = await gCommit(String(r.json().reservationId)); assert.equal(c.statusCode, 200, c.body);
      const h = await handoffV(d, v); note(`A4a OBS verification(person=unrelated, authorizationRevision=999; reservation rev=${r.json().authorizationRevision ?? '-'}) recorded=${code(vr)} -> handoff ${code(h)} (P2-101s: guardian path compares no revision and no person; see NF-14 (id per Coordinator allocation))`); assert.ok(h.statusCode < 500); }
    { const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); await arrive(v, g);
      const vr = await verifyP(v, 'p2091s-guardian-person'); const verId = String(vr.json().verificationId);
      const g2 = await guardian(); const del = await delegation(g2); const q = await qr(v, del);
      const party = await db.all(`SELECT CASE WHEN delegation_id IS NOT NULL THEN 'delegate' ELSE 'guardian' END AS party_type FROM visit_party WHERE visit_id = ?`, [v]);
      const r = await reserve(del, v); const c = ok(r) ? await commit(del, String(r.json().reservationId)) : r;
      const h = await handoffV(d, v, RCC, randomUUID(), { verificationId: verId });
      note(`A4b OBS guardian arrived+verified first; delegate QR -> valid=${q.json().valid}; visit_party now=${JSON.stringify(party.map((p: any) => p.party_type))}; delegate reserve=${code(r)} commit=${code(c)}; handoff with the guardian-era verificationId -> ${code(h)}`);
      assert.ok(h.statusCode < 500); assert.equal(code(h), '403/DRIVER_VERIFICATION_REQUIRED'); /* P2-101s port: NF-10 approved expectation */ }
    { const v = await visit(); const d = await dismissal(ENH(), v); const vr = await verifyP(v, 'p2091s-early'); const g = await guardian(); await arrive(v, g);
      const r = await gReserve(v); const c = await gCommit(String(r.json().reservationId)); const h = await handoffV(d, v);
      note(`A4c OBS verification recorded before any party arrived (${code(vr)}) -> commit ${code(c)} handoff ${code(h)}`); assert.ok(h.statusCode < 500); assert.equal(code(h), '403/DRIVER_VERIFICATION_REQUIRED'); /* P2-101s port: NF-10 */ }
  });

  it('A5 OBS/NF-1 two visits, one student: delegate commit on a visit that is not the dismissal visit', async () => {
    const v1 = await visit(); const d = await dismissal(ENH(), v1); const g = await guardian(); await arrive(v1, g); await verifyP(v1, 'p2091s-person');
    const v2 = await visit(); await verifyP(v2, 'p2091s-person2'); const gc = await guardian(); const del = await delegation(gc);
    const q = await qr(v2, del); const dr = await reserve(del, v2); const dc = ok(dr) ? await commit(del, String(dr.json().reservationId)) : dr;
    const gr = await gReserve(v1); const gcm = ok(gr) ? await gCommit(String(gr.json().reservationId)) : gr;
    const hv2 = await handoffV(d, v2); const hv1 = await handoffV(d, v1);
    const delRow = await db.get(`SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`, [del]);
    const handoffs = Number((await db.get(`SELECT COUNT(*) AS n FROM student_dismissal WHERE session_id = ? AND student_id = ? AND state IN ('release_authorized','handed_over')`, [ENH(), IDS.studentJordan])).n);
    note(`A5 OBS dismissal bound to v1; delegate on v2: qr=${q.json().valid} reserve=${code(dr)} commit=${code(dc)}; guardian on v1 reserve=${code(gr)} commit=${code(gcm)}; handoff(v2)=${code(hv2)} handoff(v1)=${code(hv1)}; delegation=${JSON.stringify(delRow)}; authorizedOrHandedForStudentInSession=${handoffs}`);
    assert.ok(handoffs <= 1); assert.notEqual(hv2.statusCode, 200); assert.equal(five([q, dr, dc, gr, gcm, hv1, hv2]), 0);
  });

  it('A6 item 3: XOR via UPDATE + census of API-created rows', async () => {
    const x = await guardianCommit(await visit()); const y = await realCommit(await visit());
    const tryU = async (sql: string, args: unknown[]) => db.run(sql, args).then(() => 'UPDATED', () => 'REJECTED');
    const u1 = await tryU(`UPDATE release_reservation SET delegation_id = ? WHERE id = ?`, [y.del, x.rid]);
    const u2 = await tryU(`UPDATE release_reservation SET guardian_user_id = ? WHERE id = ?`, [x.g, y.rid]);
    const u3 = await tryU(`UPDATE release_reservation SET delegation_id = NULL WHERE id = ?`, [y.rid]);
    const u4 = await tryU(`UPDATE release_reservation SET guardian_user_id = NULL WHERE id = ?`, [x.rid]);
    const census = await db.get(`SELECT COUNT(*) AS total, SUM(CASE WHEN (delegation_id IS NULL) = (guardian_user_id IS NULL) THEN 1 ELSE 0 END) AS bad FROM release_reservation`);
    note(`A6 UPDATE guardian row +delegation=${u1} delegate row +guardian=${u2} delegate row delegation->NULL=${u3} guardian row guardian->NULL=${u4}; census total=${census.total} violating=${census.bad ?? 0}`);
    for (const u of [u1, u2, u3, u4]) assert.equal(u, 'REJECTED'); assert.equal(Number(census.bad ?? 0), 0);
  });

  async function raceRounds(label: string, rounds: number, k: number, setup: () => Promise<any>, fire: (x: any, j: number) => Promise<any>, judgeR: (x: any, rs: any[]) => Promise<string | null>) {
    const bad: string[] = []; let fv = 0; const hist: Record<string, number> = {};
    for (let i = 0; i < rounds; i++) {
      const x = await setup(); let rs: any[];
      try { rs = await TO(Promise.all(Array.from({ length: k }, (_, j) => fire(x, j)))) as any[]; } catch (e) { bad.push(`#${i} ${(e as Error).message}`); continue; }
      const flat = rs.flat(); fv += five(flat); for (const r of flat) if (r) { const c = code(r); hist[c] = (hist[c] ?? 0) + 1; }
      const why = await judgeR(x, rs); if (why) bad.push(`#${i} ${why}`);
    }
    note(`${label} rounds=${rounds} x${k} histogram=${JSON.stringify(hist)} 5xx=${fv} bad=${bad.length} ${bad.slice(0, 6).join(' | ')}`);
    assert.equal(fv, 0); assert.deepEqual(bad, []);
  }
  const chainG = async (v: string, g: string, actor: string) => { const a = await arrive(v, g); if (!ok(a)) return [a]; const r = await gReserve(v, IDS.studentJordan, actor); if (!ok(r)) return [a, r]; const c = await gCommit(String(r.json().reservationId), actor); return [a, r, c]; };
  const chainD = async (v: string, del: string, actor: string) => { const q = await qr(v, del); const r = await dReserveK(del, v, actor, randomUUID()); if (!ok(r)) return [q, r]; const c = await dCommitK(del, String(r.json().reservationId), actor); return [q, r, c]; };
  let staff: string[] = [];
  const judgeCommit = async (x: any) => {
    const cs = await commitsFor(x.v); if (cs.length > 1) return `DOUBLE COMMIT ${cs.length}`;
    for (const del of x.dels ?? []) { const dr = await db.get(`SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`, [del]);
      const won = cs.find((c: any) => String(c.delegation_id) === del);
      if (!won && (dr.state === 'consumed' || dr.consumption_release_commit_id)) return `NF-1 delegation ${del.slice(0, 8)} consumed without winning`;
      if (won && String(dr.consumption_release_commit_id) !== String(won.release_commit_id)) return 'grant/commit mismatch'; }
    if (cs.length === 1) { await verifyP(x.v, 'p2091s-race'); const h = await handoffV(x.d, x.v); const h2 = await handoffV(x.d, x.v);
      if (!ok(h)) return `winner handoff ${code(h)}`; if (h.json().releaseCommitId !== String(cs[0].release_commit_id)) return 'handoff commit id mismatch'; if (ok(h2)) return 'second handoff 200';
      winners[cs[0].guardian_user_id ? 'guardian' : 'delegate']++; } else winners.none++;
    return null;
  };
  const winners: Record<string, number> = { guardian: 0, delegate: 0, none: 0 };
  const LOSE_OK = ['403/AUTHORIZATION_INVALID', '409/VERSION_CONFLICT', '409/INVALID_TRANSITION', '409/NOT_READY', '403/NOT_READY'];
  it('R0 setup extra staff actors', async () => { staff = [RCC, await roleUser(['pickup_staff', 'rcc_operator']), await roleUser(['pickup_staff', 'rcc_operator'])]; });
  for (const k of [2, 3]) {
    it(`R1 guardian vs guardian (distinct guardians, same visit, concurrent arrive->reserve->commit) x${k}`, async () => { for (const w in winners) winners[w] = 0; await raceRounds(`R1 guardian-vs-guardian`, k === 2 ? N2R : N3R, k,
      async () => { const v = await visit(); const d = await dismissal(ENH(), v); const gs = []; for (let j = 0; j < k; j++) gs.push(await guardian()); return { v, d, gs }; },
      (x, j) => chainG(x.v, x.gs[j], staff[j]), async (x) => judgeCommit(x)); note(`R1 x${k} winners=${JSON.stringify(winners)}`); });
    it(`R2 guardian vs delegate (same visit, concurrent full chains) x${k}`, async () => { for (const w in winners) winners[w] = 0; await raceRounds(`R2 guardian-vs-delegate`, k === 2 ? N2R : N3R, k,
      async () => { const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); const dels = []; for (let j = 1; j < k; j++) dels.push(await delegation(await guardian())); return { v, d, g, dels }; },
      (x, j) => (j === 0 ? chainG(x.v, x.g, staff[0]) : chainD(x.v, x.dels[j - 1], staff[j])), async (x) => judgeCommit(x)); note(`R2 x${k} winners=${JSON.stringify(winners)}`); });
    it(`R3 commit vs handoff (reserved + verified; commit races ${k - 1} handoff(s)) x${k}`, () => raceRounds(`R3 commit-vs-handoff`, k === 2 ? N2R : N3R, k,
      async () => { const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); await arrive(v, g); await verifyP(v, 'p2091s-race'); const r = await gReserve(v); return { v, d, rid: String(r.json().reservationId), ver: await dVer(d) }; },
      (x, j) => (j === 0 ? gCommit(x.rid, staff[0]) : handoffV(x.d, x.v, staff[j], randomUUID(), {}, x.ver)),
      async (x, rs) => { const cs = await commitsFor(x.v); if (cs.length !== 1) return `commits=${cs.length}`; const hs = rs.slice(1).filter(ok);
        if (hs.length > 1) return 'DOUBLE HANDOFF'; if (hs.length === 1 && hs[0].json().releaseCommitId !== String(cs[0].release_commit_id)) return 'handoff bound to wrong commit';
        if (hs.length === 0) { const retry = await handoffV(x.d, x.v); if (!ok(retry)) return `retry handoff ${code(retry)}`; }
        if (rs.slice(1).some((r) => !ok(r) && !LOSE_OK.includes(code(r)))) return `unexpected loser ${rs.map(code)}`; return null; }));
    it(`R4 stale state_version: concurrent handoffs on one committed dismissal x${k}`, () => raceRounds(`R4 handoff-vs-handoff`, k === 2 ? N2R : N3R, k,
      async () => { const v = await visit(); const x = await guardianCommit(v); await verifyP(v, 'p2091s-race'); return { v, d: x.d, ver: await dVer(x.d) }; },
      (x, j) => handoffV(x.d, x.v, staff[j], randomUUID(), {}, x.ver),
      async (x, rs) => { const w = rs.filter(ok).length; if (w !== 1) return `wins=${w} ${rs.map(code)}`; if (rs.some((r) => !ok(r) && !LOSE_OK.includes(code(r)))) return `loser ${rs.map(code)}`; const stale = await handoffV(x.d, x.v, RCC, randomUUID(), {}, x.ver); if (stale.statusCode !== 409) return `stale replay ${code(stale)}`; return null; }));
    it(`R5 expiry: concurrent commits of an expired reservation (neutral + delegation route) x${k}`, () => raceRounds(`R5 expired-commit`, k === 2 ? N2R : N3R, k,
      async () => { const a = await dSetup(); await db.run(`UPDATE release_reservation SET expires_at = ? WHERE id = ?`, ['2020-01-01T00:00:00.000Z', a.rid]); return { ...a, snap: await snap() }; },
      (x, j) => (j % 2 === 0 ? gCommit(x.rid, staff[j]) : dCommitK(x.del, x.rid, staff[j])),
      async (x, rs) => { if (rs.some(ok)) return `expired commit accepted ${rs.map(code)}`; const ch = diff(x.snap, await snap()); if (ch.length) return `writes on expired [${ch}]`; return null; }));
    it(`R6a idempotent replay: same actor + same key concurrent commits, delegation route x${k}`, () => raceRounds(`R6a same-key-commit delegation-route (delegation route writes no release.commit audit row: AUD-R evidence)`, k === 2 ? N2R : N3R, k,
      async () => { const a = await dSetup(); return { ...a, K: randomUUID(), s: await snap() }; },
      (x) => dCommitK(x.del, x.rid, RCC, x.K),
      async (x, rs) => { const ca = await commitsFor(x.v); if (ca.length !== 1) return `commits=${ca.length} ${rs.map(code)}`;
        if (rs.filter(ok).some((r) => r.json().releaseCommitId !== String(ca[0].release_commit_id))) return 'replay id mismatch';
        if (rs.some((r) => !ok(r) && r.statusCode !== 409)) return `non-409 loser ${rs.map(code)}`;
        const audits = await commitAuditN(x.rid); x.audits = audits; if (audits > 1) return `commit audits=${audits}`; return null; }));
    it(`R6b idempotent replay: same actor + same key concurrent commits, party-neutral route x${k}`, () => raceRounds(`R6b same-key-commit neutral-route`, k === 2 ? N2R : N3R, k,
      async () => { const b = await gSetup(); return { ...b, K: randomUUID() }; },
      (x) => gCommit(x.rid, RCC, IDS.schoolOak, x.K),
      async (x, rs) => { const cb = await commitsFor(x.v); if (cb.length !== 1) return `commits=${cb.length} ${rs.map(code)}`;
        if (rs.filter(ok).some((r) => r.json().releaseCommitId !== String(cb[0].release_commit_id))) return 'replay id mismatch';
        if (rs.some((r) => !ok(r) && r.statusCode !== 409)) return `non-409 loser ${rs.map(code)}`;
        const audits = await commitAuditN(x.rid); if (audits !== 1) return `commit audits=${audits}`; return null; }));
  }

  it('R7 stale edge epoch at reserve; epoch bump between reserve and commit (OBS)', async () => {
    const had = await db.get(`SELECT epoch FROM edge_controller_epoch WHERE school_id = ?`, [IDS.schoolOak]);
    if (had) await db.run(`UPDATE edge_controller_epoch SET epoch = 3 WHERE school_id = ?`, [IDS.schoolOak]); else await db.run(`INSERT INTO edge_controller_epoch (school_id, epoch) VALUES (?, 3)`, [IDS.schoolOak]);
    try {
      const x = await gReady(); const b = { sessionId: ENH(), authorizationRevision: 1 };
      await refused('R7 neutral reserve edgeEpoch=1 (active 3)', () => gReserve(x.v, IDS.studentJordan, RCC, { ...b, edgeEpoch: 1 }), '409/STALE_EPOCH');
      const y = await dReady(); await refused('R7 delegation reserve edgeEpoch=1 (active 3)', () => dReserveK(y.del, y.v, RCC, randomUUID(), IDS.schoolOak, { edgeEpoch: 1 }), '409/STALE_EPOCH');
      const x2 = await gReady(); const r = await gReserve(x2.v, IDS.studentJordan, RCC, { ...b, edgeEpoch: 3 }); assert.equal(r.statusCode, 200, r.body);
      await db.run(`UPDATE edge_controller_epoch SET epoch = 4 WHERE school_id = ?`, [IDS.schoolOak]);
      const c = await gCommit(String(r.json().reservationId));
      note(`R7 OBS reserve at epoch 3, active epoch bumped to 4, then commit -> ${code(c)} (reported factually)`);
      assert.ok(c.statusCode < 500);
    } finally { if (had) await db.run(`UPDATE edge_controller_epoch SET epoch = ? WHERE school_id = ?`, [had.epoch, IDS.schoolOak]); else await db.run(`DELETE FROM edge_controller_epoch WHERE school_id = ?`, [IDS.schoolOak]); }
  });

  it('R8 foreign replays: other actor with same key never gets another party\'s commit; delegation-route raw-key lookup (OBS)', async () => {
    const staff2 = await roleUser(['pickup_staff', 'rcc_operator']);
    const a = await dSetup(); const K = randomUUID(); const c1 = await dCommitK(a.del, a.rid, RCC, K); assert.equal(c1.statusCode, 200, c1.body); const cid = String(c1.json().releaseCommitId);
    const rp = await dCommitK(a.del, a.rid, RCC, K); note(`R8 same actor/key replay (delegation route) -> ${code(rp)} replay=${rp.json().replay} sameId=${rp.json().releaseCommitId === cid}`); assert.equal(rp.json().releaseCommitId, cid);
    const b = await dSetup(); const fo = await dCommitK(b.del, b.rid, staff2, K); note(`R8 other actor, same key, own reservation -> ${code(fo)} leaksFirstCommit=${fo.body.includes(cid)} replay=${fo.json().replay}`); assert.ok(!fo.body.includes(cid)); assert.ok(fo.statusCode < 500);
    const gb = await gSetup(); const gc = await gCommit(gb.rid, RCC, IDS.schoolOak, K); const gfo = await gSetup(); const gf = await gCommit(gfo.rid, staff2, IDS.schoolOak, K);
    note(`R8 neutral: RCC key K -> ${code(gc)}; staff2 key K on other reservation -> ${code(gf)} leaks=${gf.body.includes(String(gc.json().releaseCommitId))}`); assert.ok(!gf.body.includes(String(gc.json().releaseCommitId)));
    const stored = String((await db.get(`SELECT idempotency_key FROM release_reservation WHERE id = ?`, [a.rid])).idempotency_key);
    const c = await dSetup(); const raw1 = await dCommitK(c.del, c.rid, staff2, stored);
    note(`R8 OBS staff2 commits own delegation C with Idempotency-Key == stored scoped key of A -> ${code(raw1)} returnsA=${raw1.body.includes(cid)} returnedDelegation=${raw1.statusCode === 200 ? (raw1.json().delegationId === a.del ? 'A(FOREIGN)' : raw1.json().delegationId === c.del ? 'own' : '?') : '-'} cCommitted=${(await commitsFor(c.v)).length}`);
    const fv = await visit(); const f = await forged({ visit: fv }); const legacyKey = String((await db.get(`SELECT idempotency_key FROM release_reservation WHERE delegation_id = ?`, [f.del])).idempotency_key);
    const e = await dSetup(); const raw2 = await dCommitK(e.del, e.rid, staff2, legacyKey);
    note(`R8 OBS legacy raw-key row: staff2 commits own delegation E with that key -> ${code(raw2)} returnsLegacyCommit=${raw2.body.includes(String(f.c))} returnedDelegation=${raw2.statusCode === 200 ? (raw2.json().delegationId === f.del ? 'LEGACY(FOREIGN)' : raw2.json().delegationId === e.del ? 'own' : '?') : '-'} eCommitted=${(await commitsFor(e.v)).length}`);
    assert.ok(raw1.statusCode < 500 && raw2.statusCode < 500);
    // P2-101s port: NF-11 approved expectation (was OBS): 409 IDEMPOTENCY_KEY_REUSE, no foreign ids, caller not committed.
    for (const [rr, foreign] of [[raw1, [cid, a.del, a.rid]], [raw2, [String(f.c), f.del]]] as const) { assert.equal(code(rr), '409/IDEMPOTENCY_KEY_REUSE'); for (const x of foreign) assert.ok(!rr.body.includes(String(x))); }
    assert.equal((await commitsFor(c.v)).length, 0); assert.equal((await commitsFor(e.v)).length, 0);
  });

  it('A7 item 8 regression: Standard Mode handoff without reserve/commit/verification; delegate QR full flow to handed_over', async () => {
    const S = await session('STANDARD'); const v = await visit(S); const d = await dismissal(S, v);
    const h = await handoffV(d, v); note(`A7 Standard handoff (no verification, no commit) -> ${code(h)}`); assert.equal(h.statusCode, 200, h.body);
    const cf = await confirmV(d, String(h.json().releaseCommitId)); note(`A7 Standard confirm -> ${code(cf)} state=${await dState(d)}`); assert.equal(cf.statusCode, 200, cf.body);
    const sr = await gReserve(v, IDS.studentJordan, RCC, { sessionId: S, authorizationRevision: 1, edgeEpoch: 1 }); note(`A7 Standard neutral reserve -> ${code(sr)}`); assert.ok(sr.statusCode >= 400 && sr.statusCode < 500);
    const ev = await visit(); const x = await realCommit(ev); await verify(ev); const eh = await handoffV(x.d, ev); const ecf = await confirmV(x.d, String(eh.json().releaseCommitId));
    const dr = await db.get(`SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`, [x.del]);
    note(`A7 Enhanced delegate QR->reserve->commit->verify->handoff ${code(eh)} -> confirm ${code(ecf)} state=${await dState(x.d)} delegation=${dr.state} commitMatches=${String(dr.consumption_release_commit_id) === eh.json().releaseCommitId}`);
    assert.equal(eh.statusCode, 200, eh.body); assert.equal(ecf.statusCode, 200, ecf.body); assert.equal(dr.state, 'consumed');
    const again = await qr(ev, x.del); note(`A7 consumed delegation QR re-presented -> valid=${again.json().valid} reason=${again.json().reasonCode ?? again.json().code ?? '-'}`); assert.notEqual(again.json().valid, true);
    note(`A7 duplicate audit groups=${await dupAudit()}`);
  });
});
