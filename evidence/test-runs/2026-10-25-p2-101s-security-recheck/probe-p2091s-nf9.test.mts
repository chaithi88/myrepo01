/** P2-091s item 9 (NF-9 candidate): delegate QR validate vs an existing guardian visit_party row (DevOps P2-092 static observation).
 * Live probe on throwaway DBs only. Helpers copied from probe-p2088s4. PROBE_DRIVER=sqljs|pglite|pg (pg = 127.0.0.1:55880 via probe-db). */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2101s/services/cloud-api';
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
const N2R = Number(process.env.PROBE_N2 ?? (DRIVER === 'pg' ? 24 : 4)); const N3R = Number(process.env.PROBE_N3 ?? (DRIVER === 'pg' ? 12 : 2));
const ok = (r: any) => r.statusCode === 200;
const vp = async (v: string) => db.get(`SELECT id, guardian_user_id, delegation_id, actor_id, actor_role, source, recorded_at FROM visit_party WHERE visit_id = ? AND student_id = ?`, [v, IDS.studentJordan]);
const vpCount = async (v: string) => Number((await db.get(`SELECT COUNT(*) AS n FROM visit_party WHERE visit_id = ?`, [v])).n);
const short = (x: any) => x ? JSON.stringify({ id: String(x.id).slice(0, 8), g: x.guardian_user_id ? String(x.guardian_user_id).slice(0, 8) : null, del: x.delegation_id ? String(x.delegation_id).slice(0, 8) : null, actor: '…' + String(x.actor_id).slice(-4), role: x.actor_role ?? null, source: x.source ?? null, at: x.recorded_at instanceof Date ? x.recorded_at.toISOString() : x.recorded_at }) : 'none';
const resRows = async (v: string) => db.all(`SELECT id, guardian_user_id, delegation_id, visit_party_id, release_commit_id FROM release_reservation WHERE visit_id = ? ORDER BY id`, [v]);
const resShort = (rs: any[]) => JSON.stringify(rs.map((r: any) => ({ src: r.guardian_user_id ? 'guardian' : 'delegate', vp: r.visit_party_id ? String(r.visit_party_id).slice(0, 8) : null, committed: Boolean(r.release_commit_id) })));
const auditsFor = async (ids: string[]) => db.all(`SELECT action, entity_type, entity_id, outcome FROM audit_event WHERE entity_id IN (${ids.map(() => '?').join(',')}) ORDER BY recorded_at, id`, ids);
const auditShort = (as: any[]) => JSON.stringify(as.map((a: any) => `${a.action}:${a.entity_type}`));
const dVer = async (d: string) => Number((await db.get(`SELECT version FROM student_dismissal WHERE id = ?`, [d])).version);
const handoffV = async (d: string, v: string, actor = RCC) => app.inject({ method: 'POST', url: `/v1/dismissals/${d}/handoff`, headers: authHeaders(actor, IDS.schoolOak, randomUUID()), payload: { expectedVersion: await dVer(d), visitId: v } });
const verifyP = (v: string) => inj(`/v1/visits/${v}/driver-verifications`, IDS.userOakVerifier, { driverPersonId: 'p2091s-nf9-person', approvedMethod: 'visual_id', authorizationRevision: 1 });
const dCommitK = (del: string, rid: string, actor = RCC) => app.inject({ method: 'POST', url: `/v1/delegations/${del}/commit-consumption`, headers: authHeaders(actor, IDS.schoolOak, randomUUID()), payload: { reservationId: rid } });
const five = (rs: any[]) => rs.flat().filter((r) => r && r.statusCode >= 500).length;
/** Mixed binding: a guardian-source reservation whose visit_party_id row now names a delegation (or vice versa). */
const mixed = async (v: string) => Number((await db.get(`SELECT COUNT(*) AS n FROM release_reservation r JOIN visit_party p ON p.id = r.visit_party_id
  WHERE r.visit_id = ? AND ((r.guardian_user_id IS NOT NULL AND (p.guardian_user_id IS NULL OR p.guardian_user_id <> r.guardian_user_id)) OR (r.delegation_id IS NOT NULL AND (p.delegation_id IS NULL OR p.delegation_id <> r.delegation_id)))`, [v])).n);
const xorBad = async () => Number((await db.get(`SELECT COUNT(*) AS n FROM release_reservation WHERE (delegation_id IS NULL) = (guardian_user_id IS NULL)`)).n);

