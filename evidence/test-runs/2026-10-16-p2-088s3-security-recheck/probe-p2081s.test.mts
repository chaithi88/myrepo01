/** P2-081s independent re-check of F-1 (restricted/unlinked/expired guardian after arrival must fail the Enhanced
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
const PICKUP = '33333333-3333-4333-8333-333333081501';
let seq = 0x10; const gid = () => `33333333-3333-4333-8333-3333330815${(seq++).toString(16).padStart(2, '0')}`;
const LEAK = /restriction|synthetic-p2081s|custody|restricted|ineligible|expired|unlinked/i;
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
async function guardian(linked = true) {
  const id = gid();
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-081s guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
  if (linked) await db.run(`INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
    VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, IDS.studentJordan, permVal(['view_today'])]);
  return id;
}
const mutate: Record<string, (g: string) => Promise<unknown>> = {
  restricted: (g) => db.run(`UPDATE guardian_student_relationship SET restriction_ref = 'synthetic-p2081s-restriction' WHERE guardian_user_id = ?`, [g]),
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
// P2-088s adaptation: guardian-party cases now go through the approved party-neutral routes (D2 R-A). Under D4 the
// delegation route refuses a guardian visit_party (that refusal is asserted in probe-p2088s I2). `d` is unused here.
const reserve = (_d: string, v: string) => inj(`/v1/visits/${v}/students/${IDS.studentJordan}/reserve-release`, IDS.userOakRcc, { sessionId: IDS.sessionOakEnhanced, authorizationRevision: 1, edgeEpoch: 1 });
const commit = (_d: string, rid: string) => inj(`/v1/release-reservations/${rid}/commit-consumption`, IDS.userOakRcc, {});
let unknownShape = '';

describe(`P2-081s F-1 recheck (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => {
    db = await openProbeDb(R, DRIVER, seedSyntheticFixture);
    await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-081s pickup', 'p2081spk@synthetic.invalid')`, [PICKUP]);
    await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, PICKUP, JSON.stringify(['pickup_staff'])]);
    app = await buildApp(db); await app.ready();
  });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('baseline: unknown (never-linked) guardian visit_party row -> reserve 409 VISIT_MISMATCH (shape reference)', async () => {
    const g = await guardian(false); const v = await visit(); const d = await delegation();
    await db.run(`INSERT INTO visit_party (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`, [randomUUID(), IDS.tenant, IDS.schoolOak, v, IDS.studentJordan, g, new Date().toISOString(), PICKUP]);
    const b = await snap(); const r = await reserve(d, v);
    unknownShape = shape(r);
    note(`unknown guardian reserve -> ${code(r)} body=${r.body} changed=[${diff(b, await snap())}]`);
    assert.equal(code(r), '409/VISIT_MISMATCH'); assert.deepEqual(diff(b, await snap()), []);
  });

  for (const kind of ['restricted', 'expired', 'unlinked']) {
    it(`${kind} after arrival -> reserve 409 VISIT_MISMATCH, no write, same body shape as unknown`, async () => {
      const g = await guardian(); const v = await visit(); const d = await delegation();
      assert.equal((await arrive(v, g)).statusCode, 200);
      await mutate[kind](g);
      const b = await snap(); const r = await reserve(d, v); const ch = diff(b, await snap());
      note(`${kind} reserve -> ${code(r)} changed=[${ch}] sameShapeAsUnknown=${shape(r) === unknownShape} leak=${LEAK.test(r.body)}`);
      assert.equal(code(r), '409/VISIT_MISMATCH'); assert.deepEqual(ch, []); assert.equal(shape(r), unknownShape); assert.ok(!LEAK.test(r.body));
    });
    it(`${kind} between reserve and commit -> commit 409 VISIT_MISMATCH, no write`, async () => {
      const g = await guardian(); const v = await visit(); const d = await delegation();
      assert.equal((await arrive(v, g)).statusCode, 200);
      const rr = await reserve(d, v); assert.equal(rr.statusCode, 200, rr.body);
      await mutate[kind](g);
      const b = await snap(); const c = await commit(d, String(rr.json().reservationId)); const ch = diff(b, await snap());
      note(`${kind} commit -> ${code(c)} changed=[${ch}] sameShapeAsUnknown=${shape(c) === unknownShape} leak=${LEAK.test(c.body)}`);
      assert.equal(code(c), '409/VISIT_MISMATCH'); assert.deepEqual(ch, []); assert.equal(shape(c), unknownShape); assert.ok(!LEAK.test(c.body));
    });
  }

  it('eligible control: arrival -> reserve 200 -> commit 200', async () => {
    const g = await guardian(); const v = await visit(); const d = await delegation();
    await arrive(v, g); const r = await reserve(d, v); const c = await commit(d, String(r.json().reservationId));
    note(`eligible reserve ${code(r)} commit ${code(c)}`);
    assert.equal(r.statusCode, 200); assert.equal(c.statusCode, 200);
  });

  it('restriction lifted -> access restored (helper is live, no sticky state)', async () => {
    const g = await guardian(); const v = await visit(); const d = await delegation();
    await arrive(v, g); await mutate.restricted(g);
    const r1 = await reserve(d, v);
    await db.run(`UPDATE guardian_student_relationship SET restriction_ref = NULL WHERE guardian_user_id = ?`, [g]);
    const r2 = await reserve(d, v);
    note(`restricted reserve ${code(r1)}; after lift reserve ${code(r2)}`);
    assert.equal(code(r1), '409/VISIT_MISMATCH'); assert.equal(r2.statusCode, 200);
  });

  it('two active relationships, one restricted -> restricted wins (fail closed)', async () => {
    const g = await guardian(); const v = await visit(); const d = await delegation();
    await arrive(v, g);
    await db.run(`INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
      VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-15T00:00:00.000Z', NULL, 'synthetic-p2081s-restriction')`, [randomUUID(), IDS.tenant, IDS.schoolOak, g, IDS.studentJordan, permVal(['view_today'])]);
    const r = await reserve(d, v); note(`dual-rel restricted reserve ${code(r)}`);
    assert.equal(code(r), '409/VISIT_MISMATCH');
  });

  it('NOTE whitespace-only restriction_ref is treated as unrestricted (Q2 predicate)', async () => {
    const g = await guardian(); const v = await visit(); const d = await delegation();
    await arrive(v, g);
    await db.run(`UPDATE guardian_student_relationship SET restriction_ref = '   ' WHERE guardian_user_id = ?`, [g]);
    const r = await reserve(d, v); note(`whitespace restriction_ref reserve ${code(r)} (documented, not asserted)`);
  });

  it('NOTE c2 residual: delegate row whose delegation CREATOR is restricted still satisfies family match', async () => {
    const creator = await guardian(); const v = await visit(); const d = await delegation(creator);
    const token = `tok-${randomUUID()}`;
    await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), d, createHash('sha256').update(token).digest('hex')]);
    const q = await app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(IDS.userOakVerifier, IDS.schoolOak, randomUUID()), payload: { opaqueToken: token, visitId: v } });
    await mutate.restricted(creator);
    const b = await snap(); const r = await reserve(d, v); const ch = diff(b, await snap());
    note(`c2 QR validate ${code(q)}; creator restricted; reserve -> ${code(r)} changed=[${ch}]`);
    if (r.statusCode === 200) { const c = await commit(d, String(r.json().reservationId)); note(`c2 commit with restricted creator -> ${code(c)}`); }
  });
});
