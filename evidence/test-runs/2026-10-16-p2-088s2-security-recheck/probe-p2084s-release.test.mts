/** P2-084s items S/E/D: Standard authorize-release, Enhanced reserve/commit bypass, delegate pass outcome. Helpers from P2-083s probe. Synthetic/local only. */ /** P2-083s independent re-check of RF-1/RF-2/RF-3 (helpers from P2-082s probe). Original header: P2-082s independent re-check of N-1/N-2 (restricted/unlinked/expired delegation CREATOR must fail c2 family match) — helpers derived from P2-081s probe (restricted/unlinked/expired guardian after arrival must fail the Enhanced
 * family match). Synthetic/local only, not product code. PROBE_DRIVER=sqljs|pglite. */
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
const PICKUP = '33333333-3333-4333-8333-333333083501';
let seq = 0x10; const gid = () => `33333333-3333-4333-8333-3333330835${(seq++).toString(16).padStart(2, '0')}`;
const LEAK = /restriction|synthetic-p2083s|custody|restricted|ineligible|expired|unlinked/i;
let db: any, app: any;
const note = (s: string) => console.log(`PROBE[${DRIVER}] ${s}`);
const inj = (url: string, a: string, body: unknown) => app.inject({ method: 'POST', url, headers: authHeaders(a, IDS.schoolOak, randomUUID()), payload: body as object });
const code = (r: any) => { try { return `${r.statusCode}/${r.json()?.code ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; } };
const shape = (r: any) => { const j = r.json(); return JSON.stringify(Object.keys(j).sort()) + '|' + j.code + '|' + j.message; };
const permsCol = () => (DRIVER === 'sqljs' ? 'permissions_json' : 'permissions');
const permVal = (p: string[]) => (DRIVER === 'sqljs' ? JSON.stringify(p) : p);
const TABLES = ['visit_party', 'audit_event', 'outbox_event', 'idempotency_record', 'release_reservation', 'signal_command', 'delegation_claim', 'exception_case', 'driver_verification'];
async function snap() {
  const o: Record<string, unknown> = {};
  for (const t of TABLES) o[t] = JSON.stringify(await db.all(`SELECT * FROM ${t} ORDER BY 1`));
  o.delegation = JSON.stringify(await db.all(`SELECT id, state, version FROM delegation ORDER BY id`));
  o.dismissal = JSON.stringify(await db.all(`SELECT id, state, version, visit_id FROM student_dismissal ORDER BY id`));
  o.visit = JSON.stringify(await db.all(`SELECT id, state, version FROM vehicle_visit ORDER BY id`));
  return o;
}
const diff = (a: any, b: any) => Object.keys(a).filter((k) => a[k] !== b[k]);
async function guardian(linked = true, perms: string[] = ['view_today', 'create_delegation', 'request_plan_change']) {
  const id = gid();
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-082s guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
  if (linked) await db.run(`INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
    VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, IDS.studentJordan, permVal(perms)]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(['guardian'])]);
  return id;
}
const mutate: Record<string, (g: string) => Promise<unknown>> = {
  restricted: (g) => db.run(`UPDATE guardian_student_relationship SET restriction_ref = 'synthetic-p2083s-restriction' WHERE guardian_user_id = ?`, [g]),
  expired: (g) => db.run(`UPDATE guardian_student_relationship SET effective_to = '2026-09-02T00:00:00.000Z' WHERE guardian_user_id = ?`, [g]),
  unlinked: (g) => db.run(`DELETE FROM guardian_student_relationship WHERE guardian_user_id = ?`, [g]),
};
async function visit() {
  const id = randomUUID();
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [id, IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced]);
  await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, IDS.studentJordan]);
  await db.run(`UPDATE student_dismissal SET visit_id = ? WHERE session_id = ? AND student_id = ?`, [id, IDS.sessionOakEnhanced, IDS.studentJordan]);
  return id;
}
async function delegation(creator = IDS.userOakGuardianAvery) {
  const id = randomUUID(); const now = Date.now();
  await db.run(`INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
    VALUES (?, ?, ?, ?, 'P2081s Delegate', '+15555550815', ?, ?, ?, ?, 1, 'active', 1)`, [id, IDS.tenant, IDS.schoolOak, IDS.studentJordan, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator]);
  return id;
}
const arrive = (v: string, g: string) => inj(`/v1/visits/${v}/guardian-arrival`, PICKUP, { studentId: IDS.studentJordan, guardianUserId: g });
const reserve = (d: string, v: string) => inj(`/v1/delegations/${d}/reserve-release`, IDS.userOakRcc, { studentId: IDS.studentJordan, sessionId: IDS.sessionOakEnhanced, visitId: v, authorizationRevision: 1, edgeEpoch: 1 });
const commit = (d: string, rid: string) => inj(`/v1/delegations/${d}/commit-consumption`, IDS.userOakRcc, { reservationId: rid });



