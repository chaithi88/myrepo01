/** P2-083s independent re-check of RF-1/RF-2/RF-3 (helpers from P2-082s probe). Original header: P2-082s independent re-check of N-1/N-2 (restricted/unlinked/expired delegation CREATOR must fail c2 family match) — helpers derived from P2-081s probe (restricted/unlinked/expired guardian after arrival must fail the Enhanced
 * family match). Synthetic/local only, not product code. PROBE_DRIVER=sqljs|pglite. */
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

describe(`P2-083s RF-1/2/3 recheck (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => {
    db = await openProbeDb(R, DRIVER, seedSyntheticFixture);
    app = await buildApp(db); await app.ready();
  });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  // ---- RF-1 ----
  it('RF-1 restricted guardian: /v1/relationships omits link, no raw ref anywhere; /parent/today omits child', async () => {
    const g = await guardian(); await restrict(g);
    const r = await get('/v1/relationships', g); const t = await get(`/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, g);
    note(`RF-1 restricted /relationships -> ${code(r)} body=${r.body}`);
    note(`RF-1 restricted /parent/today -> ${code(t)} jordanShown=${t.body.includes(IDS.studentJordan)} leak=${RLEAK.test(t.body)} body=${t.body.slice(0, 300)}`);
    assert.equal(r.statusCode, 200); assert.deepEqual(r.json().relationships, []); assert.ok(!RLEAK.test(r.body));
    assert.equal(t.statusCode, 200); assert.ok(!t.body.includes(IDS.studentJordan)); assert.ok(!RLEAK.test(t.body));
  });
  it('RF-1 shape: restricted vs never-linked vs expired guardian responses are byte-identical (modulo ids)', async () => {
    const a = await guardian(); await restrict(a); const n = await guardian(false); const e = await guardian(); await mutate.expired(e);
    const bodies = await Promise.all([a, n, e].map(async (g) => [(await get('/v1/relationships', g)).body, (await get(`/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, g)).body.replaceAll(g, 'G')]));
    note(`RF-1 shape relationships same=${bodies[0][0] === bodies[1][0] && bodies[1][0] === bodies[2][0]} today same=${bodies[0][1] === bodies[1][1] && bodies[1][1] === bodies[2][1]}`);
    if (bodies[0][1] !== bodies[1][1]) note(`  today restricted=${bodies[0][1].slice(0, 400)}\n  today never=${bodies[1][1].slice(0, 400)}`);
    assert.equal(bodies[0][0], bodies[1][0]); assert.equal(bodies[0][0], bodies[2][0]);
  });
  it('RF-1 multi-row: active+restricted (both orders) omitted; expired+active one entry, null ref', async () => {
    for (const [n, rows, want] of [
      ['active+restricted', [['2026-09-01T00:00:00.000Z', null, null], ['2026-09-10T00:00:00.000Z', null, 'synthetic-p2083s-restriction']], 0],
      ['restricted+active', [['2026-09-10T00:00:00.000Z', null, 'synthetic-p2083s-restriction'], ['2026-09-01T00:00:00.000Z', null, null]], 0],
      ['expired+active', [['2026-01-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z', 'synthetic-p2083s-old'], ['2026-09-01T00:00:00.000Z', null, null]], 1],
    ] as const) {
      const g = await guardian(false); for (const x of rows) await relRowP(g, x[0], x[1], x[2]);
      const r = await get('/v1/relationships', g); const rel = r.json().relationships;
      note(`RF-1 ${n} -> ${rel.length} entries ${JSON.stringify(rel.map((x: any) => ({ s: x.status, ref: x.restrictionRef })))} leak=${RLEAK.test(r.body)}`);
      assert.equal(rel.length, want); assert.ok(!RLEAK.test(r.body)); rel.forEach((x: any) => { assert.equal(x.restrictionRef, null); assert.equal(x.status, 'active'); });
    }
  });
  it('RF-1 seed Casey (restricted-visibility) sees no raw ref', async () => {
    const c = (IDS as any).userOakGuardianCasey; if (!c) { note('no Casey id in IDS; skipped'); return; }
    const r = await get('/v1/relationships', c); const t = await get(`/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, c);
    note(`Casey /relationships ${code(r)} body=${r.body.slice(0, 300)} ; today leak=${/synthetic-restricted/i.test(t.body)}`);
    assert.ok(!/synthetic-restricted|restrictionRef"\s*:\s*"/i.test(r.body + t.body));
  });

  // ---- RF-2 ----
  it('RF-2 restricted (single row) plan-change create -> 409 PICKUP_RESTRICTED, nothing written', async () => {
    const g = await guardian(); await restrict(g); await denied('RF-2 single create', () => cr(g), '409/PICKUP_RESTRICTED');
  });
  it('RF-2 restricted (active + restricted rows, both orders) create -> 409, nothing written', async () => {
    for (const ord of [0, 1]) {
      const g = await guardian(false); const rs = [['2026-09-01T00:00:00.000Z', null], ['2026-09-10T00:00:00.000Z', 'synthetic-p2083s-restriction']] as const;
      for (const x of ord ? [rs[1], rs[0]] : rs) await relRowP(g, x[0], null, x[1]);
      await denied(`RF-2 multi create order${ord}`, () => cr(g), '409/PICKUP_RESTRICTED');
    }
  });
  it('RF-2 guardian cancel by restricted owner -> 409, nothing written; after lift -> 200', async () => {
    const g = await guardian(); const c = await cr(g); assert.equal(c.statusCode, 201, c.body);
    const id = c.json().changeRequest.changeRequestId; const v = c.json().changeRequest.version;
    await restrict(g); await denied('RF-2 cancel', () => cancel(g, id, v), '409/PICKUP_RESTRICTED');
    await lift(g); const ok = await cancel(g, id, v); note(`RF-2 cancel after lift -> ${code(ok)}`); assert.equal(ok.statusCode, 200);
  });
  it('RF-2 reads: GET plan + change-requests -> 403; also probe GET /v1/pickup-plans list (unchanged listPickupPlans)', async () => {
    const g = await guardian(); const pre = reads(g); const preP = await pre.plan;
    await restrict(g);
    const r = reads(g); const plan = await r.plan, crs = await r.crs, listQ = await r.listQ, list = await r.list;
    note(`RF-2 eligible GET plan before restrict -> ${code(preP)}`);
    note(`RF-2 restricted GET /pickup-plans/:id -> ${code(plan)} body=${plan.body}`);
    note(`RF-2 restricted GET /pickup-plans/:id/change-requests -> ${code(crs)}`);
    note(`RF-2 restricted GET /pickup-plans?studentId -> ${code(listQ)} plans=${list.statusCode === 200 ? listQ.json().plans?.length : '-'} body=${listQ.body.slice(0, 300)}`);
    note(`RF-2 restricted GET /pickup-plans (list) -> ${code(list)} plans=${list.json().plans?.length} jordan=${list.body.includes(IDS.studentJordan)}`);
    assert.equal(code(plan), '403/RELATIONSHIP_REQUIRED'); assert.equal(code(crs), '403/RELATIONSHIP_REQUIRED'); assert.ok(!RLEAK.test(plan.body + crs.body));
  });
  it('NOTE GET /v1/pickup-plans list for expired-only and never-linked guardian (comparison)', async () => {
    const e = await guardian(); await mutate.expired(e); const n = await guardian(false);
    const le = await get(`/v1/pickup-plans?schoolDate=${SEED_SCHOOL_DATE}&studentId=${IDS.studentJordan}`, e);
    const ln = await get(`/v1/pickup-plans?schoolDate=${SEED_SCHOOL_DATE}&studentId=${IDS.studentJordan}`, n);
    note(`expired-only GET /pickup-plans?studentId -> ${code(le)} plans=${le.json().plans?.length}; never-linked -> ${code(ln)}`);
  });
  it('RF-2 permission ordering: restricted guardian without request_plan_change -> 403 PERMISSION_DENIED (documented order)', async () => {
    const g = await guardian(true, ['view_today']); await restrict(g); await denied('RF-2 no-perm restricted', () => cr(g), '403/PERMISSION_DENIED');
  });

  // ---- RF-3 ----
  it('RF-3 restricted guardian POST /v1/delegations -> 409, nothing written; existing delegation + visit_party untouched; delegate still refused at reserve', async () => {
    const g = await guardian(); const v = await visit(); const d = await delegation(g); await qrDelegateParty(v, d);
    await restrict(g); const rb = await rowsOf(d, v);
    await denied('RF-3 create', () => mkDeleg(g), '409/PICKUP_RESTRICTED');
    const rr = await reserve(d, v); note(`RF-3 existing delegate reserve -> ${code(rr)} rowsUnchanged=${rb === await rowsOf(d, v)}`);
    assert.equal(code(rr), '409/VISIT_MISMATCH'); assert.equal(await rowsOf(d, v), rb);
  });
  it('RF-3 expired+active both orders -> 201 (inserted); active+restricted both orders -> 409', async () => {
    const EXP = ['2026-01-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z', null] as const, ACT = ['2026-09-01T00:00:00.000Z', null, null] as const, RES = ['2026-09-10T00:00:00.000Z', null, 'synthetic-p2083s-restriction'] as const;
    for (const [n, a, b, want] of [['expired+active', EXP, ACT, 201], ['active+expired', ACT, EXP, 201], ['active+restricted', ACT, RES, 409], ['restricted+active', RES, ACT, 409]] as const) {
      const g = await guardian(false); await relRowP(g, a[0], a[1], a[2]); await relRowP(g, b[0], b[1], b[2]);
      if (want === 409) { await denied(`RF-3 ${n}`, () => mkDeleg(g), '409/PICKUP_RESTRICTED'); continue; }
      const before = (await db.all(`SELECT id FROM delegation WHERE creator_user_id = ?`, [g])).length;
      const r = await mkDeleg(g); const after = (await db.all(`SELECT id FROM delegation WHERE creator_user_id = ?`, [g])).length;
      note(`RF-3 ${n} -> ${code(r)} delegationRows ${before}->${after}`); assert.equal(r.statusCode, 201, r.body); assert.equal(after, before + 1);
    }
  });
  it('NOTE listDelegations for restricted guardian (Backend item 5, unchanged)', async () => {
    const g = await guardian(); await delegation(g); await restrict(g);
    const r = await get(`/v1/delegations?studentId=${IDS.studentJordan}`, g); note(`restricted GET /v1/delegations -> ${code(r)} count=${JSON.stringify(r.json()).match(/"id"/g)?.length ?? 0} leak=${RLEAK.test(r.body)}`);
  });

  // ---- Controls ----
  it('control: eligible guardian works on every route; restrict then lift restores', async () => {
    const g = await guardian();
    const run = async () => { const rel = await get('/v1/relationships', g); const p = await get(`/v1/pickup-plans/${IDS.studentJordan}?schoolDate=${SEED_SCHOOL_DATE}`, g); const l = await get(`/v1/pickup-plans/${IDS.studentJordan}/change-requests?schoolDate=${SEED_SCHOOL_DATE}`, g); const c = await cr(g); const d = await mkDeleg(g);
      return [rel.statusCode === 200 && rel.json().relationships.length === 1, p.statusCode, l.statusCode, c.statusCode, d.statusCode]; };
    const a = await run(); await restrict(g); await lift(g); const b = await run();
    note(`eligible [relListed,plan,crs,create,deleg] = ${JSON.stringify(a)}; after restrict+lift = ${JSON.stringify(b)}`);
    for (const x of [a, b]) assert.deepEqual(x, [true, 200, 200, 201, 201]);
  });
});
