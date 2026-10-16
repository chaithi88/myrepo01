/** P2-079s independent security review probes — Option A guardian arrival (P2-077/077b/078/078b).
 * Synthetic/local only. Not product code. PROBE_DRIVER=sqljs|pglite|pg (pg = throwaway TCP pg via QA harness;
 * never 5432/rideguard_cloud). Concurrency items only meaningful on pg (skipped elsewhere). */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2088s2/services/cloud-api';
const { seedSyntheticFixture, SEED_SCHOOL_DATE } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('./probe-db.mts');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const CONC = DRIVER === 'pg';
const ROUNDS = Number(process.env.PROBE_ROUNDS ?? 10);
const U = (n: string) => `33333333-3333-4333-8333-3333330790${n}`;
const PICKUP = U('01'), VERIFIER = U('02'), RCC = U('03'), ADMIN = U('04'), EXOP = U('05'), CLASS = U('06'), GROLE = U('07'), DEVICE = U('08'),
  DEACT_U = U('09'), DEACT_M = U('0a'), G2 = U('0b'), G_EXP = U('0c'), PINE_PICKUP = U('0d'), GPICK = U('0e');
const FLAGS = ['grantsPickupAuthority', 'confirmsHandoff', 'clearsHolds', 'authorizesExit', 'marksCollected'];
const LEAK = /restrictionDetail|restriction_ref|restrictionRef|synthetic-restricted|custody|late-restriction-p2079s/i;
let db: any, app: any;
const note = (s: string) => console.log(`PROBE[${DRIVER}] ${s}`);
const inj = (m: string, url: string, a: string | null, body?: unknown, school = IDS.schoolOak) =>
  app.inject({ method: m, url, headers: a ? authHeaders(a, school, randomUUID()) : { 'content-type': 'application/json' }, payload: body as object });