const relRow = (g: string, from: string, to: string | null, ref: string | null) => db.run(`INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
  VALUES (?, ?, ?, ?, ?, 'school_roster', ?, ?, ?, ?)`, [randomUUID(), IDS.tenant, IDS.schoolOak, g, IDS.studentJordan, permVal(['view_today', 'create_delegation']), from, to, ref]);
async function qrDelegateParty(v: string, d: string) {
  const token = `tok-${randomUUID()}`;
  await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), d, createHash('sha256').update(token).digest('hex')]);
  const q = await app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(IDS.userOakVerifier, IDS.schoolOak, randomUUID()), payload: { opaqueToken: token, visitId: v } });
  const rows = await db.all(`SELECT guardian_user_id, delegation_id FROM visit_party WHERE visit_id = ?`, [v]);
  assert.ok(rows.some((r: any) => r.delegation_id === d), `QR validate ${code(q)} did not create delegate visit_party`);
  return q;
}
const rowsOf = async (d: string, v: string) => JSON.stringify([await db.all(`SELECT * FROM delegation WHERE id = ?`, [d]), await db.all(`SELECT * FROM visit_party WHERE visit_id = ? ORDER BY id`, [v])]);
const get = (url: string, a: string) => app.inject({ method: 'GET', url, headers: authHeaders(a, IDS.schoolOak, randomUUID()) });

const FULL = ['view_today', 'create_delegation', 'request_plan_change'];
const relRowP = (g: string, from: string, to: string | null, ref: string | null, perms = FULL) => db.run(`INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
  VALUES (?, ?, ?, ?, ?, 'school_roster', ?, ?, ?, ?)`, [randomUUID(), IDS.tenant, IDS.schoolOak, g, IDS.studentJordan, permVal(perms), from, to, ref]);
