/** P2-088s2 round-2 recheck of Backend 79dcd0e: NF-4 / delegation VISIT_MISMATCH low / NF-5 / NF-7. Helpers copied from probe-p2088s.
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

describe(`P2-088s2 recheck (${DRIVER}) N2=${N2} N3=${N3}`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready(); });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('S0 guard: pg probe is on a throwaway port', async () => {
    if (DRIVER === 'pg') { const p = await db.get(`SELECT inet_server_port() AS p, current_database() AS d`); note(`S0 server port=${p.p} db=${p.d}`); assert.notEqual(Number(p.p), 5432); assert.ok(!/rideguard_cloud/.test(p.d)); }
  });

  it('S1 NF-4 races: guardian x2/x3, delegation route x2/x3, party-neutral delegate x2/x3', async () => {
    const out: Record<string, string[]> = {}; const bad: string[] = []; let five = 0, timeouts = 0;
    const run = async (name: string, n: number, k: number, setup: () => Promise<any>, fire: (x: any) => Promise<any>, auditExp: boolean) => {
      out[name] = [];
      for (let i = 0; i < n; i++) {
        const x = await setup();
        let rs: any[]; try { rs = await TO(Promise.all(Array.from({ length: k }, () => fire(x)))); } catch (e) { timeouts++; bad.push(`${name}#${i} ${(e as Error).message}`); continue; }
        five += rs.filter((r) => r.statusCode >= 500).length; await judge(`${name}#${i}`, rs, x.rid, auditExp, out[name], bad);
        if (x.del) { const dl = await db.get(`SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`, [x.del]); const st = (await db.get(`SELECT release_commit_id FROM release_reservation WHERE id = ?`, [x.rid])).release_commit_id; if (dl.state !== 'consumed' || String(dl.consumption_release_commit_id) !== String(st)) bad.push(`${name}#${i} delegation ${dl.state} ${String(dl.consumption_release_commit_id).slice(0, 8)} != ${String(st).slice(0, 8)}`); }
      }
    };
    await run('guardian-x2', N2, 2, gSetup, (x) => gCommit(x.rid), true);
    await run('guardian-x3', N3, 3, gSetup, (x) => gCommit(x.rid), true);
    await run('delegRoute-x2', N2, 2, dSetup, (x) => commit(x.del, x.rid), false);
    await run('delegRoute-x3', N3, 3, dSetup, (x) => commit(x.del, x.rid), false);
    await run('neutralDelegate-x2', N2, 2, dSetup, (x) => gCommit(x.rid), true);
    await run('neutralDelegate-x3', N3, 3, dSetup, (x) => gCommit(x.rid), true);
    await run('mixedRoutesDelegate-x2', N2, 2, dSetup, (() => { let t = 0; return (x: any) => (t++ % 2 ? commit(x.del, x.rid) : gCommit(x.rid)); })(), false);
    for (const [k, t] of Object.entries(out)) note(`S1 ${k} (${t.length}): ${t.join(' ; ')}`);
    note(`S1 RESULT bad=${bad.length} 5xx=${five} timeouts=${timeouts} ${bad.join(' | ')}`);
    assert.equal(five, 0); assert.equal(timeouts, 0); assert.deepEqual(bad, []);
  });

  it('S2 delegation-route VISIT_MISMATCH low: loser codes over N2 rounds', async () => {
    const losers: Record<string, number> = {};
    for (let i = 0; i < N2; i++) { const x = await dSetup(); const rs = await TO(Promise.all([commit(x.del, x.rid), commit(x.del, x.rid)])); for (const r of rs) if (r.statusCode !== 200) losers[code(r)] = (losers[code(r)] ?? 0) + 1; }
    note(`S2 loser code histogram ${JSON.stringify(losers)}`); assert.equal(losers['409/VISIT_MISMATCH'] ?? 0, 0); assert.deepEqual(Object.keys(losers), ['409/ALREADY_CONSUMED']);
  });

  it('S3 guardian commit vs delegate commit, same student (two reservations, one visit)', async () => {
    const out: string[] = []; let multi = 0, five = 0;
    for (let i = 0; i < N2; i++) {
      const v = await visit(); await dismissal(ENH(), v); await arrive(v, await guardian()); const gr = await gReserve(v); const del = await delegation(await guardian());
      await db.run(`UPDATE visit_party SET guardian_user_id = NULL, delegation_id = ? WHERE visit_id = ?`, [del, v]); const dr = await reserve(del, v);
      const rs = await TO(Promise.all([gCommit(String(gr.json().reservationId)), commit(del, String(dr.json().reservationId))]));
      const n = Number((await db.get(`SELECT COUNT(*) AS n FROM release_reservation WHERE visit_id = ? AND student_id = ? AND release_commit_id IS NOT NULL`, [v, IDS.studentJordan])).n);
      out.push(`${rs.map(code)} committed=${n}`); if (rs.filter((r) => r.statusCode === 200).length !== 1 || n !== 1) multi++; five += rs.filter((r) => r.statusCode >= 500).length;
    }
    note(`S3 ${out.join(' ; ')}`); note(`S3 RESULT bad=${multi} 5xx=${five}`); assert.equal(multi, 0); assert.equal(five, 0);
  });

  it('S4 deadlock: commit vs handoff, commit vs restriction write (guardian + delegate creator)', async () => {
    const out: string[] = []; const bad: string[] = [];
    for (let i = 0; i < N2; i++) {
      // commit vs handoff (verification first so handoff only depends on the commit)
      let x = await gSetup(); await verify(x.v);
      let rs: any[]; try { rs = await TO(Promise.all([gCommit(x.rid), handoff(x.d, x.v)])); } catch (e) { bad.push(`cvh#${i} ${(e as Error).message}`); continue; }
      const st = (await db.get(`SELECT release_commit_id FROM release_reservation WHERE id = ?`, [x.rid])).release_commit_id;
      out.push(`cvh ${rs.map(code)}`); if (rs.some((r) => r.statusCode >= 500) || rs[0].statusCode !== 200 || (rs[1].statusCode === 200 && !st)) bad.push(`cvh#${i} ${rs.map(code)}`);
      await db.run(`UPDATE student_dismissal SET session_id = ? WHERE id = ?`, [await session('ENHANCED_SECURITY'), x.d]);
      // commit vs restriction (guardian)
      x = await gSetup();
      try { const [c] = await TO(Promise.all([gCommit(x.rid), mutate.restricted(x.g)])); await verify(x.v); const h = await handoff(x.d, x.v); out.push(`cvr ${code(c)} handoff=${code(h)}`); if (c.statusCode >= 500 || h.statusCode === 200) bad.push(`cvr#${i} ${code(c)} ${code(h)}`); } catch (e) { bad.push(`cvr#${i} ${(e as Error).message}`); }
      // delegation-route commit vs creator restriction
      const y = await dSetup();
      try { const [c] = await TO(Promise.all([commit(y.del, y.rid), mutate.restricted(y.g)])); await verify(y.v); const h = await handoff(y.d, y.v); out.push(`dvr ${code(c)} handoff=${code(h)}`); if (c.statusCode >= 500) bad.push(`dvr#${i} ${code(c)}`); } catch (e) { bad.push(`dvr#${i} ${(e as Error).message}`); }
    }
    note(`S4 ${out.join(' ; ')}`); note(`S4 RESULT bad=${bad.length} ${bad.join(' | ')}`); assert.deepEqual(bad, []);
  });

  it('S5 NF-5 reserve idempotency scoping', async () => {
    const body = { sessionId: ENH(), authorizationRevision: 1, edgeEpoch: 1 };
    const x = await gSetup(); // rid with random key; build a keyed one
    const v = await visit(); await dismissal(ENH(), v); await arrive(v, await guardian()); const K = randomUUID();
    const r1 = await gReserve(v, IDS.studentJordan, RCC, body, IDS.schoolOak, K); assert.equal(r1.statusCode, 200, r1.body); const rid1 = String(r1.json().reservationId);
    const rp = await gReserve(v, IDS.studentJordan, RCC, body, IDS.schoolOak, K); note(`S5 same actor/key/body -> ${code(rp)} replay=${rp.json().replay} sameId=${rp.json().reservationId === rid1}`); assert.equal(rp.json().replay, true); assert.equal(rp.json().reservationId, rid1);
    const rb = await gReserve(v, IDS.studentJordan, RCC, { ...body, edgeEpoch: 2 }, IDS.schoolOak, K); note(`S5 same actor/key, different body -> ${code(rb)} leaksRid=${rb.body.includes(rid1)}`); assert.equal(rb.statusCode, 409); assert.ok(!rb.body.includes(rid1));
    const staff2 = await roleUser(['pickup_staff']);
    const ra = await gReserve(v, IDS.studentJordan, staff2, body, IDS.schoolOak, K); note(`S5 other staff same key -> ${code(ra)} replay=${ra.json().replay} leaksRid=${ra.body.includes(rid1)}`); assert.ok(!ra.body.includes(rid1)); assert.notEqual(ra.json().replay, true);
    const v2 = await visit(); await dismissal(ENH(), v2); await arrive(v2, await guardian());
    const rv = await gReserve(v2, IDS.studentJordan, RCC, body, IDS.schoolOak, K); note(`S5 same actor/key other visit -> ${code(rv)} leaksRid=${rv.body.includes(rid1)}`); assert.ok(!rv.body.includes(rid1)); assert.notEqual(rv.json().replay, true);
    const v3 = await visit(ENH(), [IDS.studentJordan, IDS.studentRiley]);
    const rs = await gReserve(v3, IDS.studentRiley, RCC, body, IDS.schoolOak, K); note(`S5 same actor/key other student -> ${code(rs)} leaksRid=${rs.body.includes(rid1)}`); assert.ok(!rs.body.includes(rid1)); assert.notEqual(rs.json().replay, true);
    const rx = await gReserve(v, IDS.studentJordan, IDS.userPineRcc, body, IDS.schoolPine, K); note(`S5 pine rcc same key/target -> ${code(rx)} leaksRid=${rx.body.includes(rid1)}`); assert.ok(rx.statusCode >= 400 && rx.statusCode < 500); assert.ok(!rx.body.includes(rid1));
    const rxo = await gReserve(v, IDS.studentJordan, IDS.userPineRcc, body, IDS.schoolOak, K); note(`S5 pine rcc oak header same key -> ${code(rxo)} leaksRid=${rxo.body.includes(rid1)}`); assert.ok(rxo.statusCode >= 400 && rxo.statusCode < 500); assert.ok(!rxo.body.includes(rid1));
    const stored = (await db.get(`SELECT idempotency_key FROM release_reservation WHERE id = ?`, [rid1])).idempotency_key; note(`S5 stored key namespaced=${String(stored).startsWith('p2088:')} rawKeyPresent=${String(stored).endsWith(K)}`);
    // concurrent same-key same-body (idempotency_record written after the tx)
    const v4 = await visit(); await dismissal(ENH(), v4); await arrive(v4, await guardian()); const K4 = randomUUID();
    const cc = await TO(Promise.all([gReserve(v4, IDS.studentJordan, RCC, body, IDS.schoolOak, K4), gReserve(v4, IDS.studentJordan, RCC, body, IDS.schoolOak, K4)]));
    const nres = Number((await db.get(`SELECT COUNT(*) AS n FROM release_reservation WHERE visit_id = ?`, [v4])).n);
    note(`S5 concurrent same-key reserve -> ${cc.map(code)} reservations=${nres} sameId=${cc[0].json().reservationId === cc[1].json().reservationId}`);
    for (const r of cc) if (r.statusCode >= 500) note(`S5 concurrent same-key 5xx body=${r.body}`);
    assert.ok(nres <= 1); void x;
  });

  it('S6 NF-7 state_version lifecycle', async () => {
    const x = await gSetup(); await gCommit(x.rid); await verify(x.v); const h = await handoff(x.d, x.v);
    const a = await relAudits(x.rid); const da = await db.all(`SELECT action, state_version FROM audit_event WHERE entity_id = ? ORDER BY recorded_at`, [x.d]);
    note(`S6 guardian reservation audits ${JSON.stringify(a)} handoff=${code(h)} dismissal audits ${JSON.stringify(da)}`);
    assert.deepEqual(a.map((r: any) => Number(r.state_version)), [1, 2]);
    const y = await dSetup(); await gCommit(y.rid); const b = await relAudits(y.rid); note(`S6 delegate(neutral commit) reservation audits ${JSON.stringify(b)}`);
    const z = await dSetup(); await commit(z.del, z.rid); const c = await relAudits(z.rid); note(`S6 delegation-route reserve+commit reservation audits ${JSON.stringify(c)} (delegation route writes none on release_reservation)`);
    const rc = await inj(`/v1/release-reservations/${x.rid}/cancel`, RCC, {}); note(`S6 reservation cancel route -> ${code(rc)} (no cancel lifecycle step exists)`);
    const dup = await db.all(`SELECT entity_id, state_version, COUNT(*) AS n FROM audit_event WHERE entity_type = 'release_reservation' GROUP BY entity_id, state_version HAVING COUNT(*) > 1`);
    const dupD = await dupAudit(); note(`S6 release_reservation dup (entity,state_version) groups across whole DB incl. earlier races=${dup.length}; dismissal dup groups=${dupD}`);
    assert.equal(dup.length, 0); assert.equal(dupD, 0);
  });

  it('S7 NF-5 residual: delegation-route reserve idempotency (authorizationProtocolService.ts:509-511) still (school_id, key) only', async () => {
    const a = await dSetup(); const K = randomUUID();
    const v = await visit(); await dismissal(ENH(), v); const del = await delegation(await guardian()); const q = await qr(v, del); assert.equal(q.json().valid, true, q.body);
    const body = { studentId: IDS.studentJordan, sessionId: ENH(), visitId: v, authorizationRevision: 1, edgeEpoch: 1 };
    const r1 = await app.inject({ method: 'POST', url: `/v1/delegations/${del}/reserve-release`, headers: authHeaders(RCC, IDS.schoolOak, K), payload: body }); assert.equal(r1.statusCode, 200, r1.body); const rid1 = String(r1.json().reservationId);
    const staff2 = await roleUser(['pickup_staff']);
    const v2 = await visit(); await dismissal(ENH(), v2); const del2 = await delegation(await guardian()); await qr(v2, del2);
    const r2 = await app.inject({ method: 'POST', url: `/v1/delegations/${del2}/reserve-release`, headers: authHeaders(staff2, IDS.schoolOak, K), payload: { ...body, visitId: v2 } });
    const leaked = r2.body.includes(rid1); const n2 = Number((await db.get(`SELECT COUNT(*) AS n FROM release_reservation WHERE delegation_id = ?`, [del2])).n);
    note(`S7 other staff, same key, other delegation/visit -> ${code(r2)} returnsFirstReservation=${leaked} returnedDelegation=${r2.json().delegationId === del ? 'FIRST' : r2.json().delegationId === del2 ? 'own' : '-'} reservationsForDel2=${n2}`);
    const r3 = await app.inject({ method: 'POST', url: `/v1/delegations/${del2}/reserve-release`, headers: authHeaders(staff2, IDS.schoolOak, randomUUID()), payload: { ...body, visitId: v2 } });
    note(`S7 same request with fresh key -> ${code(r3)} (delegate reservation still obtainable)`); void a;
  });
});
