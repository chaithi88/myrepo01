/** P2-088s independent re-check of R-1 / R-2 / R-3 / OPEN-1 on P2-086 tip 7b5e387. Helpers derived from the P2-084s
 * release probe. Synthetic/local only, not product code. PROBE_DRIVER=sqljs|pglite|pg (pg = throwaway TCP via probe-db). */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2088s3/services/cloud-api';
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
const inj = (url: string, a: string, body: unknown) => app.inject({ method: 'POST', url, headers: authHeaders(a, IDS.schoolOak, randomUUID()), payload: body as object });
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
  return inj('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: v });
}
const reserve = (d: string, v: string) => inj(`/v1/delegations/${d}/reserve-release`, IDS.userOakRcc, { studentId: IDS.studentJordan, sessionId: ENH(), visitId: v, authorizationRevision: 1, edgeEpoch: 1 });
const commit = (d: string, rid: string) => inj(`/v1/delegations/${d}/commit-consumption`, IDS.userOakRcc, { reservationId: rid });
const verify = (v: string) => inj(`/v1/visits/${v}/driver-verifications`, IDS.userOakVerifier, { driverPersonId: 'p2088s-person', approvedMethod: 'visual_id', authorizationRevision: 1 });
const handoff = (d: string, v: string, extra: object = {}, ver = 1) => inj(`/v1/dismissals/${d}/handoff`, IDS.userOakRcc, { expectedVersion: ver, visitId: v, ...extra });
const arrive = (v: string, g: string) => inj(`/v1/visits/${v}/guardian-arrival`, IDS.userOakRcc, { studentId: IDS.studentJordan, guardianUserId: g });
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
  app.inject({ method: 'POST', url: `/v1/visits/${v}/students/${s}/reserve-release`, headers: authHeaders(actor, school, key), payload: body });
const gCommit = (rid: string, actor = RCC, school = IDS.schoolOak, key = randomUUID(), body: any = {}) =>
  app.inject({ method: 'POST', url: `/v1/release-reservations/${rid}/commit-consumption`, headers: authHeaders(actor, school, key), payload: body });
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