const restrict = (g: string) => db.run(`UPDATE guardian_student_relationship SET restriction_ref = 'synthetic-p2083s-restriction' WHERE guardian_user_id = ?`, [g]);
const lift = (g: string) => db.run(`UPDATE guardian_student_relationship SET restriction_ref = NULL WHERE guardian_user_id = ?`, [g]);
const RLEAK = /synthetic-p2083s|restriction_ref|restrictionRef"\s*:\s*"/i;
async function fullSnap() { const o = await snap(); for (const t of ['pickup_plan', 'pickup_plan_change_request', 'delegation', 'guardian_student_relationship']) o['full_' + t] = JSON.stringify(await db.all(`SELECT * FROM ${t} ORDER BY id`)); return o; }
const cr = (g: string) => inj(`/v1/pickup-plans/${IDS.studentJordan}/change-requests`, g, { schoolDate: SEED_SCHOOL_DATE, toMethod: 'bus', reason: 'P2-083s synthetic', forceCutoffClass: 'within-cutoff' });
const cancel = (g: string, id: string, v: number) => inj(`/v1/pickup-plan-change-requests/${id}/cancel`, g, { expectedVersion: v, reason: 'P2-083s cancel' });
const dBody = () => ({ studentId: IDS.studentJordan, schoolDate: SEED_SCHOOL_DATE, windowStart: new Date(Date.now() - 60_000).toISOString(), windowEnd: new Date(Date.now() + 3600_000).toISOString(), delegateName: 'P2083s New', delegateContact: '+15555550835', consentAcknowledged: true });
const mkDeleg = (g: string) => inj('/v1/delegations', g, dBody());
const reads = (g: string) => ({
  plan: get(`/v1/pickup-plans/${IDS.studentJordan}?schoolDate=${SEED_SCHOOL_DATE}`, g),
  crs: get(`/v1/pickup-plans/${IDS.studentJordan}/change-requests?schoolDate=${SEED_SCHOOL_DATE}`, g),
  listQ: get(`/v1/pickup-plans?schoolDate=${SEED_SCHOOL_DATE}&studentId=${IDS.studentJordan}`, g),
  list: get(`/v1/pickup-plans?schoolDate=${SEED_SCHOOL_DATE}`, g),
});
async function denied(label: string, fn: () => Promise<any>, expect: string) {
  const b = await fullSnap(); const r = await fn(); const ch = diff(b, await fullSnap());
  note(`${label} -> ${code(r)} changed=[${ch}] leak=${RLEAK.test(r.body)} body=${r.body.slice(0, 160)}`);
  assert.equal(code(r), expect); assert.deepEqual(ch, []); assert.ok(!RLEAK.test(r.body));
  return r;
}

const PINE_SCHOOL = IDS.schoolPine;
let lanes = 0;
async function session(mode: 'STANDARD' | 'ENHANCED_SECURITY') {
  const id = randomUUID(); const lane = `LP84${lanes++}`;
  await db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, ?, 1, 'active', 1)`, [id, IDS.tenant, IDS.schoolOak, SEED_SCHOOL_DATE, mode]);
  await db.run(`INSERT INTO lane (id, school_id, session_id, capacity) VALUES (?, ?, ?, 6)`, [lane, IDS.schoolOak, id]);
  return { id, lane };
}
async function visitIn(s: { id: string; lane: string }, withStudent = true) {
  const id = randomUUID();
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, ?, NULL, NULL, 'queued', 1)`, [id, IDS.tenant, IDS.schoolOak, s.id, s.lane]);
  if (withStudent) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, IDS.studentJordan]);
  return id;
}
async function dismissal(s: { id: string }, visitId: string | null) {
  const id = randomUUID();
  await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, release_commit_id, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', NULL, 1)`, [id, IDS.tenant, IDS.schoolOak, s.id, IDS.studentJordan, visitId]);
  return id;
}
const handoff = (d: string, v: string, extra: object = {}) => inj(`/v1/dismissals/${d}/handoff`, IDS.userOakRcc, { expectedVersion: 1, visitId: v, ...extra });
const verify = (v: string, person = 'p2084s-any-person') => inj(`/v1/visits/${v}/driver-verifications`, IDS.userOakVerifier, { driverPersonId: person, approvedMethod: 'visual_id', authorizationRevision: 1 });
const resCount = async () => (await db.all(`SELECT id FROM release_reservation`)).length;
const delState = async (d: string) => (await db.get(`SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`, [d])) as any;
async function finish(label: string, d: string, r: any) {
  note(`${label} handoff -> ${code(r)} body=${r.body.slice(0, 220)}`);
  if (r.statusCode !== 200) return r;
  const c = await inj(`/v1/dismissals/${d}/confirm-physical-handoff`, IDS.userOakRcc, { expectedVersion: r.json().version, releaseCommitId: r.json().releaseCommitId });
  note(`${label} confirm-physical-handoff -> ${code(c)} state=${c.statusCode === 200 ? c.json().state : '-'}`);
  return r;
}

