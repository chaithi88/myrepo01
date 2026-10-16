/** P2-082s independent re-check of N-1/N-2 (restricted/unlinked/expired delegation CREATOR must fail c2 family match) — helpers derived from P2-081s probe (restricted/unlinked/expired guardian after arrival must fail the Enhanced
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
const PICKUP = '33333333-3333-4333-8333-333333082501';
let seq = 0x10; const gid = () => `33333333-3333-4333-8333-3333330825${(seq++).toString(16).padStart(2, '0')}`;
const LEAK = /restriction|synthetic-p2082s|custody|restricted|ineligible|expired|unlinked/i;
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
  restricted: (g) => db.run(`UPDATE guardian_student_relationship SET restriction_ref = 'synthetic-p2082s-restriction' WHERE guardian_user_id = ?`, [g]),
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
let unknownShape = '';

describe(`P2-082s N-1/N-2 recheck (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => {
    db = await openProbeDb(R, DRIVER, seedSyntheticFixture);
    await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-082s pickup', 'p2082spk@synthetic.invalid')`, [PICKUP]);
    await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, PICKUP, JSON.stringify(['pickup_staff'])]);
    app = await buildApp(db); await app.ready();
  });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('baseline: unknown (never-linked) guardian visit_party row -> reserve 409 VISIT_MISMATCH (shape reference)', async () => {
    const g = await guardian(false); const v = await visit(); const d = await delegation();
    await db.run(`INSERT INTO visit_party (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`, [randomUUID(), IDS.tenant, IDS.schoolOak, v, IDS.studentJordan, g, new Date().toISOString(), PICKUP]);
    const r = await reserve(d, v); unknownShape = shape(r);
    note(`unknown guardian reserve -> ${code(r)} body=${r.body}`);
    assert.equal(code(r), '409/VISIT_MISMATCH');
  });

  for (const kind of ['restricted', 'expired', 'unlinked']) {
    it(`N-1 ${kind} creator after QR delegate visit_party -> reserve 409, no write, same shape, rows not voided`, async () => {
      const c = await guardian(); const v = await visit(); const d = await delegation(c);
      await qrDelegateParty(v, d); await mutate[kind](c);
      const rb = await rowsOf(d, v); const b = await snap(); const r = await reserve(d, v); const ch = diff(b, await snap());
      note(`N-1 ${kind} reserve -> ${code(r)} changed=[${ch}] sameShape=${shape(r) === unknownShape} leak=${LEAK.test(r.body)} rowsUnchanged=${rb === await rowsOf(d, v)}`);
      assert.equal(code(r), '409/VISIT_MISMATCH'); assert.deepEqual(ch, []); assert.equal(shape(r), unknownShape); assert.ok(!LEAK.test(r.body)); assert.equal(await rowsOf(d, v), rb);
    });
    it(`N-1 ${kind} creator between reserve and commit -> commit 409, no write, rows not voided`, async () => {
      const c = await guardian(); const v = await visit(); const d = await delegation(c);
      await qrDelegateParty(v, d);
      const rr = await reserve(d, v); assert.equal(rr.statusCode, 200, rr.body);
      await mutate[kind](c);
      const rb = await rowsOf(d, v); const b = await snap(); const cm = await commit(d, String(rr.json().reservationId)); const ch = diff(b, await snap());
      note(`N-1 ${kind} commit -> ${code(cm)} changed=[${ch}] sameShape=${shape(cm) === unknownShape} leak=${LEAK.test(cm.body)} rowsUnchanged=${rb === await rowsOf(d, v)}`);
      assert.equal(code(cm), '409/VISIT_MISMATCH'); assert.deepEqual(ch, []); assert.equal(shape(cm), unknownShape); assert.ok(!LEAK.test(cm.body)); assert.equal(await rowsOf(d, v), rb);
    });
  }

  it('control: eligible creator QR delegate -> reserve 200 -> commit 200', async () => {
    const c = await guardian(); const v = await visit(); const d = await delegation(c);
    await qrDelegateParty(v, d); const r = await reserve(d, v); const cm = await commit(d, String(r.json().reservationId));
    note(`eligible creator reserve ${code(r)} commit ${code(cm)}`);
    assert.equal(r.statusCode, 200); assert.equal(cm.statusCode, 200);
  });

  it('control: creator restriction lifted -> access restored', async () => {
    const c = await guardian(); const v = await visit(); const d = await delegation(c);
    await qrDelegateParty(v, d); await mutate.restricted(c);
    const r1 = await reserve(d, v);
    await db.run(`UPDATE guardian_student_relationship SET restriction_ref = NULL WHERE guardian_user_id = ?`, [c]);
    const r2 = await reserve(d, v);
    note(`restricted creator reserve ${code(r1)}; after lift ${code(r2)}`);
    assert.equal(code(r1), '409/VISIT_MISMATCH'); assert.equal(r2.statusCode, 200);
  });

  const EXP = ['2026-01-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z', null] as const;
  const ACT = ['2026-09-01T00:00:00.000Z', null, null] as const;
  const RES = ['2026-09-10T00:00:00.000Z', null, 'synthetic-p2082s-restriction'] as const;
  for (const [name, a, b, expect] of [
    ['N-2 expired+active (expired first)', EXP, ACT, 200], ['N-2 active+expired (active first)', ACT, EXP, 200],
    ['N-2 active+restricted (active first)', ACT, RES, 409], ['N-2 restricted+active (restricted first)', RES, ACT, 409],
  ] as const) {
    it(`${name} -> ${expect}`, async () => {
      const c = await guardian(false); await relRow(c, a[0], a[1], a[2]); await relRow(c, b[0], b[1], b[2]);
      const v = await visit(); const d = await delegation(c);
      if (expect === 409) { // P2-086s: R-3 now stops a not-eligible creator at QR validate (earlier than reserve); record and also check reserve still 409.
        const token = `tok-${randomUUID()}`;
        await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), d, createHash('sha256').update(token).digest('hex')]);
        const q = await app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(IDS.userOakVerifier, IDS.schoolOak, randomUUID()), payload: { opaqueToken: token, visitId: v } });
        note(`${name} QR validate -> ${code(q)} valid=${q.json().valid} reason=${q.json().reasonCode}`); assert.equal(q.json().valid, false); assert.equal(q.json().reasonCode, 'GRANT_NOT_ACTIVE');
      } else await qrDelegateParty(v, d);
      const b0 = await snap(); const r = await reserve(d, v);
      note(`${name} reserve -> ${code(r)}${r.statusCode !== 200 ? ` changed=[${diff(b0, await snap())}]` : ''}`);
      assert.equal(r.statusCode, expect);
      if (expect === 409) { assert.equal(code(r), '409/VISIT_MISMATCH'); assert.deepEqual(diff(b0, await snap()), []); }
    });
  }

  // --- Unchanged functions (observational; NOTE = documented, not asserted) ---
  const dBody = () => ({ studentId: IDS.studentJordan, schoolDate: SEED_SCHOOL_DATE, windowStart: new Date(Date.now() - 60_000).toISOString(), windowEnd: new Date(Date.now() + 3600_000).toISOString(), delegateName: 'P2082s New', delegateContact: '+15555550825', consentAcknowledged: true });
  it('NOTE requireLinkedWithCreatePerm: restricted guardian POST /v1/delegations', async () => {
    const g = await guardian(); await mutate.restricted(g);
    const r = await inj('/v1/delegations', g, dBody());
    note(`restricted guardian create delegation -> ${code(r)}`);
    if (r.statusCode < 300) {
      const d = String(r.json().id ?? r.json().delegation?.id ?? r.json().delegationId);
      const v = await visit(); await qrDelegateParty(v, d).catch((e) => note(`qr: ${e.message}`));
      const rr = await reserve(d, v); note(`  ...that delegation's delegate reserve -> ${code(rr)} (c2 backstop)`);
    }
  });
  it('NOTE requireLinkedWithCreatePerm order dependence: expired+active rows', async () => {
    for (const [n, a, b] of [['expired first', EXP, ACT], ['active first', ACT, EXP]] as const) {
      const g = await guardian(false); await relRow(g, a[0], a[1], a[2]); await relRow(g, b[0], b[1], b[2]);
      const r = await inj('/v1/delegations', g, dBody()); note(`create delegation, ${n} -> ${code(r)}`);
    }
  });
  it('NOTE requireActiveRelationship: restricted guardian plan change request + GET plan', async () => {
    const g = await guardian(); await mutate.restricted(g);
    const r = await inj(`/v1/pickup-plans/${IDS.studentJordan}/change-requests`, g, { schoolDate: SEED_SCHOOL_DATE, toMethod: 'walker' });
    const p = await get(`/v1/pickup-plans/${IDS.studentJordan}?schoolDate=${SEED_SCHOOL_DATE}`, g);
    note(`restricted guardian change-request -> ${code(r)} body=${r.body.slice(0, 200)}; GET plan -> ${code(p)}`);
  });
  it('NOTE listGuardianRelationships: restricted guardian GET /v1/relationships + /v1/parent/today', async () => {
    const g = await guardian(); await mutate.restricted(g);
    const r = await get('/v1/relationships', g); const t = await get(`/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, g);
    note(`GET /v1/relationships -> ${code(r)} entries=${r.json().relationships.map((x: any) => `{status:${x.status},restrictionRef:${JSON.stringify(x.restrictionRef)}}`).join(',')}`);
    note(`GET /v1/parent/today -> ${code(t)} containsRestriction=${/synthetic-p2082s|restriction/i.test(t.body)} body=${t.body.slice(0, 300)}`);
  });
});