describe(`P2-088s guardian reserve/commit (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready();
    if (DRIVER === 'pg') { const p = await db.get(`SELECT inet_server_port() AS p, current_database() AS d`); note(`PG-GUARD port=${p.p} db=${p.d}`); assert.notEqual(Number(p.p), 5432); assert.ok(!/rideguard_cloud/.test(p.d)); } });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('I1 OPEN-1 guardian path: arrival -> reserve -> commit -> verify -> handoff -> confirm 200; binding + D7/D8', async () => {
    const v = await visit(); const x = await guardianCommit(v);
    const row = await db.get(`SELECT * FROM release_reservation WHERE id = ?`, [x.rid]);
    const vp = await db.get(`SELECT id, guardian_user_id FROM visit_party WHERE visit_id = ?`, [v]);
    note(`I1 reserve=${code(x.r)} keys=${Object.keys(x.r.json()).sort()} partyType=${x.r.json().partyType} commit=${code(x.c)} delegationState=${x.c.json().delegationState}`);
    note(`I1 row guardian=${row.guardian_user_id === x.g} delegation_id=${row.delegation_id} student=${row.student_id === IDS.studentJordan} visit=${row.visit_id === v} session=${row.session_id === ENH()} school=${row.school_id === IDS.schoolOak} visit_party=${row.visit_party_id === vp.id} authz_rev=${row.authorization_revision}`);
    assert.equal(row.guardian_user_id, x.g); assert.equal(row.delegation_id, null); assert.equal(row.visit_party_id, vp.id); assert.equal(Number(row.authorization_revision), 0);
    assert.ok(!JSON.stringify(x.r.json()).includes(x.g) && !JSON.stringify(x.c.json()).includes(x.g), 'D7 guardianUserId echoed');
    const aud = await db.all(`SELECT action FROM audit_event WHERE entity_id = ?`, [x.rid]); const ob = await db.all(`SELECT id FROM outbox_event WHERE payload_json LIKE ?`, [`%${x.rid}%`]).catch(() => []);
    note(`I1 audit actions=${aud.map((a: any) => a.action)} outbox_rows=${ob.length}`);
    await verify(v); const h = await handoff(x.d, v); note(`I1 handoff -> ${code(h)} commitMatches=${h.json().releaseCommitId === x.commitId}`); assert.equal(h.statusCode, 200, h.body); assert.equal(h.json().releaseCommitId, x.commitId);
    const cf = await inj(`/v1/dismissals/${x.d}/confirm-physical-handoff`, RCC, { expectedVersion: h.json().version, releaseCommitId: x.commitId }); note(`I1 confirm -> ${code(cf)}`); assert.equal(cf.statusCode, 200, cf.body);
    await db.run(`UPDATE student_dismissal SET session_id = ? WHERE id = ?`, [await session('ENHANCED_SECURITY'), x.d]);
    const v2 = await visit(); const y = await guardianCommit(v2); await verify(v2);
    await refused('I1 handoff with random delegationId on guardian commit', () => handoff(y.d, v2, { delegationId: randomUUID() }), '403/AUTHORIZATION_INVALID');
  });
  it('I1b Q-B revision: guardian row stores 0 for any sent value; stale/mismatched value grants nothing; delegate route still rejects revision mismatch', async () => {
    for (const rev of [999, -5, 0]) {
      const v = await visit(); await dismissal(ENH(), v); const g = await guardian(); await arrive(v, g);
      const r = await gReserve(v, IDS.studentJordan, RCC, { sessionId: ENH(), authorizationRevision: rev, edgeEpoch: 1 });
      const row = r.statusCode === 200 ? await db.get(`SELECT authorization_revision FROM release_reservation WHERE id = ?`, [r.json().reservationId]) : null;
      note(`I1b rev=${rev} reserve -> ${code(r)} stored=${row?.authorization_revision}`); if (row) assert.equal(Number(row.authorization_revision), 0);
    }
    const v = await visit(); await dismissal(ENH(), v); const del = await delegation(await guardian()); assert.equal((await qr(v, del)).json().valid, true);
    const r = await inj(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: IDS.studentJordan, sessionId: ENH(), visitId: v, authorizationRevision: 0, edgeEpoch: 1 });
    note(`I1b delegate route revision 0 (grant rev 1) -> ${code(r)}`); assert.notEqual(r.statusCode, 200);
    const r2 = await gReserve(v, IDS.studentJordan, RCC, { sessionId: ENH(), authorizationRevision: 0, edgeEpoch: 1 });
    note(`I1b party-neutral route on delegate party with revision 0 -> ${code(r2)} stored=${r2.statusCode === 200 ? (await db.get(`SELECT authorization_revision FROM release_reservation WHERE id = ?`, [r2.json().reservationId])).authorization_revision : '-'}`);
    const minRev = await db.get(`SELECT MIN(authorization_revision) AS m FROM delegation`); note(`I1b min delegation.authorization_revision=${minRev.m} (0 never a delegate revision)`);
  });
  it('I2 NF-1: guardian arrival cannot spend another guardian\'s delegation; delegation without QR party refused; party swaps refused; no write', async () => {
    const v = await visit(); await dismissal(ENH(), v); const g = await guardian(); await arrive(v, g); const other = await delegation(await guardian());
    await refused('I2 reserve other guardian delegation after guardian arrival', () => reserve(other, v), '409/VISIT_MISMATCH');
    const v2 = await visit(); await dismissal(ENH(), v2); const del2 = await delegation(await guardian());
    await refused('I2 reserve delegation with no visit_party (no QR)', () => reserve(del2, v2), '409/VISIT_MISMATCH');
    await refused('I2 party-neutral reserve with no visit_party', () => gReserve(v2), '409/VISIT_MISMATCH');
    // delegate recorded (A), staff tries delegation B
    const v3 = await visit(); await dismissal(ENH(), v3); const dA = await delegation(await guardian()); const dB = await delegation(await guardian()); assert.equal((await qr(v3, dA)).json().valid, true);
    await refused('I2 reserve delegation B when A is recorded', () => reserve(dB, v3), '409/VISIT_MISMATCH');
    // guardian reservation, then visit_party swapped to delegate (Q3 overwrite simulation) -> commit refused
    const v4 = await visit(); await dismissal(ENH(), v4); const g4 = await guardian(); await arrive(v4, g4); const r4 = await gReserve(v4); const rid4 = String(r4.json().reservationId); const d4 = await delegation(await guardian());
    await db.run(`UPDATE visit_party SET guardian_user_id = NULL, delegation_id = ? WHERE visit_id = ?`, [d4, v4]);
    await refused('I2 guardian reservation, party now delegate -> party-neutral commit', () => gCommit(rid4), '409/VISIT_MISMATCH');
    await refused('I2 guardian reservation via delegation commit route', () => commit(d4, rid4), r4.statusCode === 200 ? '404/RESERVATION_UNKNOWN' : 'x').catch(async () => { const r = await commit(d4, rid4); note(`I2 guardian rid on delegation route -> ${code(r)}`); assert.notEqual(r.statusCode, 200); });
    // delegate reservation, then party swapped to guardian
    const v5 = await visit(); await dismissal(ENH(), v5); const d5 = await delegation(await guardian()); assert.equal((await qr(v5, d5)).json().valid, true); const r5 = await reserve(d5, v5); const rid5 = String(r5.json().reservationId); const g5 = await guardian();
    await db.run(`UPDATE visit_party SET delegation_id = NULL, guardian_user_id = ? WHERE visit_id = ?`, [g5, v5]);
    await refused('I2 delegate reservation, party now guardian -> party-neutral commit', () => gCommit(rid5), '409/VISIT_MISMATCH');
    await refused('I2 delegate reservation, party now guardian -> delegation commit', () => commit(d5, rid5), '409/VISIT_MISMATCH');
  });
  for (const m of ['restricted', 'expired', 'unlinked']) {
    it(`I3 NF-2 (${m} after commit): guardian + creator refused at handoff, no write, reservation kept (D9)`, async () => {
      const v = await visit(); const x = await guardianCommit(v); await mutate[m](x.g); await verify(v);
      await refused(`I3 guardian ${m} after commit -> handoff`, () => handoff(x.d, v), '403/AUTHORIZATION_INVALID');
      const kept = await db.get(`SELECT release_commit_id FROM release_reservation WHERE id = ?`, [x.rid]); assert.equal(String(kept.release_commit_id), x.commitId);
      const v2 = await visit(); const y = await realCommit(v2); await mutate[m](y.g); await verify(v2);
      await refused(`I3 creator ${m} after commit -> handoff`, () => handoff(y.d, v2), '403/AUTHORIZATION_INVALID');
      const ra = await db.all(`SELECT id FROM audit_event WHERE action LIKE 'release.%' AND outcome <> 'success'`); note(`I3 refusal audit rows (release.*, non-success)=${ra.length}`);
    });
  }
  it('I4 restricted/expired/unlinked vs unknown/no-party: same shape at reserve and commit; no detail', async () => {
    const shapes: Record<string, string> = {};
    for (const m of ['restricted', 'expired', 'unlinked']) {
      const v = await visit(); await dismissal(ENH(), v); const g = await guardian(); await arrive(v, g); await mutate[m](g);
      const r = await refused(`I4 reserve ${m}`, () => gReserve(v), '409/VISIT_MISMATCH'); shapes[`reserve-${m}`] = bodyNoIds(r);
      const v2 = await visit(); await dismissal(ENH(), v2); const g2 = await guardian(); await arrive(v2, g2); const rr = await gReserve(v2); await mutate[m](g2);
      const c = await refused(`I4 commit ${m} (restricted between reserve and commit)`, () => gCommit(String(rr.json().reservationId)), '409/VISIT_MISMATCH'); shapes[`commit-${m}`] = bodyNoIds(c);
    }
    const v = await visit(); await dismissal(ENH(), v); const r = await refused('I4 reserve no party (unknown guardian)', () => gReserve(v), '409/VISIT_MISMATCH'); shapes['reserve-noparty'] = bodyNoIds(r);
    const vU = await visit(); await dismissal(ENH(), vU); await db.run(`INSERT INTO visit_party (id, tenant_id, school_id, visit_id, student_id, guardian_user_id) VALUES (?, ?, ?, ?, ?, ?)`, [randomUUID(), IDS.tenant, IDS.schoolOak, vU, IDS.studentJordan, IDS.userOakTeacher]).catch((e: Error) => note(`I4 forge unknown-guardian party failed: ${e.message.slice(0, 80)}`));
    const ru = await gReserve(vU); shapes['reserve-unrelated-user-party'] = bodyNoIds(ru);
    for (const [k, s] of Object.entries(shapes)) note(`I4 shape ${k} = ${s}`);
    const ineligible = ['reserve-restricted', 'reserve-expired', 'reserve-unlinked', 'commit-restricted', 'commit-expired', 'commit-unlinked'].map((k) => shapes[k]); assert.equal(new Set(ineligible).size, 1, 'restricted distinguishable from other ineligible');
    // timing (informational): 10 reserve attempts each, restricted vs unlinked
    for (const m of ['restricted', 'unlinked']) { const ts: number[] = []; for (let i = 0; i < 10; i++) { const vv = await visit(); const g = await guardian(); await arrive(vv, g); await mutate[m](g); const t = performance.now(); await gReserve(vv); ts.push(performance.now() - t); } ts.sort((a, b) => a - b); note(`I4 timing ${m} median_ms=${ts[5].toFixed(1)}`); }
  });
  it('I4b check order: role/cross-school refusals precede party resolution (restricted and eligible look the same)', async () => {
    const pine = IDS.userPineRcc; const roles: Record<string, string> = { guardian: IDS.userOakGuardianAvery, teacher: IDS.userOakTeacher, verifier: IDS.userOakVerifier, device: await roleUser(['device_adapter']), rcc_remote: await roleUser(['rcc_operator']) };
    for (const m of ['eligible', 'restricted']) {
      const v = await visit(); await dismissal(ENH(), v); const g = await guardian(); await arrive(v, g); if (m === 'restricted') await mutate.restricted(g);
      for (const [n, u] of Object.entries(roles)) { const r = await refused(`I4b ${m} role=${n} reserve`, () => gReserve(v, IDS.studentJordan, u), '403/ROLE_DENIED'); void r; }
      await refused(`I4b ${m} Pine staff, Oak header`, () => gReserve(v, IDS.studentJordan, pine), '403/CROSS_SCHOOL_DENIED');
      const p = await gReserve(v, IDS.studentJordan, pine, undefined, IDS.schoolPine); note(`I4b ${m} Pine staff on Oak visit (Pine header) -> ${code(p)} ${bodyNoIds(p)}`); assert.ok([403, 404].includes(p.statusCode));
    }
  });
  it('I5 cross-school: Pine student on Oak visit, Pine guardian arrival, Pine commit of Oak reservation, no write', async () => {
    const v = await visit(); await dismissal(ENH(), v); const g = await guardian(); await arrive(v, g); const r = await gReserve(v); const rid = String(r.json().reservationId);
    const pc = await refused('I5 Pine staff commit Oak reservation (Pine header)', () => gCommit(rid, IDS.userPineRcc, IDS.schoolPine), '404/RESERVATION_UNKNOWN').catch(async () => { const x = await gCommit(rid, IDS.userPineRcc, IDS.schoolPine); note(`I5 Pine commit alt -> ${code(x)}`); assert.ok([403, 404].includes(x.statusCode)); return x; }); void pc;
    await refused('I5 Pine staff commit Oak reservation (Oak header)', () => gCommit(rid, IDS.userPineRcc), '403/CROSS_SCHOOL_DENIED');
    const pr = await gReserve(v, IDS.studentCarol); note(`I5 Pine student on Oak visit -> ${code(pr)}`); assert.equal(pr.statusCode, 409);
    const pa = await arrive(await visit(), IDS.userPineGuardian); note(`I5 Pine guardian arrival on Oak visit -> ${code(pa)}`); assert.notEqual(pa.statusCode, 200);
    const nf = await gReserve(randomUUID()); note(`I5 unknown visit -> ${code(nf)}`); assert.equal(nf.statusCode, 404);
    const bad = await gReserve('not-a-uuid'); note(`I5 non-UUID visit -> ${code(bad)}`); assert.equal(bad.statusCode, 404);
    const badc = await gCommit('not-a-uuid'); note(`I5 non-UUID reservation commit -> ${code(badc)}`); assert.equal(badc.statusCode, 404);
  });
  it('I6 migration 0018: XOR + unique enforced by raw inserts', async () => {
    const v = await visit(); const x = await guardianCommit(v);
    const ins = (del: string | null, g: string | null, commitId: string | null) => db.run(`INSERT INTO release_reservation (id, tenant_id, school_id, session_id, delegation_id, guardian_user_id, student_id, visit_id, authorization_revision, edge_epoch, idempotency_key, expires_at, release_commit_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, '2099-01-01T00:00:00.000Z', ?)`, [randomUUID(), IDS.tenant, IDS.schoolOak, ENH(), del, g, IDS.studentJordan, v, `p2088s-${randomUUID()}`, commitId]).then(() => 'INSERTED', (e: Error) => `REJECTED ${e.message.slice(0, 90)}`);
    const del = await delegation(x.g);
    const both = await ins(del, x.g, null); const none = await ins(null, null, null); const dup = await ins(null, x.g, randomUUID()); const ok = await ins(null, x.g, null);
    note(`I6 both-set -> ${both}`); note(`I6 neither-set -> ${none}`); note(`I6 second committed row same session/student/visit -> ${dup}`); note(`I6 control guardian-only uncommitted -> ${ok}`);
    assert.match(both, /REJECTED/); assert.match(none, /REJECTED/); assert.match(dup, /REJECTED/); assert.equal(ok, 'INSERTED');
  });
  it('I7 Q-F replays: same key -> replay:true, nothing new written; same key different body -> refused; key reused on another visit/student', async () => {
    const v = await visit(); await dismissal(ENH(), v); const g = await guardian(); await arrive(v, g); const key = randomUUID();
    const body = { sessionId: ENH(), authorizationRevision: 1, edgeEpoch: 1 };
    const r1 = await gReserve(v, IDS.studentJordan, RCC, body, IDS.schoolOak, key);
    const b = await snap(); const r2 = await gReserve(v, IDS.studentJordan, RCC, body, IDS.schoolOak, key); const ch = diff(b, await snap());
    note(`I7 reserve replay -> ${code(r2)} replay=${r2.json().replay} sameId=${r2.json().reservationId === r1.json().reservationId} changed=[${ch}]`); assert.equal(r2.json().replay, true); assert.deepEqual(ch, []);
    await refused('I7 reserve same key different body', () => gReserve(v, IDS.studentJordan, RCC, { ...body, authorizationRevision: 2 }, IDS.schoolOak, key), '409/IDEMPOTENCY_KEY_REUSE').catch(async () => { const x = await gReserve(v, IDS.studentJordan, RCC, { ...body, authorizationRevision: 2 }, IDS.schoolOak, key); note(`I7 diff-body alt -> ${code(x)}`); assert.equal(x.statusCode, 409); });
    // same key, other visit/student (route target differs -> not a route replay; service-level key lookup is school-wide)
    const vB = await visit(ENH(), [IDS.studentAlice]); const gB = await guardian(IDS.studentAlice); await inj(`/v1/visits/${vB}/guardian-arrival`, RCC, { studentId: IDS.studentAlice, guardianUserId: gB });
    const bb = await snap(); const x = await gReserve(vB, IDS.studentAlice, RCC, body, IDS.schoolOak, key); const chx = diff(bb, await snap());
    note(`I7 same key, other visit+student -> ${code(x)} replay=${x.json().replay} returnedStudent=${x.json().studentId === IDS.studentAlice ? 'alice(own)' : x.json().studentId === IDS.studentJordan ? 'JORDAN(other request)' : x.json().studentId} changed=[${chx}]`);
    const xo = await gReserve(v, IDS.studentJordan, await roleUser(['pickup_staff']), body, IDS.schoolOak, key); note(`I7 same key, other pickup_staff actor, same target -> ${code(xo)} replay=${xo.json().replay}`);
    const xp = await gReserve(v, IDS.studentJordan, IDS.userPineRcc, body, IDS.schoolPine, key); note(`I7 same key from Pine school -> ${code(xp)} ${bodyNoIds(xp)}`); assert.notEqual(xp.statusCode, 200);
    // commit replay; then replay after consumption / after restriction
    const rid = String(r1.json().reservationId); const ck = randomUUID(); const c1 = await gCommit(rid, RCC, IDS.schoolOak, ck);
    const bc = await snap(); const c2 = await gCommit(rid, RCC, IDS.schoolOak, ck); const chc = diff(bc, await snap());
    note(`I7 commit replay -> ${code(c2)} replay=${c2.json().replay} sameCommit=${c2.json().releaseCommitId === c1.json().releaseCommitId} changed=[${chc}]`); assert.equal(c2.json().replay, true); assert.deepEqual(chc, []);
    await refused('I7 commit same reservation new key (consumed)', () => gCommit(rid), '409/ALREADY_CONSUMED');
    await mutate.restricted(g); const c3 = await gCommit(rid, RCC, IDS.schoolOak, ck); note(`I7 commit replay after restriction -> ${code(c3)} replay=${c3.json().replay} (stored body; handoff rechecks)`);
    const d = (await db.get(`SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ? AND release_commit_id IS NULL`, [ENH(), IDS.studentJordan])).id; await verify(v);
    await refused('I7 handoff after replayed commit with restricted guardian', () => handoff(d, v), '403/AUTHORIZATION_INVALID');
    // expired reservation replay
    const ve = await visit(); await dismissal(ENH(), ve); await arrive(ve, await guardian()); const ek = randomUUID(); const re = await gReserve(ve, IDS.studentJordan, RCC, body, IDS.schoolOak, ek);
    await db.run(`UPDATE release_reservation SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?`, [re.json().reservationId]);
    const rer = await gReserve(ve, IDS.studentJordan, RCC, body, IDS.schoolOak, ek); note(`I7 reserve replay of expired reservation -> ${code(rer)} replay=${rer.json().replay} expiresAt(stored)=${rer.json().expiresAt}`);
    await refused('I7 commit expired reservation', () => gCommit(String(re.json().reservationId)), '409/RESERVATION_EXPIRED');
  });
  it('I8 cancel: non-UUID change request -> 404; wrong role/school/guardian refused; already-cancelled refused; no reservation cancel route', async () => {
    const g = await guardian();
    await refused('I8 non-UUID cancel (guardian)', () => inj(`/v1/pickup-plan-change-requests/not-a-uuid/cancel`, g, { expectedVersion: 1, reason: 'p2088s' }), '404/NOT_FOUND');
    await refused('I8 non-UUID cancel (admin)', () => inj(`/v1/pickup-plan-change-requests/1234/cancel`, IDS.userOakAdmin, { expectedVersion: 1, reason: 'p2088s' }), '404/NOT_FOUND');
    const cr = await inj(`/v1/pickup-plans/${IDS.studentJordan}/change-requests`, g, { schoolDate: SEED_SCHOOL_DATE, toMethod: 'bus', reason: 'P2-088s synthetic', forceCutoffClass: 'within-cutoff' }); note(`I8 create CR -> ${code(cr)} keys=${Object.keys(cr.json())}`);
    if (cr.statusCode === 200 || cr.statusCode === 201) {
      const j = cr.json(); const o = j.changeRequest ?? j; const id = String(o.id ?? o.changeRequestId); const ver = Number(o.version ?? 1); note(`I8 cr id=${id.slice(0,8)} ver=${ver} status=${o.status}`);
      const c = (u: string, s = IDS.schoolOak) => app.inject({ method: 'POST', url: `/v1/pickup-plan-change-requests/${id}/cancel`, headers: authHeaders(u, s, randomUUID()), payload: { expectedVersion: ver, reason: 'p2088s' } });
      for (const [n, u, s] of [['rcc', RCC, IDS.schoolOak], ['other guardian', await guardian(), IDS.schoolOak], ['pine guardian', IDS.userPineGuardian, IDS.schoolPine], ['pine guardian oak hdr', IDS.userPineGuardian, IDS.schoolOak], ['pine rcc', IDS.userPineRcc, IDS.schoolPine]] as const) {
        const b = await snap(); const r = await c(u, s); const ch = diff(b, await snap()).filter((k) => k !== 'idempotency_record'); note(`I8 cancel by ${n} -> ${code(r)} changed=[${ch}]`); assert.ok(r.statusCode >= 400 && r.statusCode < 500); assert.deepEqual(ch, []);
      }
      const ok = await c(g); note(`I8 cancel by owner -> ${code(ok)}`); const again = await c(g); note(`I8 cancel already-cancelled -> ${code(again)}`); assert.ok(again.statusCode >= 400 && again.statusCode < 500);
    }
    const rc = await inj(`/v1/release-reservations/${randomUUID()}/cancel`, RCC, {}); note(`I8 release-reservation cancel route -> ${code(rc)} (no such route)`); assert.equal(rc.statusCode, 404);
  });

  if (DRIVER === 'pg' || process.env.PROBE_RACES === '1') {
    const N = Math.max(ROUNDS, 12);
    it(`I9 races x${N}`, async () => {
      let doubleCommit = 0; const tally: Record<string, string[]> = { reserve: [], commit: [], gvd: [], handoff: [], restrict: [] };
      for (let i = 0; i < N; i++) {
        // double guardian reserve (different keys) then commit both
        let v = await visit(); let d = await dismissal(ENH(), v); let g = await guardian(); await arrive(v, g);
        const rs = await Promise.all([gReserve(v), gReserve(v)]); const ids = rs.filter((r) => r.statusCode === 200).map((r) => String(r.json().reservationId));
        const cs = await Promise.all(ids.map((id) => gCommit(id)));
        const committed = (await db.get(`SELECT COUNT(*) AS n FROM release_reservation WHERE visit_id = ? AND release_commit_id IS NOT NULL`, [v])).n;
        tally.reserve.push(`${rs.map(code)}|commits=${cs.map(code)}|committed=${committed}`); assert.equal(Number(committed), 1); assert.ok(![...rs, ...cs].some((r) => r.statusCode >= 500));
        // double commit same reservation, different keys
        v = await visit(); d = await dismissal(ENH(), v); await arrive(v, await guardian()); const r1 = await gReserve(v); const rid = String(r1.json().reservationId);
        const cc = await Promise.all([gCommit(rid), gCommit(rid)]);
        const stored = (await db.get(`SELECT release_commit_id FROM release_reservation WHERE id = ?`, [rid])).release_commit_id; const okIds = cc.filter((c) => c.statusCode === 200).map((c) => c.json().releaseCommitId);
        const commitAudits = (await db.all(`SELECT id FROM audit_event WHERE entity_id = ? AND action = 'release.commit'`, [rid])).length;
        tally.commit.push(`${cc.map(code).join(',')} wins=${okIds.length} storedMatches=${okIds.map((x: string) => x === String(stored)).join('/')} commitAudits=${commitAudits}`);
        if (okIds.length !== 1) doubleCommit++; assert.ok(!cc.some((c) => c.statusCode >= 500));

        // guardian commit vs delegate commit, same student same visit (party swapped after guardian reserve)
        v = await visit(); d = await dismissal(ENH(), v); await arrive(v, await guardian()); const gr = await gReserve(v); const del = await delegation(await guardian());
        await db.run(`UPDATE visit_party SET guardian_user_id = NULL, delegation_id = ? WHERE visit_id = ?`, [del, v]); const dr = await reserve(del, v);
        const gd = await Promise.all([gCommit(String(gr.json().reservationId)), commit(del, String(dr.json().reservationId))]); tally.gvd.push(gd.map(code).join(',')); assert.equal(gd.filter((c) => c.statusCode === 200).length, 1); assert.ok(!gd.some((c) => c.statusCode >= 500));
        // triple handoff, guardian path
        v = await visit(); const x = await guardianCommit(v); await verify(v);
        const hs = await Promise.all([handoff(x.d, v), handoff(x.d, v), handoff(x.d, v)]); tally.handoff.push(hs.map(code).join(',')); assert.equal(hs.filter((h) => h.statusCode === 200).length, 1); assert.ok(!hs.some((h) => h.statusCode >= 500));
        await db.run(`UPDATE student_dismissal SET session_id = ? WHERE id = ?`, [await session('ENHANCED_SECURITY'), x.d]);
        // commit racing restriction
        v = await visit(); d = await dismissal(ENH(), v); g = await guardian(); await arrive(v, g); const rr = await gReserve(v);
        const [cr] = await Promise.all([gCommit(String(rr.json().reservationId)), mutate.restricted(g)]); await verify(v); const hr = await handoff(d, v);
        tally.restrict.push(`commit=${code(cr)} handoff=${code(hr)}`); assert.notEqual(hr.statusCode, 200); assert.ok(cr.statusCode < 500);
        void d;
      }
      for (const [k, t] of Object.entries(tally)) note(`I9 ${k}: ${t.join(' ; ')}`);
      note(`I9 RESULT guardian same-reservation double-commit rounds with 2 wins=${doubleCommit}/${N}`);
      const dup = await dupAudit(); note(`I9 duplicate (entity, action, state_version) dismissal audit groups=${dup}`); assert.equal(dup, 0); assert.equal(doubleCommit, 0, 'guardian double commit: two 200s on one reservation');
      const resDup = await db.all(`SELECT entity_id, state_version, COUNT(*) AS n FROM audit_event WHERE entity_type = 'release_reservation' GROUP BY entity_id, state_version HAVING COUNT(*) > 1`); note(`I9 release_reservation audit entities sharing state_version (reserve+commit both =1)=${resDup.length}`);
    });
  }
});