const arrive = (v: string, body: unknown, a: string | null = PICKUP, school?: string) => inj('POST', `/v1/visits/${v}/guardian-arrival`, a, body, school);
const list = (v: string, s: string, a: string | null = PICKUP, school?: string) => inj('GET', `/v1/visits/${v}/students/${s}/guardians`, a, undefined, school);
const code = (r: any) => { try { return `${r.statusCode}/${r.json()?.code ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; } };
const cnt = async (sql: string, p: unknown[] = []) => Number((await db.get(sql, p))?.c ?? 0);
const TABLES = ['visit_party', 'audit_event', 'outbox_event', 'idempotency_record', 'release_reservation', 'signal_command', 'driver_verification', 'batch_visit', 'delegation_claim', 'exception_case'];
async function snap() {
  const o: Record<string, unknown> = {};
  for (const t of TABLES) o[t] = await cnt(`SELECT COUNT(*) AS c FROM ${t}`);
  o.dismissals = JSON.stringify(await db.all(`SELECT id, state, version, visit_id, hold_reason FROM student_dismissal ORDER BY id`));
  o.visits = JSON.stringify(await db.all(`SELECT id, state, version FROM vehicle_visit ORDER BY id`));
  o.gsr = JSON.stringify(await db.all(`SELECT id, restriction_ref, effective_to FROM guardian_student_relationship ORDER BY id`));
  return o;
}
const diff = (a: any, b: any) => Object.keys(a).filter((k) => a[k] !== b[k]);
const J = (g = IDS.userOakGuardianAvery, s = IDS.studentJordan) => ({ studentId: s, guardianUserId: g });
let permsCol = 'permissions_json';
const permVal = (p: string[]) => (permsCol === 'permissions_json' ? JSON.stringify(p) : p);
async function user(id: string, roles: string[], school = IDS.schoolOak) {
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, `p2079s ${id.slice(-2)}`, `${id.slice(-8)}@synthetic.invalid`]);
  if (roles.length) await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, school, id, JSON.stringify(roles)]);
}
async function rel(g: string, s: string, o: { from?: string; to?: string | null; restriction?: string | null; school?: string } = {}) {
  const id = randomUUID();
  await db.run(`INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol}, effective_from, effective_to, restriction_ref)
    VALUES (?, ?, ?, ?, ?, 'school_roster', ?, ?, ?, ?)`, [id, IDS.tenant, o.school ?? IDS.schoolOak, g, s, permVal(['view_today']), o.from ?? '2026-09-01T00:00:00.000Z', o.to ?? null, o.restriction ?? null]);
  return id;
}
async function session(mode = 'ENHANCED_SECURITY', school = IDS.schoolOak) {
  const id = randomUUID();
  await db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, ?, 1, 'active', 1)`, [id, IDS.tenant, school, SEED_SCHOOL_DATE, mode]);
  return id;
}
async function visit(sid: string, student: string, school = IDS.schoolOak) {
  const id = randomUUID();
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [id, IDS.tenant, school, sid]);
  await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, student]);
  await db.run(`UPDATE student_dismissal SET visit_id = ? WHERE session_id = ? AND student_id = ?`, [id, sid, student]); // same as P2-077 test fixture
  return id;
}
async function delegation(student: string, creator: string) {
  const id = randomUUID(); const now = Date.now();
  await db.run(`INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
    VALUES (?, ?, ?, ?, 'P2079s Delegate', '+15555550790', ?, ?, ?, ?, 1, 'active', 1)`, [id, IDS.tenant, IDS.schoolOak, student, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator]);
  return id;
}
const reserve = (del: string, v: string) => inj('POST', `/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, { studentId: IDS.studentJordan, sessionId: IDS.sessionOakEnhanced, visitId: v, authorizationRevision: 1, edgeEpoch: 1 });

describe(`P2-079s guardian arrival (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => {
    db = await openProbeDb(R, DRIVER, seedSyntheticFixture);
    if (DRIVER !== 'sqljs') permsCol = 'permissions';
    if (DRIVER === 'pg') { const g = await db.get(`SELECT current_database() AS d, inet_server_port() AS p`); note(`connected db=${g.d} port=${g.p}`); assert.notEqual(Number(g.p), 5432); assert.ok(!/rideguard_cloud/.test(g.d)); }
    await user(PICKUP, ['pickup_staff']); await user(VERIFIER, ['enhanced_verifier']); await user(RCC, ['rcc_operator']); await user(ADMIN, ['school_admin']);
    await user(EXOP, ['exception_operator']); await user(CLASS, ['classroom_staff']); await user(GROLE, ['guardian']); await user(DEVICE, ['device_adapter']);
    await user(DEACT_U, ['pickup_staff']); await db.run(`UPDATE app_user SET deactivated_at = ? WHERE id = ?`, ['2026-10-01T00:00:00.000Z', DEACT_U]);
    await user(DEACT_M, ['pickup_staff']); await db.run(`UPDATE membership SET deactivated_at = ? WHERE user_id = ?`, ['2026-10-01T00:00:00.000Z', DEACT_M]);
    await user(PINE_PICKUP, ['pickup_staff'], IDS.schoolPine);
    await user(G2, []); await rel(G2, IDS.studentJordan);
    await user(G_EXP, []); await rel(G_EXP, IDS.studentJordan, { from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z' });
    await user(GPICK, ['guardian']); await rel(GPICK, IDS.studentJordan); // guardian-role user who is also a linked guardian
    app = await buildApp(db); await app.ready();
  });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('C1 arrival grants no authority (held dismissal, handoff, reserve w/o QR, signals)', async () => {
    const sid = await session('STANDARD'); const dis = randomUUID();
    await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version, hold_reason) VALUES (?, ?, ?, ?, ?, NULL, 'held', 3, 'Synthetic hold p2079s')`, [dis, IDS.tenant, IDS.schoolOak, sid, IDS.studentJordan]);
    const v = await visit(sid, IDS.studentJordan);
    await db.run(`UPDATE student_dismissal SET visit_id = ? WHERE id = ?`, [v, dis]);
    const b = await snap(); const r = await arrive(v, J()); const a = await snap();
    note(`C1 arrival on held visit -> ${code(r)} flags=${FLAGS.map((f) => r.json()[f]).join(',')} changed=[${diff(b, a).join(',')}]`);
    assert.equal(r.statusCode, 200); assert.deepEqual(diff(b, a).sort(), ['audit_event', 'visit_party']);
    for (const f of FLAGS) assert.equal(r.json()[f], false);
    const row = await db.get(`SELECT state, version, hold_reason FROM student_dismissal WHERE id = ?`, [dis]);
    note(`C1 dismissal after arrival = ${row.state}@${Number(row.version)} hold_reason kept=${row.hold_reason === 'Synthetic hold p2079s'}`);
    assert.equal(row.state, 'held');
    const b2 = await snap();
    const h = await inj('POST', `/v1/dismissals/${dis}/handoff`, PICKUP, { expectedVersion: 3, visitId: v });
    const ho = await inj('POST', `/v1/dismissals/${dis}/handoff`, VERIFIER, { expectedVersion: 3, visitId: v });
    note(`C1 handoff on held after arrival -> pickup ${code(h)}, verifier ${code(ho)}; changed=[${diff(b2, await snap()).join(',')}]`);
    assert.notEqual(h.statusCode, 200); assert.notEqual(ho.statusCode, 200); assert.deepEqual(diff(b2, await snap()), []);
    // Enhanced: guardian row alone (no delegation/QR) must not produce reservation, claim or signal
    const v2 = await visit(IDS.sessionOakEnhanced, IDS.studentJordan);
    const b3 = await snap(); const r2 = await arrive(v2, J(), VERIFIER); const a3 = await snap();
    note(`C1 enhanced arrival -> ${code(r2)} changed=[${diff(b3, a3).join(',')}] signal_command ${b3.signal_command}->${a3.signal_command} outbox ${b3.outbox_event}->${a3.outbox_event}`);
    assert.deepEqual(diff(b3, a3).sort(), ['audit_event', 'visit_party']);
  });

  it('C1b NOTE: guardian restricted AFTER arrival — family match (c1) still accepts the stale guardian row', async () => {
    const g = randomUUID(); await user(g, []); const relId = await rel(g, IDS.studentJordan);
    const v = await visit(IDS.sessionOakEnhanced, IDS.studentJordan);
    const del = await delegation(IDS.studentJordan, G2);
    const pre = await reserve(del, v);
    const a = await arrive(v, J(g));
    await db.run(`UPDATE guardian_student_relationship SET restriction_ref = 'late-restriction-p2079s' WHERE id = ?`, [relId]);
    const l = await list(v, IDS.studentJordan);
    const me = l.json().guardians.find((x: any) => x.guardianUserId === g);
    const again = await arrive(v, J(g));
    const post = await reserve(del, v);
    note(`C1b reserve before arrival ${code(pre)}; arrival ${code(a)}; restriction added; GET shows restricted=${me?.restricted} confirmable=${me?.confirmable} arrivalConfirmed=${me?.arrivalConfirmed} partyRecorded=${l.json().partyRecorded}; re-POST ${code(again)}; reserve now ${code(post)}`);
    // recorded, not asserted as pass/fail: behaviour documented in handoff
  });

  const roleCases: [string, string | null, string][] = [
    ['guardian', GROLE, '403/ROLE_DENIED'], ['device_adapter', DEVICE, '403/ROLE_DENIED'], ['rcc_operator-only', RCC, '403/ROLE_DENIED'],
    ['school_admin-only', ADMIN, '403/ROLE_DENIED'], ['classroom_staff', CLASS, '403/ROLE_DENIED'], ['exception_operator', EXOP, '403/ROLE_DENIED'],
    ['linked guardian w/ guardian role (self-report)', GPICK, '403/ROLE_DENIED'], ['seed guardian Avery (self)', IDS.userOakGuardianAvery, '403/ROLE_DENIED'],
    ['deactivated user', DEACT_U, '401/UNAUTHENTICATED'], ['deactivated membership', DEACT_M, null as any], ['unauthenticated', null, '401/UNAUTHENTICATED'],
  ];
  for (const [lbl, who, exp] of roleCases) it(`C2 role ${lbl}`, async () => {
    const v = await visit(IDS.sessionOakEnhanced, IDS.studentJordan);
    const b = await snap();
    const p = await arrive(v, J(lbl.includes('self') && who ? (who === GPICK ? GPICK : who) : IDS.userOakGuardianAvery), who);
    const g = await list(v, IDS.studentJordan, who);
    const changed = diff(b, await snap());
    note(`C2 ${lbl}: POST ${code(p)} GET ${code(g)} changed=[${changed.join(',')}]`);
    if (exp) { assert.equal(code(p), exp); assert.equal(code(g), exp); } else { assert.ok([401, 403].includes(p.statusCode)); assert.ok([401, 403].includes(g.statusCode)); }
    assert.deepEqual(changed, []); assert.doesNotMatch(p.body + g.body, LEAK);
  });
  it('C2 cross-school actor (Pine pickup_staff on Oak visit)', async () => {
    const v = await visit(IDS.sessionOakEnhanced, IDS.studentJordan); const b = await snap();
    const p = await arrive(v, J(), PINE_PICKUP, IDS.schoolPine); const g = await list(v, IDS.studentJordan, PINE_PICKUP, IDS.schoolPine);
    note(`C2 Pine pickup on Oak visit: POST ${code(p)} GET ${code(g)} changed=[${diff(b, await snap()).join(',')}]`);
    assert.equal(code(p), '403/CROSS_SCHOOL_DENIED'); assert.equal(code(g), '403/CROSS_SCHOOL_DENIED'); assert.deepEqual(diff(b, await snap()), []);
  });

  it('C3 restricted opaque: POST, GET, audit; GET never PICKUP_RESTRICTED; enumeration shape/timing', async () => {
    const v = await visit(IDS.sessionOakEnhanced, IDS.studentJordan);
    const b = await snap();
    const p = await arrive(v, J(IDS.userOakGuardianCasey));
    note(`C3 restricted POST -> ${code(p)} body=${p.body} changed=[${diff(b, await snap()).join(',')}]`);
    assert.equal(code(p), '409/PICKUP_RESTRICTED'); assert.doesNotMatch(p.body, LEAK); assert.deepEqual(diff(b, await snap()), []);
    const g = await list(v, IDS.studentJordan);
    const casey = g.json().guardians.find((x: any) => x.guardianUserId === IDS.userOakGuardianCasey);
    note(`C3 GET -> ${code(g)} casey=${JSON.stringify(casey)} keys=${[...new Set(g.json().guardians.flatMap((x: any) => Object.keys(x)))].join(',')}`);
    assert.equal(g.statusCode, 200); assert.doesNotMatch(g.body, LEAK); assert.doesNotMatch(g.body, /PICKUP_RESTRICTED|email|phone|permission/i);
    assert.deepEqual(casey, { guardianUserId: IDS.userOakGuardianCasey, displayName: casey.displayName, restricted: true, confirmable: false, arrivalConfirmed: false, displayHint: 'See office' });
    // GET across every state a guardian can be in: never PICKUP_RESTRICTED
    const codes = new Set<string>();
    for (const vv of [v, await visit(IDS.sessionOakEnhanced, IDS.studentJordan)]) for (const s of [IDS.studentJordan, IDS.studentAlice, randomUUID()]) codes.add(code(await list(vv, s)));
    note(`C3 GET codes across student states: ${[...codes].join(',')}`); assert.ok(![...codes].some((c) => c.includes('PICKUP_RESTRICTED')));
    const aud = await db.all(`SELECT action, reason, after_state FROM audit_event WHERE action = 'guardian_arrival_confirm'`);
    note(`C3 guardian_arrival_confirm audit rows=${aud.length} leak=${LEAK.test(JSON.stringify(aud))} restrictedAttemptAudited=${JSON.stringify(aud).includes(IDS.userOakGuardianCasey)}`);
    assert.doesNotMatch(JSON.stringify(aud), LEAK);
    // enumeration: unknown / expired / other-school / restricted / unlinked-at-school
    const pineOnly = randomUUID(); await user(pineOnly, []); await rel(pineOnly, IDS.studentAlice, { school: IDS.schoolPine });
    const unlinked = randomUUID(); await user(unlinked, []); await rel(unlinked, IDS.studentAlice);
    const cases: [string, string][] = [['unknown uuid', randomUUID()], ['expired', G_EXP], ['pine-only guardian', pineOnly], ['oak guardian of other student', unlinked], ['restricted', IDS.userOakGuardianCasey]];
    const ve = await visit(IDS.sessionOakEnhanced, IDS.studentJordan); // fresh visit bound to Jordan's dismissal
    for (const [lbl, gid] of cases) {
      const ts: number[] = []; let last: any;
      for (let i = 0; i < 25; i++) { const t0 = process.hrtime.bigint(); last = await arrive(ve, J(gid)); ts.push(Number(process.hrtime.bigint() - t0) / 1e6); }
      ts.sort((x, y) => x - y);
      note(`C3 enum ${lbl}: ${code(last)} msg="${last.json().message}" keys=${Object.keys(last.json()).join(',')} median_ms=${ts[12].toFixed(2)}`);
      assert.doesNotMatch(last.body, LEAK);
    }
  });

  it('C4 no parent/device writes to visit_party via any guardian-reachable route', async () => {
    const v = await visit(IDS.sessionOakEnhanced, IDS.studentJordan); const b = await snap();
    const urls = [`/v1/visits/${v}/guardian-arrival`, `/v1/visits/${v}/party`, `/v1/visits/${v}/visit-party`, `/v1/guardian/arrival`, `/v1/me/arrival`, `/v1/visits/${v}/arrive`];
    const out: string[] = [];
    for (const who of [IDS.userOakGuardianAvery, GROLE, DEVICE]) for (const u of urls) out.push(`${who.slice(-2)} ${u.replace(v, ':v')} ${code(await inj('POST', u, who, { ...J(), guardianUserId: IDS.userOakGuardianAvery }))}`);
    note(`C4 ${out.join(' | ')} changed=[${diff(b, await snap()).join(',')}]`);
    assert.deepEqual(diff(b, await snap()), []);
  });

  it('C5 QR overwrite of guardian row unchanged (Q3 open): documented', async () => {
    const del = await delegation(IDS.studentJordan, IDS.userOakGuardianAvery);
    const v = await visit(IDS.sessionOakEnhanced, IDS.studentJordan);
    const a = await arrive(v, J());
    const before = await db.get(`SELECT id, guardian_user_id, delegation_id, actor_role, source FROM visit_party WHERE visit_id = ?`, [v]);
    const token = `tok-${randomUUID()}`;
    await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, createHash('sha256').update(token).digest('hex')]);
    const q = await inj('POST', '/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: v });
    const rows = await db.all(`SELECT id, guardian_user_id, delegation_id, actor_role, source FROM visit_party WHERE visit_id = ?`, [v]);
    const g = await list(v, IDS.studentJordan); const re = await arrive(v, J());
    note(`C5 arrival ${code(a)} row=${JSON.stringify(before)} -> QR validate ${code(q)} -> rows=${JSON.stringify(rows)}; GET partyRecorded=${g.json().partyRecorded}; re-arrival ${code(re)}`);
    assert.equal(rows.length, 1); assert.equal(rows[0].guardian_user_id, null); assert.equal(String(rows[0].delegation_id), del);
  });

  it('C6 idempotent, conflict, cross-school, no-IdemKey semantics', async () => {
    const v = await visit(IDS.sessionOakEnhanced, IDS.studentJordan);
    const r1 = await arrive(v, J()); const b = await snap(); const r2 = await arrive(v, J()); const r3 = await arrive(v, J(), VERIFIER);
    note(`C6 idem: ${code(r1)} created=${r1.json().created} | ${code(r2)} created=${r2.json().created} sameRow=${r1.json().visitParty.id === r2.json().visitParty.id} | verifier ${code(r3)} actorRole=${r3.json().visitParty.actorRole} changed=[${diff(b, await snap()).join(',')}]`);
    assert.equal(r2.json().created, false); assert.deepEqual(diff(b, await snap()), []);
    assert.deepEqual({ ...r2.json(), created: true }, r1.json());
    // same "key" (no Idempotency-Key in contract) — header supplied with a different body
    const hk = randomUUID();
    const h1 = await app.inject({ method: 'POST', url: `/v1/visits/${v}/guardian-arrival`, headers: { ...authHeaders(PICKUP, IDS.schoolOak, randomUUID()), 'idempotency-key': hk }, payload: J() });
    const h2 = await app.inject({ method: 'POST', url: `/v1/visits/${v}/guardian-arrival`, headers: { ...authHeaders(PICKUP, IDS.schoolOak, randomUUID()), 'idempotency-key': hk }, payload: J(G2) });
    note(`C6 Idempotency-Key reuse w/ different body: ${code(h1)} then ${code(h2)} (contract has no Idempotency-Key; natural key (visit,student))`);
    assert.equal(code(h2), '409/VISIT_PARTY_CONFLICT');
    const b2 = await snap(); const c = await arrive(v, J(G2));
    note(`C6 conflict different guardian -> ${code(c)} changed=[${diff(b2, await snap()).join(',')}]`); assert.equal(code(c), '409/VISIT_PARTY_CONFLICT'); assert.deepEqual(diff(b2, await snap()), []);
    // cross-school visit / student / guardian
    const pineSid = await session('ENHANCED_SECURITY', IDS.schoolPine);
    const pineStudent = randomUUID();
    await db.run(`INSERT INTO student (id, tenant_id, school_id, display_name) VALUES (?, ?, ?, 'P2079s Pine Student')`, [pineStudent, IDS.tenant, IDS.schoolPine]).catch(async () => {
      await db.run(`INSERT INTO student (id, tenant_id, school_id, first_name, last_name) VALUES (?, ?, ?, 'P2079s', 'Pine')`, [pineStudent, IDS.tenant, IDS.schoolPine]); });
    const pv = await visit(pineSid, pineStudent, IDS.schoolPine);
    const b3 = await snap();
    const x1 = await arrive(pv, J()); const x2 = await arrive(v, { studentId: pineStudent, guardianUserId: IDS.userOakGuardianAvery }); const x3 = await arrive(v, J(IDS.userPineGuardian));
    const x4 = await list(pv, IDS.studentJordan); const x5 = await list(v, pineStudent);
    note(`C6 cross-school: pine visit ${code(x1)}, pine student ${code(x2)}, pine guardian ${code(x3)}, GET pine visit ${code(x4)}, GET pine student ${code(x5)} changed=[${diff(b3, await snap()).join(',')}]`);
    for (const r of [x1, x2, x3, x4, x5]) assert.equal(code(r), '403/CROSS_SCHOOL_DENIED');
    assert.deepEqual(diff(b3, await snap()), []);
  });

  it('C6 concurrent confirms: one winner (pg only)', { skip: !CONC }, async () => {
    let fails = 0;
    for (let i = 1; i <= ROUNDS; i++) {
      const v = await visit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const same = await Promise.all([arrive(v, J()), arrive(v, J(), VERIFIER), arrive(v, J())]);
      const rows = await cnt(`SELECT COUNT(*) AS c FROM visit_party WHERE visit_id = ?`, [v]);
      const aud = await cnt(`SELECT COUNT(*) AS c FROM audit_event a JOIN visit_party p ON a.entity_id = CAST(p.id AS TEXT) WHERE p.visit_id = ?`, [v]);
      const created = same.filter((r) => r.statusCode === 200 && r.json().created).length;
      const v2 = await visit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const mix = await Promise.all([arrive(v2, J()), arrive(v2, J(G2))]);
      const rows2 = await cnt(`SELECT COUNT(*) AS c FROM visit_party WHERE visit_id = ?`, [v2]);
      const mc = mix.map(code).sort();
      const ok = created === 1 && same.every((r) => r.statusCode === 200) && rows === 1 && aud === 1 && rows2 === 1 && mc.join() === ['200/ok', '409/VISIT_PARTY_CONFLICT'].sort().join();
      if (!ok) fails++;
      note(`C6 race round ${i}: same-guardian x3 [${same.map((r) => code(r) + (r.json().created ? '*' : '')).join(',')}] rows=${rows} audit=${aud}; diff-guardian [${mc.join(',')}] rows=${rows2} ${ok ? 'ok' : 'FAIL'}`);
    }
    note(`C6 race SUMMARY rounds=${ROUNDS} fails=${fails}`); assert.equal(fails, 0);
  });

  it('C7 authority flags constant false; injection / mass-assignment refused', async () => {
    const v = await visit(IDS.sessionOakEnhanced, IDS.studentJordan); const b = await snap();
    const inj7: Record<string, unknown>[] = [
      { ...J(), grantsPickupAuthority: true }, { ...J(), confirmsHandoff: true, clearsHolds: true }, { ...J(), authorizesExit: true, marksCollected: true },
      { ...J(), source: 'qr_validate' }, { ...J(), actorRole: 'school_admin' }, { ...J(), delegationId: randomUUID() }, { ...J(), schoolId: IDS.schoolPine },
      { ...J(), restrictionDetail: 'x' }, { ...J(), __proto__: { grantsPickupAuthority: true } } as any, JSON.parse(`{"studentId":"${IDS.studentJordan}","guardianUserId":"${IDS.userOakGuardianAvery}","__proto__":{"grantsPickupAuthority":true}}`),
      { ...J(), constructor: { prototype: { clearsHolds: true } } },
    ];
    const res: string[] = [];
    for (const body of inj7) { const r = await arrive(v, body); res.push(`${Object.keys(body).filter((k) => !['studentId', 'guardianUserId'].includes(k)).join('+') || '__proto__(literal)'}:${code(r)}${r.statusCode === 200 ? '[' + FLAGS.map((f) => r.json()[f]).join(',') + ']' : ''}`); if (r.statusCode === 200) for (const f of FLAGS) assert.equal(r.json()[f], false); }
    note(`C7 injection: ${res.join(' | ')}`);
    const ok = await arrive(v, J()); note(`C7 clean confirm ${code(ok)} flags=${FLAGS.map((f) => `${f}=${ok.json()[f]}`).join(',')}`);
    for (const f of FLAGS) assert.strictEqual(ok.json()[f], false);
    // after authorization exists (delegation reserved) the flags stay false
    const del = await delegation(IDS.studentJordan, G2); const rs = await reserve(del, v); const again = await arrive(v, J());
    note(`C7 after reserve ${code(rs)}: re-confirm ${code(again)} flags=${FLAGS.map((f) => again.json()[f]).join(',')}`);
    for (const f of FLAGS) assert.strictEqual(again.json()[f], false);
  });
});