describe(`P2-084s release-path items (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready(); });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  // ---- Item 1: Standard ----
  it('S1 STANDARD: guardian arrived then restricted -> handoff not refused by server (staff-only stop)', async () => {
    const s = await session('STANDARD'); const v = await visitIn(s); const d = await dismissal(s, v); const g = await guardian();
    const a = await inj(`/v1/visits/${v}/guardian-arrival`, IDS.userOakRcc, { studentId: IDS.studentJordan, guardianUserId: g }); note(`S1 arrival -> ${code(a)}`); await restrict(g);
    const r = await finish('S1 STANDARD restricted-guardian', d, await handoff(d, v));
    note(`S1 RESULT server_refused=${r.statusCode !== 200}`);
  });
  it('S2 STANDARD: delegate of restricted creator (visit_party via QR) -> handoff not refused by server', async () => {
    const s = await session('STANDARD'); const v = await visitIn(s); const d = await dismissal(s, v); const g = await guardian(); const del = await delegation(g);
    await qrDelegateParty(v, del); await restrict(g);
    const r = await finish('S2 STANDARD restricted-creator delegate', d, await handoff(d, v));
    note(`S2 RESULT server_refused=${r.statusCode !== 200} delegationAfter=${JSON.stringify(await delState(del))}`);
  });
  it('S3 STANDARD association: dismissal.visit_id NULL, handoff to a visit that does not carry the student', async () => {
    const s = await session('STANDARD'); const v = await visitIn(s, false); const d = await dismissal(s, null);
    const r = await finish('S3 STANDARD unassociated-visit', d, await handoff(d, v));
    note(`S3 RESULT server_refused=${r.statusCode !== 200}`);
  });
  it('S4 STANDARD association: handoff to a visit in ANOTHER session', async () => {
    const s = await session('STANDARD'); const s2 = await session('STANDARD'); const v2 = await visitIn(s2); const d = await dismissal(s, null);
    const r = await finish('S4 STANDARD other-session visit', d, await handoff(d, v2));
    note(`S4 RESULT server_refused=${r.statusCode !== 200}`);
  });

  // ---- Item 2: Enhanced reserve/commit ----
  it('E1 ENHANCED: no reservation, no commit; verifier records arbitrary-person verification; handoff', async () => {
    const s = await session('ENHANCED_SECURITY'); const v = await visitIn(s); const d = await dismissal(s, v);
    const r0 = await handoff(d, v); note(`E1 before verification -> ${code(r0)}`);
    const vr = await verify(v); note(`E1 verification(arbitrary person) -> ${code(vr)}`);
    const before = await resCount(); const r = await finish('E1 ENHANCED no-reserve', d, await handoff(d, v));
    note(`E1 RESULT bypass=${r.statusCode === 200} reservationsBefore=${before} after=${await resCount()}`);
  });
  it('E2 ENHANCED: restricted guardian (F-1 case) with no reserve: arrive, restrict, verify, handoff', async () => {
    const s = await session('ENHANCED_SECURITY'); const v = await visitIn(s); const d = await dismissal(s, v); const g = await guardian();
    const a2 = await inj(`/v1/visits/${v}/guardian-arrival`, IDS.userOakRcc, { studentId: IDS.studentJordan, guardianUserId: g }); note(`E2 arrival -> ${code(a2)}`); await restrict(g); await verify(v, `guardian:${g}`);
    const r = await finish('E2 ENHANCED restricted-guardian no-reserve', d, await handoff(d, v));
    note(`E2 RESULT bypass=${r.statusCode === 200}`);
  });
  it('E3 ENHANCED: restricted-creator delegate (N-1 case): reserve refused, but handoff without reserve', async () => {
    const s = await session('ENHANCED_SECURITY'); const v = await visitIn(s); const d = await dismissal(s, v); const g = await guardian(); const del = await delegation(g);
    await qrDelegateParty(v, del); await restrict(g);
    const rr = await inj(`/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, { studentId: IDS.studentJordan, sessionId: s.id, visitId: v, authorizationRevision: 1, edgeEpoch: 1 });
    note(`E3 reserve -> ${code(rr)}`); await verify(v);
    const r = await finish('E3 ENHANCED restricted-creator no-reserve', d, await handoff(d, v));
    note(`E3 RESULT bypass=${r.statusCode === 200} delegationAfter=${JSON.stringify(await delState(del))}`);
  });
  it('E4 ENHANCED: verificationId from another visit -> refused', async () => {
    const s = await session('ENHANCED_SECURITY'); const v = await visitIn(s); const vOther = await visitIn(s, false); const d = await dismissal(s, v);
    const vr = await verify(vOther); const r = await handoff(d, v, { verificationId: vr.json().verificationId });
    note(`E4 other-visit verificationId -> ${code(r)}`); assert.equal(r.statusCode, 403);
  });
  it('E5 ENHANCED: reservation on another visit / released reservation is never read; unassociated + other-session visit', async () => {
    const s = await session('ENHANCED_SECURITY'); const v = await visitIn(s, false); await verify(v); const d = await dismissal(s, null);
    const r = await finish('E5 ENHANCED unassociated visit (verification present)', d, await handoff(d, v));
    note(`E5 RESULT bypass=${r.statusCode === 200}`);
  });
  it('E6 cross-school visit id -> refused, no write', async () => {
    const s = await session('ENHANCED_SECURITY'); const d = await dismissal(s, null);
    const pv = randomUUID();
    const pineSession = (await db.get(`SELECT id FROM dismissal_session WHERE school_id = ? LIMIT 1`, [PINE_SCHOOL])) as any;
    note(`E6 pine session present=${Boolean(pineSession)}`);
    const b = await fullSnap(); const r = await handoff(d, pineSession ? pv : randomUUID()); const ch = diff(b, await fullSnap());
    note(`E6 foreign/unknown visit -> ${code(r)} changed=[${ch}]`); assert.notEqual(r.statusCode, 200); assert.deepEqual(ch, []);
  });

  // ---- Item 3: delegate pass outcome (runs last: restricts seed Avery) ----
  it('D1 delegate pass for restricted creator: GET /v1/claims shows outcome; staff QR validate result; Standard handoff after', async () => {
    const pre = await app.inject({ method: 'GET', url: `/v1/claims/${IDS.claimTokenJordanLive}` });
    await db.run(`UPDATE guardian_student_relationship SET restriction_ref = 'synthetic-p2083s-restriction' WHERE guardian_user_id = ? AND student_id = ?`, [IDS.userOakGuardianAvery, IDS.studentJordan]);
    const post = await app.inject({ method: 'GET', url: `/v1/claims/${IDS.claimTokenJordanLive}` });
    const j = (x: any) => { try { const o = x.json(); return JSON.stringify({ outcome: o.outcome ?? o.pass?.outcome ?? o.state, keys: Object.keys(o) }); } catch { return x.body.slice(0, 200); } };
    note(`D1 claim before restrict -> ${code(pre)} ${j(pre)}`);
    note(`D1 claim after restrict  -> ${code(post)} ${j(post)} leak=${RLEAK.test(post.body) || /restrict/i.test(post.body)}`);
    const s = await session('STANDARD'); const v = await visitIn(s); const d = await dismissal(s, v);
    const token = `tok-${randomUUID()}`;
    await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 99)`, [randomUUID(), IDS.delegationJordanActive, createHash('sha256').update(token).digest('hex')]);
    const q = await app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(IDS.userOakVerifier, IDS.schoolOak, randomUUID()), payload: { opaqueToken: token, visitId: v } });
    note(`D1 staff QR validate (restricted creator) -> ${code(q)} valid=${q.json().valid} reason=${q.json().reasonCode} leak=${/restrict/i.test(q.body)}`);
    const r = await finish('D1 STANDARD handoff after valid QR', d, await handoff(d, v));
    note(`D1 RESULT claimShowsEligible=${post.body.includes('eligible')} qrValid=${q.json().valid} standardReleased=${r.statusCode === 200}`);
  });
});
