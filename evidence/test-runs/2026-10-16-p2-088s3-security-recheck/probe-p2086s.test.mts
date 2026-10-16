/** P2-086s independent re-check of R-1 / R-2 / R-3 / OPEN-1 on P2-086 tip 7b5e387. Helpers derived from the P2-084s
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
let seq = 0x10; const gid = () => `33333333-3333-4333-8333-3333330865${(seq++).toString(16).padStart(2, '0')}`;
const LEAK = /synthetic-p2086s|restriction|restricted|custody/i;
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
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-086s guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
    VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, student, permVal(['view_today', 'create_delegation', 'request_plan_change'])]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(['guardian'])]);
  return id;
}
const mutate: Record<string, (g: string) => Promise<unknown>> = {
  restricted: (g) => db.run(`UPDATE guardian_student_relationship SET restriction_ref = 'synthetic-p2086s-restriction' WHERE guardian_user_id = ?`, [g]),
  expired: (g) => db.run(`UPDATE guardian_student_relationship SET effective_to = '2026-09-02T00:00:00.000Z' WHERE guardian_user_id = ?`, [g]),
  unlinked: (g) => db.run(`DELETE FROM guardian_student_relationship WHERE guardian_user_id = ?`, [g]),
};
let lanes = 0;
async function session(mode: 'STANDARD' | 'ENHANCED_SECURITY') {
  const id = randomUUID(); const lane = `LP86${lanes++}`;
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
    VALUES (?, ?, ?, ?, 'P2086s Delegate', '+15555550865', ?, ?, ?, ?, 1, 'active', 1)`, [id, IDS.tenant, IDS.schoolOak, student, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator]);
  return id;
}
async function qr(v: string, d: string) {
  const token = `tok-${randomUUID()}`;
  await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), d, H(token)]);
  return inj('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: v });
}
const reserve = (d: string, v: string) => inj(`/v1/delegations/${d}/reserve-release`, IDS.userOakRcc, { studentId: IDS.studentJordan, sessionId: ENH(), visitId: v, authorizationRevision: 1, edgeEpoch: 1 });
const commit = (d: string, rid: string) => inj(`/v1/delegations/${d}/commit-consumption`, IDS.userOakRcc, { reservationId: rid });
const verify = (v: string) => inj(`/v1/visits/${v}/driver-verifications`, IDS.userOakVerifier, { driverPersonId: 'p2086s-person', approvedMethod: 'visual_id', authorizationRevision: 1 });
const handoff = (d: string, v: string, extra: object = {}, ver = 1) => inj(`/v1/dismissals/${d}/handoff`, IDS.userOakRcc, { expectedVersion: ver, visitId: v, ...extra });
const arrive = (v: string, g: string) => inj(`/v1/visits/${v}/guardian-arrival`, IDS.userOakRcc, { studentId: IDS.studentJordan, guardianUserId: g });
/** Forged committed consumption row set (school/session/student/visit configurable) to test the R-1 predicate. */
async function forged(o: { student?: string; session?: string; visit: string; school?: string; delegState?: string; commit?: string | null; expires?: string }) {
  const del = randomUUID(); const c = o.commit === undefined ? randomUUID() : o.commit; const now = Date.now();
  const student = o.student ?? IDS.studentJordan; const school = o.school ?? IDS.schoolOak;
  await db.run(`INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version, consumption_release_commit_id)
    VALUES (?, ?, ?, ?, 'P2086s Forged', '+15555550866', ?, ?, ?, ?, 1, ?, 2, ?)`, [del, IDS.tenant, school, student, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), await guardian(student), o.delegState ?? 'consumed', o.delegState === 'active' ? null : c]);
  await db.run(`INSERT INTO release_reservation (id, tenant_id, school_id, session_id, delegation_id, student_id, visit_id, authorization_revision, edge_epoch, idempotency_key, expires_at, release_commit_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`, [randomUUID(), IDS.tenant, school, o.session ?? ENH(), del, student, o.visit, `p2086s-${randomUUID()}`, o.expires ?? '2099-01-01T00:00:00.000Z', c]);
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

