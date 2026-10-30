/** P2-101s NF-9a/b/c + DEFERRED(Q3) recheck of Backend P2-101 on main 050d719. Helpers copied from probe-p2091s (500f0c6).
 * Synthetic/local only, not product code. PROBE_DRIVER=sqljs|pglite|pg (pg = throwaway TCP 127.0.0.1:55883 via probe-db). */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2112s/services/cloud-api';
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

// ---------------- P2-101s NF-9 helpers
const vp = async (v: string, s = IDS.studentJordan) => db.get(`SELECT id, guardian_user_id, delegation_id, actor_id, actor_role, source, recorded_at FROM visit_party WHERE visit_id = ? AND student_id = ?`, [v, s]);
const vpCount = async (v: string) => Number((await db.get(`SELECT COUNT(*) AS n FROM visit_party WHERE visit_id = ?`, [v])).n);
const vpAudits = async (rowId: string) => (await db.all(`SELECT action, actor_id, reason, before_state, after_state, recorded_at FROM audit_event WHERE entity_type = 'visit_party' AND entity_id = ? ORDER BY recorded_at, id`, [rowId]))
  .map((a: any) => ({ ...a, before: a.before_state == null ? null : (typeof a.before_state === 'string' ? JSON.parse(a.before_state) : a.before_state), after: a.after_state == null ? null : (typeof a.after_state === 'string' ? JSON.parse(a.after_state) : a.after_state) }));
const pk = (x: any) => (x == null ? 'none' : x.guardianUserId ? `g:${x.guardianUserId}` : x.delegationId ? `d:${x.delegationId}` : x.guardian_user_id ? `g:${x.guardian_user_id}` : x.delegation_id ? `d:${x.delegation_id}` : '?');
const mixed = async (v: string) => Number((await db.get(`SELECT COUNT(*) AS n FROM release_reservation r JOIN visit_party p ON p.id = r.visit_party_id
  WHERE r.visit_id = ? AND ((r.guardian_user_id IS NOT NULL AND (p.guardian_user_id IS NULL OR p.guardian_user_id <> r.guardian_user_id)) OR (r.delegation_id IS NOT NULL AND (p.delegation_id IS NULL OR p.delegation_id <> r.delegation_id)))`, [v])).n);
const qrAs = async (v: string, d: string, actor: string) => { const token = `tok-${randomUUID()}`; await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), d, H(token)]);
  return app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(actor, IDS.schoolOak, randomUUID()), payload: { opaqueToken: token, visitId: v } }); };
/** qr() inserts its qr_presentation row before calling the API; refusal-writes are judged on everything except that pre-inserted token row. */
const TABLES_NOQR = TABLES.filter((t) => t !== 'qr_presentation');
async function snapNoQr() { const o: Record<string, string> = {}; for (const t of TABLES_NOQR) o[t] = JSON.stringify(await db.all(`SELECT * FROM ${t} ORDER BY 1`)); for (const t of ['delegation', 'student_dismissal', 'vehicle_visit']) o[t] = JSON.stringify(await db.all(`SELECT * FROM ${t} ORDER BY id`)); return o; }
const tsIso = (x: unknown) => (x instanceof Date ? x.toISOString() : String(x));
/** NF-9c: attribution of the current row must describe the recording that produced it. */
function attributionOk(row: any, audits: any[]) {
  // P2-101s (after pg run 1): concurrent replaces can share one millisecond recorded_at, so "last by (recorded_at, id)" is ambiguous;
  // the current recording is the chain end: the audit whose after-state no later replace consumed as its before-state.
  const consumed = new Set(audits.filter((a) => a.before != null).map((a) => pk(a.before)));
  const ends = audits.filter((a) => !consumed.has(pk(a.after))); const last = ends.length === 1 ? ends[0] : audits[audits.length - 1]; if (!last) return 'no audit for current row';
  if (ends.length !== 1) return `chain ends=${ends.length}`;
  const a = last.after; if (pk(a) !== pk(row)) return `last audit after=${pk(a)} row=${pk(row)}`;
  if (String(a.actorId ?? last.actor_id) !== String(row.actor_id)) return 'actor_id mismatch';
  if (String(a.actorRole) !== String(row.actor_role)) return `actor_role ${a.actorRole} vs ${row.actor_role}`;
  if (String(a.source) !== String(row.source)) return `source ${a.source} vs ${row.source}`;
  if (row.delegation_id && row.source !== 'qr_validate') return 'delegate row not qr_validate';
  if (row.guardian_user_id && row.source !== 'checkpoint_confirm') return 'guardian row not checkpoint_confirm';
  return null;
}
/** Audit chain: exactly one creating row (before=null), each replace's before == some earlier after, final after == row. */
function chainOk(row: any, audits: any[]) {
  const creates = audits.filter((a) => a.before == null); if (creates.length !== 1) return `creates=${creates.length}`;
  const afters = audits.map((a) => pk(a.after)); const befores = audits.filter((a) => a.before != null).map((a) => pk(a.before));
  const pool = [...afters]; for (const b of befores) { const i = pool.indexOf(b); if (i < 0) return `lost before-state ${b}`; pool.splice(i, 1); }
  if (pool.length !== 1 || pool[0] !== pk(row)) return `chain end ${pool} vs row ${pk(row)}`;
  return null;
}

