/** P2-084s RF-4 recheck (helpers from P2-083s probe). Synthetic/local only. */ /** P2-083s independent re-check of RF-1/RF-2/RF-3 (helpers from P2-082s probe). Original header: P2-082s independent re-check of N-1/N-2 (restricted/unlinked/expired delegation CREATOR must fail c2 family match) — helpers derived from P2-081s probe (restricted/unlinked/expired guardian after arrival must fail the Enhanced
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

const EXP = ['2026-01-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z', null] as const;
const ACT = ['2026-09-01T00:00:00.000Z', null, null] as const;
const RES = ['2026-09-10T00:00:00.000Z', null, 'synthetic-p2083s-restriction'] as const;
const LP = `/v1/pickup-plans?schoolDate=${SEED_SCHOOL_DATE}`;
const LPQ = `${LP}&studentId=${IDS.studentJordan}`;
const LD = `/v1/delegations`;
const LDQ = `/v1/delegations?studentId=${IDS.studentJordan}`;
const norm = (b: string, g: string) => b.replaceAll(g, 'G').replace(/"requestId":"[^"]*"/, '"requestId":"R"');
async function quiet(label: string, g: string, url: string) {
  const b = await fullSnap(); const r = await get(url, g); const ch = diff(b, await fullSnap());
  note(`${label} GET ${url.replace(SEED_SCHOOL_DATE, 'D')} -> ${code(r)} changed=[${ch}] jordan=${r.body.includes(IDS.studentJordan) && !url.includes(IDS.studentJordan) ? 'yes' : (r.json().plans?.length ?? r.json().delegations?.length ?? '-')} leak=${RLEAK.test(r.body)} body=${r.body.slice(0, 200)}`);
  assert.deepEqual(ch, []); assert.ok(!RLEAK.test(r.body));
  return r;
}
const nPlans = (r: any) => r.json().plans?.length ?? -1;
const nDel = (r: any) => r.json().delegations?.length ?? -1;
async function mk(rows: readonly (readonly [string, string | null, string | null])[]) {
  const g = await guardian(false); for (const x of rows) await relRowP(g, x[0], x[1], x[2]); await delegation(g); return g;
}

describe(`P2-084s RF-4 recheck (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready(); });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('1 hidden: restricted / expired-only / active+restricted (both orders) -> lists omit child; ?studentId plans 403, delegations empty; no writes', async () => {
    for (const [n, rows] of [['restricted', [RES]], ['expired-only', [EXP]], ['active+restricted', [ACT, RES]], ['restricted+active', [RES, ACT]]] as const) {
      const g = await mk(rows);
      const lp = await quiet(`[${n}] plans`, g, LP), lpq = await quiet(`[${n}] plans?sid`, g, LPQ), ld = await quiet(`[${n}] deleg`, g, LD), ldq = await quiet(`[${n}] deleg?sid`, g, LDQ);
      assert.equal(lp.statusCode, 200); assert.equal(nPlans(lp), 0); assert.ok(!lp.body.includes(IDS.studentJordan));
      assert.equal(code(lpq), '403/RELATIONSHIP_REQUIRED'); assert.ok(!/restrict|expired|synthetic/i.test(lpq.body));
      assert.equal(ld.statusCode, 200); assert.equal(nDel(ld), 0); assert.equal(ldq.statusCode, 200); assert.equal(nDel(ldq), 0);
    }
  });
  it('1 visible: expired+active and active+expired -> child shown on both lists', async () => {
    for (const [n, rows] of [['expired+active', [EXP, ACT]], ['active+expired', [ACT, EXP]]] as const) {
      const g = await mk(rows);
      const lp = await quiet(`[${n}] plans`, g, LP), lpq = await quiet(`[${n}] plans?sid`, g, LPQ), ld = await quiet(`[${n}] deleg`, g, LD), ldq = await quiet(`[${n}] deleg?sid`, g, LDQ);
      note(`[${n}] plans=${nPlans(lp)} plansQ=${nPlans(lpq)} deleg=${nDel(ld)} delegQ=${nDel(ldq)}`);
      assert.equal(lp.statusCode, 200); assert.equal(lpq.statusCode, 200); assert.equal(nPlans(lp), nPlans(lpq)); assert.ok(nPlans(lp) >= 1, 'seeded plan expected');
      assert.equal(nDel(ld), 1); assert.equal(nDel(ldq), 1);
    }
  });
  it('1 shape: restricted vs expired-only vs never-linked responses byte-identical (modulo guardian id)', async () => {
    const r = await mk([RES]), e = await mk([EXP]); const n = await guardian(false); await delegation(n);
    for (const url of [LP, LPQ, LD, LDQ]) {
      const b = await Promise.all([r, e, n].map(async (g) => { const x = await get(url, g); return `${x.statusCode}|${norm(x.body, g)}`; }));
      note(`shape ${url.replace(SEED_SCHOOL_DATE, 'D')} same=${b[0] === b[2] && b[1] === b[2]} never=${b[2].slice(0, 200)}`);
      assert.equal(b[0], b[2]); assert.equal(b[1], b[2]);
    }
  });
  it('2 ?studentId restricted error body: keys/code/message identical to never-linked', async () => {
    const r = await mk([RES]); const n = await guardian(false);
    const a = await get(LPQ, r), b = await get(LPQ, n); note(`403 restricted=${shape(a)} never=${shape(b)}`);
    assert.equal(shape(a), shape(b));
  });
  it('5 control: eligible sees plans+delegations; restrict hides; lift restores; delegation rows untouched throughout', async () => {
    const g = await mk([ACT]);
    const s = async () => [nPlans(await get(LP, g)), (await get(LPQ, g)).statusCode, nDel(await get(LD, g)), nDel(await get(LDQ, g))];
    const dRows = async () => JSON.stringify(await db.all(`SELECT * FROM delegation WHERE creator_user_id = ? ORDER BY id`, [g]));
    const a = await s(); const d0 = await dRows(); await restrict(g); const b = await s(); const d1 = await dRows(); await lift(g); const c = await s();
    note(`eligible ${JSON.stringify(a)} restricted ${JSON.stringify(b)} lifted ${JSON.stringify(c)} delegRowsUnchanged=${d0 === d1}`);
    assert.ok((a[0] as number) >= 1); assert.equal(a[1], 200); assert.equal(a[2], 1); assert.deepEqual(b, [0, 403, 0, 0]); assert.deepEqual(c, a); assert.equal(d0, d1);
  });
  it('NOTE 4: GET /v1/delegations/:id by restricted / expired-only creator (getDelegation creator-scoped, no eligibility)', async () => {
    for (const [n, rows] of [['restricted', [RES]], ['expired-only', [EXP]]] as const) {
      const g = await guardian(false); for (const x of rows) await relRowP(g, x[0], x[1], x[2]); const d = await delegation(g);
      const b = await fullSnap(); const r = await get(`/v1/delegations/${d}`, g); const ch = diff(b, await fullSnap());
      note(`NOTE [${n}] GET /v1/delegations/:id -> ${code(r)} changed=[${ch}] jordan=${r.body.includes(IDS.studentJordan)} leak=${RLEAK.test(r.body)}`);
      assert.ok(!RLEAK.test(r.body));
    }
  });
});