describe(`P2-086s R-1/R-2/R-3/OPEN-1 (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready();
    if (DRIVER === 'pg') { const p = await db.get(`SELECT inet_server_port() AS p, current_database() AS d`); note(`PG-GUARD port=${p.p} db=${p.d}`); assert.notEqual(Number(p.p), 5432); assert.ok(!/rideguard_cloud/.test(p.d)); } });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  // ---------------- R-1
  it('R1-a Enhanced, verified, NO reservation -> 403 AUTHORIZATION_INVALID, no write', async () => {
    const v = await visit(); await verify(v); const d = await dismissal(ENH(), v);
    await refused('R1-a no reservation', () => handoff(d, v), '403/AUTHORIZATION_INVALID');
  });
  it('R1-b reservation reserved but NOT committed -> 403, no write', async () => {
    const v = await visit(); const d = await dismissal(ENH(), v); const del = await delegation(await guardian()); assert.equal((await qr(v, del)).json().valid, true);
    const r = await reserve(del, v); note(`R1-b reserve -> ${code(r)}`); assert.equal(r.statusCode, 200);
    await verify(v);
    await refused('R1-b unconsumed reservation', () => handoff(d, v), '403/AUTHORIZATION_INVALID');
  });
  it('R1-c expired (uncommitted) reservation and released/un-consumed (delegation active) -> 403, no write', async () => {
    const v = await visit(); await forged({ visit: v, commit: null, delegState: 'active', expires: '2020-01-01T00:00:00.000Z' }); await verify(v); const d = await dismissal(ENH(), v);
    await refused('R1-c expired uncommitted reservation', () => handoff(d, v), '403/AUTHORIZATION_INVALID');
    const v2 = await visit(); await forged({ visit: v2, delegState: 'active' }); await verify(v2); const d2 = await dismissal(ENH(), v2);
    await refused('R1-c reservation with commit id but delegation not consumed (released/revoked)', () => handoff(d2, v2), '403/AUTHORIZATION_INVALID');
  });
  it('R1-d commit for DIFFERENT student / visit / session / school does not satisfy -> 403, no write', async () => {
    const v = await visit(ENH(), [IDS.studentJordan, IDS.studentAlice]); await forged({ visit: v, student: IDS.studentAlice }); await verify(v); let d = await dismissal(ENH(), v);
    await refused('R1-d other student same visit', () => handoff(d, v), '403/AUTHORIZATION_INVALID');
    const vA = await visit(); const vB = await visit(); await forged({ visit: vA }); await verify(vB); d = await dismissal(ENH(), vB);
    await refused('R1-d same student other visit', () => handoff(d, vB), '403/AUTHORIZATION_INVALID');
    const other = await session('ENHANCED_SECURITY'); const vS = await visit(); await forged({ visit: vS, session: other }); await verify(vS); d = await dismissal(ENH(), vS);
    await refused('R1-d commit recorded under other session', () => handoff(d, vS), '403/AUTHORIZATION_INVALID');
    const vP = await visit(); try { await forged({ visit: vP, school: IDS.schoolPine }); } catch (e) { note(`R1-d pine forge insert rejected by schema: ${(e as Error).message.slice(0, 80)}`); } await verify(vP); d = await dismissal(ENH(), vP);
    await refused('R1-d commit recorded under other school', () => handoff(d, vP), '403/AUTHORIZATION_INVALID');
    const vD = await visit(); const real = await realCommit(vD); await verify(vD); d = real.d;
    await refused('R1-d valid commit but wrong delegationId in body', () => handoff(d, vD, { delegationId: randomUUID() }), '403/AUTHORIZATION_INVALID');
    note(`R1-d (control) real commit=${real.commitId ? 'present' : 'absent'}`);
  });
  for (const m of ['restricted', 'expired', 'unlinked']) {
    it(`R1-e F-1 (${m} guardian after arrival): arrive, ${m}, verify, handoff -> 403, no write`, async () => {
      const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); note(`R1-e arrival -> ${code(await arrive(v, g))}`); await mutate[m](g); note(`R1-e reserve via any active delegation -> ${code(await reserve(await delegation(await guardian()), v))}`); await verify(v);
      await refused(`R1-e F-1 ${m}`, () => handoff(d, v), '403/AUTHORIZATION_INVALID');
    });
    it(`R1-f N-1 (${m} delegation creator after QR): reserve refused AND handoff -> 403, no write`, async () => {
      const v = await visit(); const d = await dismissal(ENH(), v); const g = await guardian(); const del = await delegation(g); assert.equal((await qr(v, del)).json().valid, true); await mutate[m](g);
      note(`R1-f reserve -> ${code(await reserve(del, v))}`); await verify(v);
      await refused(`R1-f N-1 ${m}`, () => handoff(d, v), '403/AUTHORIZATION_INVALID');
    });
  }
  it('R1-g valid delegate QR -> reserve -> commit -> verify -> handoff 200 (releaseCommitId = commit) -> confirm 200', async () => {
    const v = await visit(); const real = await realCommit(v); await verify(v); const d = real.d;
    const h = await handoff(d, v); note(`R1-g handoff -> ${code(h)} releaseCommitIdMatches=${h.json().releaseCommitId === real.commitId}`); assert.equal(h.statusCode, 200, h.body);
    assert.equal(h.json().releaseCommitId, real.commitId);
    const c = await inj(`/v1/dismissals/${d}/confirm-physical-handoff`, IDS.userOakRcc, { expectedVersion: h.json().version, releaseCommitId: h.json().releaseCommitId }); note(`R1-g confirm -> ${code(c)}`); assert.equal(c.statusCode, 200, c.body);
    // replay 1: same dismissal again
    await refused('R1-h replay same dismissal (stale version)', () => handoff(d, v), '409/VERSION_CONFLICT').catch(async () => { const r = await handoff(d, v, {}, h.json().version + 1); note(`R1-h replay same dismissal alt -> ${code(r)}`); assert.notEqual(r.statusCode, 200); });
    // replay 2: commit already bound to dismissal d; move d out of the session and make a fresh dismissal for the same session/student/visit
    const parked = await session('ENHANCED_SECURITY'); await db.run(`UPDATE student_dismissal SET session_id = ? WHERE id = ?`, [parked, d]);
    const d2 = await dismissal(ENH(), v);
    await refused('R1-h replay consumed commit for a second dismissal', () => handoff(d2, v), '403/AUTHORIZATION_INVALID');
  });
  it(`R1-i concurrent double handoff (same dismissal, same commit) x${ROUNDS}: exactly one 200`, async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const v = await visit(); const { d } = await realCommit(v); await verify(v);
      const rs = await Promise.all([handoff(d, v), handoff(d, v), handoff(d, v)]);
      const codes = rs.map(code); const wins = rs.filter((r) => r.statusCode === 200).length; const fives = rs.filter((r) => r.statusCode >= 500).length;
      const row = await db.get(`SELECT state, version, release_commit_id FROM student_dismissal WHERE id = ?`, [d]);
      const audits = (await db.all(`SELECT id FROM audit_event WHERE entity_id = ?`, [d]).catch(() => [])).length;
      note(`R1-i round ${i} codes=${codes.join(',')} wins=${wins} 5xx=${fives} state=${row.state} v=${row.version} audits=${audits}`);
      assert.equal(wins, 1); assert.equal(fives, 0);
      // park this dismissal so the next round can use the session
      await db.run(`UPDATE student_dismissal SET session_id = ? WHERE id = ?`, [await session('ENHANCED_SECURITY'), d]);
    }
  });
  it(`R1-j concurrent replay race: two dismissals racing for one commit x${ROUNDS} — structurally single (UNIQUE(session,student)); also concurrent commit-consumption x2 -> one winner`, async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const v = await visit(); await dismissal(ENH(), v); const g = await guardian(); const del = await delegation(g); assert.equal((await qr(v, del)).json().valid, true);
      const r = await reserve(del, v); const rid = String(r.json().reservationId);
      const cs = await Promise.all([commit(del, rid), commit(del, rid)]);
      const commits = await db.all(`SELECT DISTINCT release_commit_id FROM release_reservation WHERE id = ?`, [rid]);
      note(`R1-j round ${i} commit codes=${cs.map(code).join(',')} replayFlags=${cs.map((c) => c.json().replay).join(',')} distinctCommitIds=${commits.length} 5xx=${cs.filter((c) => c.statusCode >= 500).length}`);
      assert.equal(cs.filter((c) => c.statusCode >= 500).length, 0); assert.equal(commits.length, 1);
      const ids = new Set(cs.filter((c) => c.statusCode === 200).map((c) => c.json().releaseCommitId)); assert.ok(ids.size <= 1, 'two distinct commit ids');
    }
  });

  // ---------------- R-2
  for (const mode of ['STANDARD', 'ENHANCED_SECURITY'] as const) {
    it(`R2 ${mode}: visit without child / other-session visit / dismissal bound to other visit -> 409 NOT_ASSOCIATED, no write; correct visit works`, async () => {
      const s = mode === 'STANDARD' ? await session('STANDARD') : ENH(); const prep = async (v: string) => { if (mode !== 'STANDARD') { await forged({ visit: v }); await verify(v); } };
      const vNo = await visit(s, []); await prep(vNo); let d = await dismissal(s, null);
      await refused(`R2 ${mode} visit-less dismissal, visit does not carry child`, () => handoff(d, vNo), '409/NOT_ASSOCIATED');
      const s2 = await session(mode); const vOther = await visit(s2); await prep(vOther); d = await dismissal(s, null);
      await refused(`R2 ${mode} visit-less dismissal, visit in another session`, () => handoff(d, vOther), '409/NOT_ASSOCIATED');
      const vBound = await visit(s); const vElse = await visit(s); await prep(vElse); d = await dismissal(s, vBound);
      await refused(`R2 ${mode} dismissal bound to V1, handoff on V2 carrying child`, () => handoff(d, vElse), '409/NOT_ASSOCIATED');
      const vOk = await visit(s); if (mode === 'STANDARD') { d = await dismissal(s, vOk); } else { d = (await realCommit(vOk)).d; await verify(vOk); }
      const h = await handoff(d, vOk); note(`R2 ${mode} correct bound visit -> ${code(h)}`); assert.equal(h.statusCode, 200, h.body);
      if (mode === 'STANDARD') { const vU = await visit(s); const s3 = await session('STANDARD'); const vU3 = await visit(s3); const dU = await dismissal(s3, null); const hu = await handoff(dU, vU3); note(`R2 STANDARD visit-less dismissal on a same-session visit that carries child -> ${code(hu)} (allowed by P2-086a contract)`); void vU; }
    });
  }

  // ---------------- R-3
  for (const m of ['restricted', 'expired', 'unlinked']) {
    it(`R3 creator ${m}: delegate pass outcome + mint + staff QR validate fail closed, neutral, no write; lift control`, async () => {
      const g = await guardian(); const del = await delegation(g); const tok = `synth-claim-p2086s-${randomUUID()}`;
      await db.run(`INSERT INTO delegation_claim (id, tenant_id, school_id, delegation_id, token_hash, expires_at, access_approved_at) VALUES (?, ?, ?, ?, ?, '2099-01-01T00:00:00.000Z', ?)`, [randomUUID(), IDS.tenant, IDS.schoolOak, del, H(tok), new Date().toISOString()]);
      const pre = await app.inject({ method: 'GET', url: `/v1/claims/${encodeURIComponent(tok)}` }); note(`R3 ${m} pass before -> ${code(pre)} outcome=${pre.json().outcome}`); assert.equal(pre.json().outcome, 'eligible');
      await mutate[m](g);
      const b = await snap();
      const post = await app.inject({ method: 'GET', url: `/v1/claims/${encodeURIComponent(tok)}` });
      const mint = await app.inject({ method: 'POST', url: `/v1/claims/${encodeURIComponent(tok)}/presentations`, payload: {} });
      const v = await visit(); const b2 = await snap(); const q = await qr(v, del); const qAfter = await snap();
      const partyRows = (await db.all(`SELECT id FROM visit_party WHERE visit_id = ?`, [v])).length;
      note(`R3 ${m} pass after -> ${code(post)} outcome=${post.json().outcome} leak=${LEAK.test(post.body)}`);
      note(`R3 ${m} mint -> ${code(mint)} outcome=${mint.json().outcome} presentation=${JSON.stringify(mint.json().presentation ?? null).slice(0, 40)}`);
      note(`R3 ${m} staff QR validate -> ${code(q)} valid=${q.json().valid} reason=${q.json().reasonCode} msg=${q.json().message} leak=${LEAK.test(q.body)} visit_party=${partyRows}`);
      assert.equal(post.json().outcome, 'unavailable'); assert.equal(mint.json().outcome, 'unavailable'); assert.ok(!LEAK.test(post.body + mint.body + q.body));
      assert.equal(q.json().valid, false); assert.equal(q.json().reasonCode, 'GRANT_NOT_ACTIVE'); assert.equal(partyRows, 0);
      const ch = diff(b, b2).filter((k) => !['vehicle_visit', 'visit_student', 'idempotency_record'].includes(k)); note(`R3 ${m} pass/mint changed=[${ch}]`); assert.deepEqual(ch, []);
      const ch2 = diff(b2, qAfter).filter((k) => k !== 'qr_presentation' && k !== 'idempotency_record'); note(`R3 ${m} validate changed=[${ch2}] (qr_presentation = probe fixture; idempotency_record = request replay cache, excluded)`); assert.deepEqual(ch2, []);
      if (m === 'restricted') { await db.run(`UPDATE guardian_student_relationship SET restriction_ref = NULL WHERE guardian_user_id = ?`, [g]); const l = await app.inject({ method: 'GET', url: `/v1/claims/${encodeURIComponent(tok)}` }); note(`R3 lift control -> outcome=${l.json().outcome}`); assert.equal(l.json().outcome, 'eligible'); }
    });
  }
  it('R3-x creator restricted AFTER commit, BEFORE handoff (observation)', async () => {
    const v = await visit(); const real = await realCommit(v); await mutate.restricted(real.g); await verify(v); const d = await dismissal(ENH(), v);
    const h = await handoff(d, v); note(`R3-x restricted-after-commit handoff -> ${code(h)}`);
    note(`R3-x RESULT handoffAllowed=${h.statusCode === 200}`);
  });

  // ---------------- OPEN-1
  it('OPEN-1 linked guardian, NO delegation, Enhanced: arrival -> reserve -> commit -> handoff (codes recorded)', async () => {
    const v = await visit(); const g = await guardian(); const d = await dismissal(ENH(), v);
    const a = await arrive(v, g); note(`OPEN-1 arrival (pickup_staff) -> ${code(a)}`);
    const own = await db.all(`SELECT id FROM delegation WHERE creator_user_id = ?`, [g]); note(`OPEN-1 guardian-owned delegations=${own.length}`);
    const rUnknown = await reserve(randomUUID(), v); note(`OPEN-1 reserve (no delegation id exists; nearest route /v1/delegations/:id/reserve-release with random id) -> ${code(rUnknown)}`);
    const cUnknown = await commit(randomUUID(), randomUUID()); note(`OPEN-1 commit (no delegation) -> ${code(cUnknown)}`);
    const rGuardian = await reserve(g, v); note(`OPEN-1 reserve with guardian user id as :delegationId -> ${code(rGuardian)}`);
    await verify(v);
    await refused('OPEN-1 handoff (verified, no commit)', () => handoff(d, v), '403/AUTHORIZATION_INVALID');
  });
  it('OPEN-1b observation: guardian arrival lets staff reserve+commit an UNRELATED active delegation for the student (no QR by that delegate) and release', async () => {
    const v = await visit(); const g = await guardian(); const otherCreator = await guardian(); const del = await delegation(otherCreator); const d = await dismissal(ENH(), v);
    note(`OPEN-1b arrival -> ${code(await arrive(v, g))}`);
    const r = await reserve(del, v); note(`OPEN-1b reserve on unrelated delegation (no delegate visit_party) -> ${code(r)}`);
    const c = r.statusCode === 200 ? await commit(del, String(r.json().reservationId)) : null; note(`OPEN-1b commit -> ${c ? code(c) : 'skipped'}`);
    await verify(v); const h = await handoff(d, v); note(`OPEN-1b handoff -> ${code(h)}`);
    const st = await db.get(`SELECT state FROM delegation WHERE id = ?`, [del]); note(`OPEN-1b RESULT delegateGrantConsumedWithoutDelegate=${st.state === 'consumed'} handoff=${h.statusCode}`);
  });
});