describe(`P2-091s item 9 / NF-9 (${DRIVER}) N2=${N2R} N3=${N3R}`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready(); });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('T0 guard: pg probe is on a throwaway port', async () => {
    if (DRIVER === 'pg') { const p = await db.get(`SELECT inet_server_port() AS p, current_database() AS d`); note(`T0 server port=${p.p} db=${p.d}`); assert.notEqual(Number(p.p), 5432); assert.ok(!/rideguard_cloud/.test(p.d)); }
  });

  it('S1 guardian arrival first, then delegate QR validate (no reservation yet)', async () => {
    const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); const a = await arrive(v, g); assert.equal(a.statusCode, 200, a.body);
    const before1 = await vp(v); const arrivalAudits = await auditsFor([String(before1.id), v]);
    const g2 = await guardian(); const del = await delegation(g2); const q = await qr(v, del);
    const after1 = await vp(v); const auditsAfter = await auditsFor([String(before1.id), v, del]);
    note(`S1 before=${short(before1)}`); note(`S1 QR validate -> ${code(q)} valid=${q.json().valid}; after=${short(after1)} sameRowId=${String(after1.id) === String(before1.id)} rows=${await vpCount(v)}`);
    note(`S1 audits before=${auditShort(arrivalAudits)} after=${auditShort(auditsAfter)}`);
    const ga = await arrive(v, g); note(`S1 guardian re-arrival after overwrite -> ${code(ga)}`);
    const gr = await gReserve(v); note(`S1 guardian/neutral reserve after overwrite -> ${code(gr)} reservations=${resShort(await resRows(v))}`);
    let dc: any = null; if (ok(gr) && gr.json().partyType === 'delegate') { dc = await gCommit(String(gr.json().reservationId)); }
    const dr = await reserve(del, v); const dcm = ok(dr) ? await dCommitK(del, String(dr.json().reservationId)) : dr;
    await verifyP(v); const h = await handoffV(d, v);
    const delRow = await db.get(`SELECT state FROM delegation WHERE id = ?`, [del]);
    note(`S1 neutral reserve partyType=${ok(gr) ? gr.json().partyType ?? '-' : '-'} neutralCommit=${dc ? code(dc) : '-'}; delegation-route reserve -> ${code(dr)} commit -> ${code(dcm)}; handoff -> ${code(h)}; reservations=${resShort(await resRows(v))} delegation=${delRow.state} mixed=${await mixed(v)} xorBad=${await xorBad()}`);
    assert.equal(five([q, ga, gr, dr, dcm, h]), 0); assert.equal(await xorBad(), 0);
    // P2-101s port: DEFERRED (Q3) bare overwrite still happens, now attributed (NF-9c) and audited.
    assert.equal(q.json().valid, true); assert.equal(String(after1.id), String(before1.id)); assert.equal(after1.source, 'qr_validate'); assert.equal(after1.actor_role, 'enhanced_verifier');
    assert.ok(auditShort(auditsAfter).includes('visit_party.qr_validate_replace:visit_party'));
  });

  it('S2 delegate QR first, then guardian arrival (expect 409 VISIT_PARTY_CONFLICT, row unchanged)', async () => {
    const v = await visit(); await dismissal(ENH(), v); const g2 = await guardian(); const del = await delegation(g2); const q = await qr(v, del); assert.equal(q.json().valid, true, q.body);
    const b = await vp(v); const g = await guardian(); const s0 = await snap(); const a = await arrive(v, g); const ch = diff(s0, await snap()); const af = await vp(v);
    note(`S2 before=${short(b)} guardian arrival -> ${code(a)} writes=[${ch}] after=${short(af)} unchanged=${short(b) === short(af)}`);
    assert.equal(code(a), '409/VISIT_PARTY_CONFLICT'); assert.deepEqual(ch, []); assert.equal(short(b), short(af));
  });

  it('S3 guardian arrival + guardian reservation (pending), then delegate QR validate', async () => {
    const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); await arrive(v, g); const gr = await gReserve(v); assert.equal(gr.statusCode, 200, gr.body);
    const rid = String(gr.json().reservationId); const b = await vp(v); const resB = await resRows(v);
    const del = await delegation(await guardian()); const q = await qr(v, del); const af = await vp(v); const resA = await resRows(v);
    note(`S3 before vp=${short(b)} res=${resShort(resB)}`); note(`S3 QR -> ${code(q)} valid=${q.json().valid}; after vp=${short(af)} res=${resShort(resA)} mixed=${await mixed(v)} xorBad=${await xorBad()}`);
    const gc = await gCommit(rid); note(`S3 guardian commit of pre-QR reservation -> ${code(gc)} (resolveRecordedParty now delegate; sameParty authorizationProtocolService.ts:1099-1104)`);
    const dr = await reserve(del, v); const dcm = ok(dr) ? await dCommitK(del, String(dr.json().reservationId)) : dr;
    await verifyP(v); const h = await handoffV(d, v); const delRow = await db.get(`SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`, [del]);
    note(`S3 then delegate reserve -> ${code(dr)} commit -> ${code(dcm)}; handoff -> ${code(h)} handoffCommit=${ok(h) ? String(h.json().releaseCommitId).slice(0, 8) : '-'} delegation=${delRow.state}/${String(delRow.consumption_release_commit_id ?? '').slice(0, 8)}; reservations=${resShort(await resRows(v))} mixed=${await mixed(v)} audits=${auditShort(await auditsFor([rid, ...((await resRows(v)).map((r: any) => String(r.id)))]))}`);
    // P2-101s port (NF-9b approved): QR on a row bound to a pending guardian reservation is 409 VISIT_PARTY_CONFLICT, row + reservation unchanged,
    // so the guardian's own commit now succeeds (was: QR 200 overwrite, guardian commit 409 VISIT_MISMATCH).
    assert.equal(code(q), '409/VISIT_PARTY_CONFLICT'); assert.equal(short(af), short(b)); assert.equal(resShort(resA), resShort(resB)); assert.equal(gc.statusCode, 200, gc.body);
    assert.equal(five([q, gc, dr, dcm, h]), 0); assert.equal(await xorBad(), 0); assert.equal(await mixed(v), 0);
  });

  it('S4 guardian arrival + reserve + COMMIT, then delegate QR validate; guardian handoff afterwards', async () => {
    const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); await arrive(v, g); const gr = await gReserve(v); const rid = String(gr.json().reservationId); const gc = await gCommit(rid); assert.equal(gc.statusCode, 200, gc.body);
    const b = await vp(v); const resB = await resRows(v); const mixedB = await mixed(v); const g2 = await guardian(); const del = await delegation(g2);
    const q = await qr(v, del); const af = await vp(v); const resA = await resRows(v);
    note(`S4 before vp=${short(b)} res=${resShort(resB)} mixed=${mixedB}`); note(`S4 QR after guardian commit -> ${code(q)} valid=${q.json().valid} reason=${q.json().reasonCode ?? '-'}; after vp=${short(af)} res=${resShort(resA)} mixed=${await mixed(v)} xorBad=${await xorBad()}`);
    const dr = await reserve(del, v); await verifyP(v); const h = await handoffV(d, v); const delRow = await db.get(`SELECT state FROM delegation WHERE id = ?`, [del]);
    note(`S4 delegate reserve -> ${code(dr)}; handoff -> ${code(h)} usesGuardianCommit=${ok(h) && h.json().releaseCommitId === gc.json().releaseCommitId}; vp at handoff names=${af?.delegation_id ? 'delegate' : 'guardian'}; delegation=${delRow.state}; audits=${auditShort(await auditsFor([rid, String(b.id), v]))}`);
    // restriction of the ORIGINAL guardian still blocks (D3 recheck keys on reservation.guardian_user_id, not the overwritten row)
    assert.equal(five([q, dr, h]), 0); assert.equal(await xorBad(), 0);
    // P2-101s port (NF-9b approved): QR after a guardian COMMIT is 409, row/reservation unchanged, guardian handoff uses the guardian commit.
    assert.equal(code(q), '409/VISIT_PARTY_CONFLICT'); assert.equal(short(af), short(b)); assert.equal(resShort(resA), resShort(resB)); assert.equal(await mixed(v), 0);
    assert.ok(ok(h) && h.json().releaseCommitId === gc.json().releaseCommitId, h.body); assert.equal(delRow.state, 'active');
  });

  it('S4b S4 variant: original guardian restricted after the overwrite -> handoff', async () => {
    const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); await arrive(v, g); const gr = await gReserve(v); const gc = await gCommit(String(gr.json().reservationId)); assert.equal(gc.statusCode, 200);
    const del = await delegation(await guardian()); const q = await qr(v, del); await mutate.restricted(g); await verifyP(v); const h = await handoffV(d, v);
    note(`S4b QR -> ${code(q)} valid=${q.json().valid}; original guardian restricted; handoff -> ${code(h)}`); assert.equal(code(h), '403/AUTHORIZATION_INVALID');
  });

  // ---------------- races (pg authoritative)
  async function rounds(label: string, n: number, k: number) {
    const hist: Record<string, number> = {}; let fv = 0; const bad: string[] = []; const fiveAt: string[] = []; let overwritten = 0, mixedRounds = 0, gWins = 0, dWins = 0, none = 0, handoffsOk = 0;
    for (let i = 0; i < n; i++) {
      const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); const a = await arrive(v, g); assert.equal(a.statusCode, 200, a.body);
      const dels: string[] = []; for (let j = 1; j < k; j++) dels.push(await delegation(await guardian()));
      const fire = (j: number) => j === 0
        ? (async () => { const r = await gReserve(v); if (!ok(r)) return [r]; return [r, await gCommit(String(r.json().reservationId))]; })()
        : (async () => { const q = await qr(v, dels[j - 1]); const r = await reserve(dels[j - 1], v); if (!ok(r)) return [q, r]; return [q, r, await dCommitK(dels[j - 1], String(r.json().reservationId))]; })();
      let rs: any[]; try { rs = await TO(Promise.all(Array.from({ length: k }, (_, j) => fire(j)))); } catch (e) { bad.push(`#${i} ${(e as Error).message}`); continue; }
      const flat = rs.flat(); fv += five(flat); for (const r of flat) if (r && r.statusCode >= 500) fiveAt.push(String(r.raw?.req?.url ?? "?").replace(/[0-9a-f-]{36}/g, ":id")); for (const r of flat) { const c = code(r); hist[c] = (hist[c] ?? 0) + 1; }
      const p = await vp(v); if (p?.delegation_id) overwritten++; const m = await mixed(v); if (m) mixedRounds++;
      const cs = (await resRows(v)).filter((r: any) => r.release_commit_id);
      if (cs.length > 1) bad.push(`#${i} DOUBLE COMMIT`); if (cs.length === 0) none++; else if (cs[0].guardian_user_id) gWins++; else dWins++;
      for (const del of dels) { const dr = await db.get(`SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`, [del]); const won = cs.find((c: any) => String(c.delegation_id) === del);
        if (!won && dr.state === 'consumed') bad.push(`#${i} delegation consumed without its commit`); }
      if (cs.length === 1) { await verifyP(v); const h = await handoffV(d, v); if (ok(h)) { handoffsOk++; if (h.json().releaseCommitId !== String(cs[0].release_commit_id)) bad.push(`#${i} handoff commit mismatch`); } else bad.push(`#${i} winner handoff ${code(h)}`); }
      if (await xorBad()) bad.push(`#${i} XOR`);
    }
    note(`${label} rounds=${n} x${k} histogram=${JSON.stringify(hist)} 5xx=${fv} commits guardian=${gWins} delegate=${dWins} none=${none} handoffsOk=${handoffsOk} guardianRowOverwrittenRounds=${overwritten} mixedBindingRounds=${mixedRounds} 5xxAt=${JSON.stringify(fiveAt)} bad=${bad.length} ${bad.slice(0, 6).join(' | ')}`);
    assert.equal(fv, 0); assert.deepEqual(bad, []);
    assert.equal(mixedRounds, 0, 'P2-101s port: NF-9b requires 0 mixed bindings');
  }
  it('R1 QR validate+delegate reserve/commit vs guardian reserve/commit (guardian already arrived) x2', () => rounds('R1 qr-vs-guardian', N2R, 2));
  it('R2 same, with two delegates x3', () => rounds('R2 qr-vs-guardian', N3R, 3));
  /** R3: no party recorded yet; guardian arrival races delegate QR validate(s) (both take the INSERT path). */
  async function freshRounds(label: string, n: number, k: number) {
    const hist: Record<string, number> = {}; let fv = 0; const fiveAt: string[] = []; const bad: string[] = []; let partyNone = 0, partyG = 0, partyD = 0;
    for (let i = 0; i < n; i++) {
      const v = await visit(); await dismissal(ENH(), v); const g = await guardian(); const dels: string[] = []; for (let j = 1; j < k; j++) dels.push(await delegation(await guardian()));
      let rs: any[]; try { rs = await TO(Promise.all(Array.from({ length: k }, (_, j) => (j === 0 ? arrive(v, g) : qr(v, dels[j - 1]))))); } catch (e) { bad.push(`#${i} ${(e as Error).message}`); continue; }
      for (const r of rs) { const c = code(r); hist[c] = (hist[c] ?? 0) + 1; if (r.statusCode >= 500) { fv++; fiveAt.push(String(r.raw?.req?.url ?? '?').replace(/[0-9a-f-]{36}/g, ':id')); } }
      const p = await vp(v); if (!p) partyNone++; else if (p.delegation_id) partyD++; else partyG++;
      if (await vpCount(v) > 1) bad.push(`#${i} two party rows`);
      for (const del of dels) { const dr = await db.get(`SELECT state FROM delegation WHERE id = ?`, [del]); if (dr.state === 'consumed') bad.push(`#${i} consumed by validate`); }
    }
    note(`${label} rounds=${n} x${k} histogram=${JSON.stringify(hist)} 5xx=${fv} 5xxAt=${JSON.stringify(fiveAt)} finalParty guardian=${partyG} delegate=${partyD} none=${partyNone} bad=${bad.length} ${bad.slice(0, 6).join(' | ')}`);
    assert.deepEqual(bad, []); assert.equal(fv, 0, `5xx on concurrent first-party recording: ${JSON.stringify(fiveAt)}`);
  }
  it('R3 fresh visit: guardian arrival vs delegate QR validate x2', () => freshRounds('R3 arrival-vs-qr', N2R, 2));
  it('R4 fresh visit: guardian arrival vs two delegate QR validates x3', () => freshRounds('R4 arrival-vs-qr', N3R, 3));
});