describe(`P2-101s NF-9 recheck (${DRIVER}) N2=${N2R} N3=${N3R}`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready(); });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('T0 guard: pg probe is on a throwaway port', async () => {
    if (DRIVER === 'pg') { const p = await db.get(`SELECT inet_server_port() AS p, current_database() AS d`); note(`T0 server port=${p.p} db=${p.d}`); assert.notEqual(Number(p.p), 5432); assert.ok(!/rideguard_cloud/.test(p.d)); }
  });

  // ---------------- NF-9b fail closed
  it('B1 guardian reservation PENDING, then delegate QR -> 409, nothing written; guardian commit + fresh verify + handoff 200', async () => {
    const { v, g } = await gReady(); const d = (await db.get(`SELECT id FROM student_dismissal WHERE visit_id = ? AND release_commit_id IS NULL`, [v])).id;
    const r = await gReserve(v); assert.equal(r.statusCode, 200, r.body); const rid = String(r.json().reservationId);
    const row0 = await vp(v); const res0 = JSON.stringify(await db.get(`SELECT * FROM release_reservation WHERE id = ?`, [rid]));
    const del = await delegation(await guardian()); const token = `tok-${randomUUID()}`;
    await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, H(token)]);
    const s0 = await snap();
    const q = await app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(IDS.userOakVerifier, IDS.schoolOak, randomUUID()), payload: { opaqueToken: token, visitId: v } });
    const ch = diff(s0, await snap()); const row1 = await vp(v); const res1 = JSON.stringify(await db.get(`SELECT * FROM release_reservation WHERE id = ?`, [rid]));
    note(`B1 QR on pending guardian row -> ${code(q)} body=${bodyNoIds(q)} writes=[${ch}] rowUnchanged=${JSON.stringify(row0) === JSON.stringify(row1)} reservationUnchanged=${res0 === res1} leaksGuardian=${q.body.includes(g)}`);
    assert.equal(code(q), '409/VISIT_PARTY_CONFLICT'); assert.deepEqual(ch, []); assert.equal(JSON.stringify(row1), JSON.stringify(row0)); assert.equal(res1, res0); assert.ok(!q.body.includes(g));
    const c = await gCommit(rid); const vr = await verifyP(v, 'p2101s-person'); const h = await handoffV(d, v);
    note(`B1 guardian commit -> ${code(c)}; fresh verify -> ${code(vr)}; handoff -> ${code(h)} sameCommit=${ok(h) && h.json().releaseCommitId === c.json().releaseCommitId}; mixed=${await mixed(v)}`);
    assert.equal(c.statusCode, 200, c.body); assert.equal(h.statusCode, 200, h.body); assert.equal(h.json().releaseCommitId, c.json().releaseCommitId); assert.equal(await mixed(v), 0);
    const cf = await confirmV(d, String(c.json().releaseCommitId)); note(`B1 confirm -> ${code(cf)} state=${await dState(d)}`); assert.equal(cf.statusCode, 200, cf.body);
  });

  it('B2 guardian reservation COMMITTED, then delegate QR -> 409, nothing written; guardian handoff 200; delegation untouched', async () => {
    const v = await visit(); const x = await guardianCommit(v); const row0 = await vp(v); const res0 = JSON.stringify(await db.all(`SELECT * FROM release_reservation WHERE visit_id = ? ORDER BY id`, [v]));
    const del = await delegation(await guardian()); const token = `tok-${randomUUID()}`;
    await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, H(token)]);
    const s0 = await snap();
    const q = await app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(IDS.userOakVerifier, IDS.schoolOak, randomUUID()), payload: { opaqueToken: token, visitId: v } });
    const ch = diff(s0, await snap()); const row1 = await vp(v); const res1 = JSON.stringify(await db.all(`SELECT * FROM release_reservation WHERE visit_id = ? ORDER BY id`, [v]));
    const dr = await reserve(del, v); const vr = await verifyP(v, 'p2101s-person'); const h = await handoffV(x.d, v); const delRow = await db.get(`SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`, [del]);
    note(`B2 QR on committed guardian row -> ${code(q)} writes=[${ch}] rowUnchanged=${JSON.stringify(row0) === JSON.stringify(row1)} reservationsUnchanged=${res0 === res1}; delegate reserve -> ${code(dr)}; verify ${code(vr)}; handoff -> ${code(h)} guardianCommit=${ok(h) && h.json().releaseCommitId === x.commitId}; delegation=${delRow.state}; attribution=${row1.actor_role}/${row1.source}`);
    assert.equal(code(q), '409/VISIT_PARTY_CONFLICT'); assert.deepEqual(ch, []); assert.equal(JSON.stringify(row1), JSON.stringify(row0)); assert.equal(res1, res0);
    assert.notEqual(dr.statusCode, 200); assert.ok(dr.statusCode < 500); assert.equal(h.statusCode, 200, h.body); assert.equal(h.json().releaseCommitId, x.commitId); assert.equal(delRow.state, 'active'); assert.equal(row1.source, 'checkpoint_confirm');
  });

  it('B3 delegate A reservation PENDING / COMMITTED, then delegate B QR -> 409 nothing written; A completes', async () => {
    for (const stage of ['pending', 'committed'] as const) {
      const a = await dSetup(); let cA: any = null; if (stage === 'committed') { cA = await commit(a.del, a.rid); assert.equal(cA.statusCode, 200, cA.body); }
      const row0 = await vp(a.v); const delB = await delegation(await guardian()); const token = `tok-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), delB, H(token)]);
      const s0 = await snap(); const q = await app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(IDS.userOakVerifier, IDS.schoolOak, randomUUID()), payload: { opaqueToken: token, visitId: a.v } });
      const ch = diff(s0, await snap()); const row1 = await vp(a.v);
      if (!cA) { cA = await commit(a.del, a.rid); } await verifyP(a.v, 'p2101s-person'); const h = await handoffV(a.d, a.v);
      note(`B3 A ${stage}, B QR -> ${code(q)} writes=[${ch}] rowUnchanged=${JSON.stringify(row0) === JSON.stringify(row1)}; A commit ${code(cA)}; handoff ${code(h)} usesA=${ok(h) && h.json().releaseCommitId === cA.json().releaseCommitId}`);
      assert.equal(code(q), '409/VISIT_PARTY_CONFLICT'); assert.deepEqual(ch, []); assert.equal(JSON.stringify(row1), JSON.stringify(row0)); assert.equal(cA.statusCode, 200); assert.equal(h.statusCode, 200, h.body); assert.equal(h.json().releaseCommitId, cA.json().releaseCommitId);
    }
  });

  it('B4 same delegation re-validates its own bound row -> 200 valid, no visit_party/audit write', async () => {
    const a = await dSetup(); const row0 = await vp(a.v); const au0 = (await vpAudits(String(row0.id))).length; const token = `tok-${randomUUID()}`;
    await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), a.del, H(token)]);
    const s0 = await snap(); const q = await app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(IDS.userOakVerifier, IDS.schoolOak, randomUUID()), payload: { opaqueToken: token, visitId: a.v } });
    const ch = diff(s0, await snap()); const row1 = await vp(a.v);
    note(`B4 own-delegation re-validate -> ${code(q)} valid=${q.json().valid} changedTables=[${ch}] rowUnchanged=${JSON.stringify(row0) === JSON.stringify(row1)} vpAudits ${au0}->${(await vpAudits(String(row0.id))).length}`);
    assert.equal(q.statusCode, 200); assert.equal(q.json().valid, true); assert.equal(JSON.stringify(row1), JSON.stringify(row0)); assert.ok(!ch.includes('visit_party') && !ch.includes('audit_event') && !ch.includes('release_reservation'), `changed ${ch}`);
  });

  // ---------------- NF-9c attribution + audit
  it('C1 first recording attribution: QR by verifier / pickup_staff / both roles; guardian arrival', async () => {
    const ps = await roleUser(['pickup_staff']); const both = await roleUser(['pickup_staff', 'enhanced_verifier']);
    for (const [label, actor, role] of [['verifier', IDS.userOakVerifier, 'enhanced_verifier'], ['pickup_staff', ps, 'pickup_staff'], ['both', both, 'pickup_staff']] as const) {
      const v = await visit(); await dismissal(ENH(), v); const del = await delegation(await guardian()); const q = await qrAs(v, del, actor); const row = await vp(v); const au = await vpAudits(String(row?.id));
      note(`C1 QR by ${label} -> ${code(q)} row role=${row?.actor_role} source=${row?.source} actor=…${String(row?.actor_id).slice(-4)} audits=${JSON.stringify(au.map((a: any) => [a.action, a.reason, a.before == null ? null : pk(a.before), pk(a.after), a.after?.actorRole, a.after?.source]))}`);
      assert.equal(q.statusCode, 200, q.body); assert.equal(row.actor_role, role); assert.equal(row.source, 'qr_validate'); assert.equal(String(row.actor_id), actor);
      assert.equal(au.length, 1); assert.equal(au[0].action, 'visit_party.qr_validate_record'); assert.equal(au[0].before, null); assert.equal(attributionOk(row, au), null);
    }
    const { v } = await gReady(); const row = await vp(v); const au = await vpAudits(String(row.id));
    note(`C1 guardian arrival row role=${row.actor_role} source=${row.source} audits=${JSON.stringify(au.map((a: any) => [a.action, a.before == null ? null : pk(a.before), pk(a.after), a.after?.actorRole, a.after?.source]))} attribution=${attributionOk(row, au) ?? 'ok'}`);
    assert.equal(row.source, 'checkpoint_confirm'); assert.equal(au.length, 1); assert.equal(au[0].action, 'guardian_arrival_confirm'); assert.equal(attributionOk(row, au), null);
  });

  // ---------------- DEFERRED (Q3): still overwrite, now audited
  it('Q3-i DEFERRED bare guardian arrival then QR: overwrite in place, attributed + audited with before/after', async () => {
    const { v, g } = await gReady(); const row0 = await vp(v); const del = await delegation(await guardian()); const q = await qr(v, del); const row1 = await vp(v); const au = await vpAudits(String(row0.id));
    const rep = au.find((a: any) => a.action === 'visit_party.qr_validate_replace');
    note(`Q3-i QR after bare arrival -> ${code(q)} valid=${q.json().valid} sameRowId=${String(row1.id) === String(row0.id)} rows=${await vpCount(v)} row=${pk(row1)} role=${row1.actor_role} source=${row1.source} recordedAt ${tsIso(row0.recorded_at)} -> ${tsIso(row1.recorded_at)}`);
    note(`Q3-i audits=${JSON.stringify(au.map((a: any) => a.action))} replace.before=${JSON.stringify(rep?.before)} replace.after=${JSON.stringify(rep?.after)} chain=${chainOk(row1, au) ?? 'ok'} attribution=${attributionOk(row1, au) ?? 'ok'}`);
    assert.equal(q.json().valid, true); assert.equal(String(row1.id), String(row0.id)); assert.equal(pk(row1), `d:${del}`);
    assert.ok(rep); assert.equal(rep.before.guardianUserId, g); assert.equal(rep.before.source, 'checkpoint_confirm'); assert.equal(String(rep.before.actorId), String(row0.actor_id)); assert.equal(rep.before.actorRole, row0.actor_role);
    assert.equal(rep.after.delegationId, del); assert.equal(chainOk(row1, au), null); assert.equal(attributionOk(row1, au), null);
    const ga = await arrive(v, g); note(`Q3-i guardian re-arrival after overwrite -> ${code(ga)} (reverse direction unchanged)`); assert.equal(code(ga), '409/VISIT_PARTY_CONFLICT');
  });

  it('Q3-ii DEFERRED expired uncommitted guardian reservation then QR: overwrite audited; expired reservation cannot be committed; stale link cannot release', async () => {
    const { v, g } = await gReady(); const d = (await db.get(`SELECT id FROM student_dismissal WHERE visit_id = ? AND release_commit_id IS NULL`, [v])).id;
    const r = await gReserve(v); const rid = String(r.json().reservationId); await db.run(`UPDATE release_reservation SET expires_at = ? WHERE id = ?`, ['2020-01-01T00:00:00.000Z', rid]);
    const row0 = await vp(v); const del = await delegation(await guardian()); const q = await qr(v, del); const row1 = await vp(v); const au = await vpAudits(String(row0.id));
    const resRow = await db.get(`SELECT visit_party_id, guardian_user_id, release_commit_id FROM release_reservation WHERE id = ?`, [rid]);
    note(`Q3-ii QR after expired guardian reservation -> ${code(q)} valid=${q.json().valid} row ${pk(row0)} -> ${pk(row1)} audits=${JSON.stringify(au.map((a: any) => a.action))} chain=${chainOk(row1, au) ?? 'ok'} attribution=${attributionOk(row1, au) ?? 'ok'}; expired reservation visit_party_id==row=${String(resRow.visit_party_id) === String(row1.id)} (stale link) mixed=${await mixed(v)}`);
    assert.equal(q.json().valid, true); assert.ok(au.some((a: any) => a.action === 'visit_party.qr_validate_replace' && a.before?.guardianUserId === g)); assert.equal(chainOk(row1, au), null); assert.equal(attributionOk(row1, au), null);
    // the stale guardian reservation: commit (neutral), commit via delegation route, handoff with fresh verification
    const s0 = await snapNoQr(); const gc = await gCommit(rid); const gc2 = await gCommit(rid, RCC, IDS.schoolOak, randomUUID()); const dc = await dCommitK(del, rid);
    const vr = await verifyP(v, 'p2101s-person'); const s1 = await snapNoQr(); const h = await handoffV(d, v); const s2 = await snapNoQr();
    note(`Q3-ii stale guardian reservation: neutral commit -> ${code(gc)} retry -> ${code(gc2)}; delegation-route commit with that reservationId -> ${code(dc)}; writes by these refusals=[${diff(s0, s1).filter((t) => t !== 'driver_verification' && t !== 'audit_event')}]; handoff (verified, no live commit) -> ${code(h)} writes=[${diff(s1, s2)}]`);
    assert.notEqual(gc.statusCode, 200); assert.ok(gc.statusCode < 500); assert.notEqual(gc2.statusCode, 200); assert.notEqual(dc.statusCode, 200); assert.ok(dc.statusCode < 500);
    assert.equal(String((await db.get(`SELECT release_commit_id FROM release_reservation WHERE id = ?`, [rid])).release_commit_id ?? ''), '');
    assert.notEqual(h.statusCode, 200); assert.deepEqual(diff(s1, s2), []);
    // the new party (delegate) completes on its own reservation; the guardian reservation is never used
    const dr = await reserve(del, v); const dcm = ok(dr) ? await commit(del, String(dr.json().reservationId)) : dr; const vr2 = await verifyP(v, 'p2101s-person'); const h2 = await handoffV(d, v);
    note(`Q3-ii delegate reserve -> ${code(dr)} commit -> ${code(dcm)} verify ${code(vr2)} handoff -> ${code(h2)} usesDelegateCommit=${ok(h2) && h2.json().releaseCommitId === dcm.json().releaseCommitId}; guardianReservationCommitted=${Boolean((await db.get(`SELECT release_commit_id FROM release_reservation WHERE id = ?`, [rid])).release_commit_id)}`);
    assert.equal(h2.statusCode, 200, h2.body); assert.equal(h2.json().releaseCommitId, dcm.json().releaseCommitId); void vr;
  });

  it('Q3-iii OBS delegate A recorded (no reservation), then delegate B QR: unbound delegate row replaced, audited', async () => {
    const { v, del } = await dReady(); const row0 = await vp(v); const delB = await delegation(await guardian()); const q = await qr(v, delB); const row1 = await vp(v); const au = await vpAudits(String(row0.id));
    note(`Q3-iii QR B over unbound A -> ${code(q)} valid=${q.json().valid} ${pk(row0)} -> ${pk(row1)} audits=${JSON.stringify(au.map((a: any) => a.action))} chain=${chainOk(row1, au) ?? 'ok'} attribution=${attributionOk(row1, au) ?? 'ok'}`);
    assert.ok(q.statusCode < 500); assert.equal(chainOk(row1, au), null); assert.equal(attributionOk(row1, au), null); void del;
  });

  // ---------------- NF-9a races: first party on a fresh visit (pg authoritative)
  async function fresh(label: string, n: number, shape: ('arrive' | 'qr')[]) {
    const hist: Record<string, number> = {}; let fv = 0; const bad: string[] = []; const finals: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const v = await visit(); await dismissal(ENH(), v);
      const actors = await Promise.all(shape.map(async (s) => (s === 'arrive' ? { s, id: await guardian() } : { s, id: await delegation(await guardian()) })));
      // pre-insert tokens so only the API calls race
      const tokens = await Promise.all(actors.map(async (a) => { if (a.s !== 'qr') return null; const t = `tok-${randomUUID()}`; await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), a.id, H(t)]); return t; }));
      let rs: any[];
      try { rs = await TO(Promise.all(actors.map((a, j) => (a.s === 'arrive' ? arrive(v, a.id) : app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(IDS.userOakVerifier, IDS.schoolOak, randomUUID()), payload: { opaqueToken: tokens[j], visitId: v } }))))); }
      catch (e) { bad.push(`#${i} ${(e as Error).message}`); continue; }
      const codes = rs.map(code); for (const c of codes) hist[c] = (hist[c] ?? 0) + 1; fv += rs.filter((r) => r.statusCode >= 500).length;
      for (const [j, r] of rs.entries()) { const c = codes[j]; if (c !== '200/ok' && c !== '409/VISIT_PARTY_CONFLICT') bad.push(`#${i} undefined loser ${actors[j].s}:${c}`); if (actors[j].s === 'qr' && r.statusCode === 200 && r.json().valid !== true) bad.push(`#${i} qr 200 valid!=true`); }
      const cnt = await vpCount(v); if (cnt !== 1) { bad.push(`#${i} visit_party rows=${cnt}`); continue; }
      const row = await vp(v); const au = await vpAudits(String(row.id)); const k = row.delegation_id ? 'delegate' : 'guardian'; finals[k] = (finals[k] ?? 0) + 1;
      const writes = rs.filter((r) => r.statusCode === 200).length; if (au.length !== writes) bad.push(`#${i} audits=${au.length} writes(200)=${writes} ${codes}`);
      const ch = chainOk(row, au); if (ch) bad.push(`#${i} chain: ${ch}`); const at = attributionOk(row, au);
      if (at) bad.push(`#${i} attribution: ${at} audits(by recorded_at,id)=${JSON.stringify(au.map((a: any) => [a.action.split('.').pop(), tsIso(a.recorded_at), pk(a.before), pk(a.after)]))} row.recorded_at=${tsIso(row.recorded_at)}`); // P2-101s diag (added after pg run 1)
      const winnerKey = pk(row); const named = actors.find((a) => (a.s === 'arrive' ? `g:${a.id}` : `d:${a.id}`) === winnerKey); if (!named) bad.push(`#${i} row names no racer`);
      else { const j = actors.indexOf(named); if (rs[j].statusCode !== 200) bad.push(`#${i} row names a 409 loser`); }
    }
    note(`${label} rounds=${n} x${shape.length} [${shape}] histogram=${JSON.stringify(hist)} 5xx=${fv} finalParty=${JSON.stringify(finals)} bad=${bad.length} ${bad.slice(0, 6).join(' | ')}`);
    assert.equal(fv, 0); assert.deepEqual(bad, []);
  }
  it('A1 NF-9a fresh visit: guardian arrival vs delegate QR x2', () => fresh('A1 arrival-vs-qr', N2R, ['arrive', 'qr']));
  it('A2 NF-9a fresh visit: QR vs QR x2', () => fresh('A2 qr-vs-qr', N2R, ['qr', 'qr']));
  it('A3 NF-9a fresh visit: arrival vs QR vs QR x3', () => fresh('A3 arrival-vs-qr-vs-qr', N3R, ['arrive', 'qr', 'qr']));
  it('A4 NF-9a fresh visit: QR x3', () => fresh('A4 qr-vs-qr-vs-qr', N3R, ['qr', 'qr', 'qr']));

  // ---------------- NF-9b race: QR vs a guardian reserve on an arrived visit (bound decision under concurrency)
  it('A5 NF-9b race: guardian reserve vs delegate QR on an arrived visit x2 (no mixed binding, QR 409 iff bound)', async () => {
    const hist: Record<string, number> = {}; let fv = 0; const bad: string[] = []; let refusedQr = 0, replacedQr = 0;
    for (let i = 0; i < N2R; i++) {
      const { v } = await gReady(); const del = await delegation(await guardian()); const t = `tok-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, H(t)]);
      let rs: any[]; try { rs = await TO(Promise.all([gReserve(v), app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(IDS.userOakVerifier, IDS.schoolOak, randomUUID()), payload: { opaqueToken: t, visitId: v } })])); } catch (e) { bad.push(`#${i} ${(e as Error).message}`); continue; }
      for (const r of rs) { const c = code(r); hist[c] = (hist[c] ?? 0) + 1; if (r.statusCode >= 500) fv++; }
      const [r, q] = rs; const row = await vp(v); const m = await mixed(v);
      if (m) bad.push(`#${i} mixed binding`); if (q.statusCode === 200) replacedQr++; else if (code(q) === '409/VISIT_PARTY_CONFLICT') refusedQr++; else bad.push(`#${i} qr ${code(q)}`);
      if (ok(r) && r.json().partyType === 'guardian' && q.statusCode === 200) bad.push(`#${i} QR replaced a row bound to a live guardian reservation`);
      const au = await vpAudits(String(row.id)); const ch = chainOk(row, au); if (ch) bad.push(`#${i} chain ${ch}`); const at = attributionOk(row, au); if (at) bad.push(`#${i} attribution ${at}`);
    }
    note(`A5 reserve-vs-qr rounds=${N2R} x2 histogram=${JSON.stringify(hist)} 5xx=${fv} qrRefused(bound)=${refusedQr} qrReplaced(unbound, Q3)=${replacedQr} bad=${bad.length} ${bad.slice(0, 6).join(' | ')}`);
    assert.equal(fv, 0); assert.deepEqual(bad, []);
  });
});
