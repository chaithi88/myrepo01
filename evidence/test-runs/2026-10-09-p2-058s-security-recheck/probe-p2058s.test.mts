/** P2-058s independent security re-check probes on 9d518a9 (P2-058 D-1..D-4). Synthetic/local only. Not product code.
 * PROBE_DRIVER=sqljs|pglite|pg (pg = throwaway TCP Postgres via QA tcp-pg-harness; never 5432/rideguard_cloud). */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2058s/services/cloud-api';
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { listDismissals } = await import(`${R}/src/services/dismissalService.ts`);
const { openProbeDb, probeDrop } = await import('./probe-db.mts');
const DRIVER = (process.env.PROBE_DRIVER ?? 'sqljs') as 'sqljs' | 'pglite' | 'pg';
const ROUNDS = Number(process.env.PROBE_ROUNDS ?? 12);

const U = (n: string) => `33333333-3333-4333-8333-3333335800${n}`;
const ADMIN = U('01'), PICKUP = U('02'), PICKUP2 = U('03'), RCC = U('04'), RCC2 = U('05'), STAFF = U('06'), DEACT = U('07'), LATE = U('08');
const GUARD = U('09'), DEV = U('0a'), TEACH = U('0b'), NOROLE = U('0c'), DMEMB = U('0d'), GSTAFF = U('0e');

let db: any; let app: any; let dateSeq = 0;
const inj = (method: string, url: string, actorId: string, body?: unknown, o: { key?: string | null; school?: string } = {}) =>
  app.inject({ method, url, headers: authHeaders(actorId, o.school ?? IDS.schoolOak, o.key === null ? undefined : (o.key ?? randomUUID())), payload: body as object | undefined });
const note = (s: string) => console.log(`PROBE[${DRIVER}] ` + s);
const cnt = async (sql: string, p: unknown[] = []) => Number((await db.get(sql, p))?.c ?? 0);
const rc = (r: any) => (r ? `${r.statusCode}/${(() => { try { return r.json()?.code ?? 'ok'; } catch { return 'non-json'; } })()}` : 'n/a');
const NOW = () => new Date().toISOString();
async function user(id: string, roles: string[], school = IDS.schoolOak) {
  if (!(await db.get(`SELECT id FROM app_user WHERE id = ?`, [id]))) await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, 'p2058s ' + id.slice(-2), `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, school, id, JSON.stringify(roles)]);
}
const deactUser = (id: string, on = true) => db.run(`UPDATE app_user SET deactivated_at = ? WHERE id = ?`, [on ? NOW() : null, id]);
const deactMemb = (id: string, on = true) => db.run(`UPDATE membership SET deactivated_at = ? WHERE user_id = ? AND school_id = ?`, [on ? NOW() : null, id, IDS.schoolOak]);
async function session() {
  dateSeq++; const date = new Date(Date.UTC(2027, 8, 1) + dateSeq * 86400000).toISOString().slice(0, 10); // valid calendar dates (pg rejects 2027-09-32)
  const c = await inj('POST', '/v1/sessions', ADMIN, { schoolId: IDS.schoolOak, schoolDate: date, mode: 'STANDARD', policyRevision: 1 });
  if (c.statusCode !== 201) { dateSeq += 0; }
  assert.equal(c.statusCode, 201, c.body); const id = c.json().sessionId;
  assert.equal((await inj('POST', `/v1/sessions/${id}/start`, ADMIN, { expectedVersion: 1 })).statusCode, 200);
  return id as string;
}
async function visit(sid: string, state = 'queued') {
  const v = randomUUID();
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?, ?, 1)`, [v, IDS.tenant, IDS.schoolOak, sid, IDS.vehicleOak, IDS.familyOak, state]);
  return v;
}
async function dismissal(sid: string, student: string, state = 'ready_for_pickup', visitId: string | null = null, releaseCommit: string | null = null) {
  const id = randomUUID();
  await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sid, student]);
  await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version, release_commit_id) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`, [id, IDS.tenant, IDS.schoolOak, sid, student, visitId, state, releaseCommit]);
  return id;
}
async function batch(sid: string, state: string, version: number, visits: string[]) {
  const id = randomUUID();
  await db.run(`INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?)`, [id, IDS.tenant, IDS.schoolOak, sid, state, version]);
  for (const [i, v] of visits.entries()) await db.run(`INSERT INTO batch_visit (batch_id, visit_id, ordinal) VALUES (?, ?, ?)`, [id, v, i + 1]);
  return id;
}
const disRow = async (id: string) => JSON.stringify(await db.get(`SELECT state, version, visit_id, release_commit_id, hold_disposition, hold_reason, held_responsible_staff_id, retain_safe_disposition, retain_responsible_staff_id FROM student_dismissal WHERE id = ?`, [id]), (_k, v) => (typeof v === 'number' || typeof v === 'bigint' ? Number(v) : v));
const batchRow = async (id: string) => { const r = await db.get(`SELECT state, version FROM batch WHERE id = ?`, [id]); return `${r.state}@${Number(r.version)}`; };
const visitRow = async (id: string) => { const r = await db.get(`SELECT state, version FROM vehicle_visit WHERE id = ?`, [id]); return `${r.state}@${Number(r.version)}`; };
const globals = async () => JSON.stringify(Object.fromEntries(await Promise.all(['audit_event', 'outbox_event', 'idempotency_record', 'signal_command', 'student_dismissal', 'vehicle_visit', 'batch'].map(async (t) => [t, await cnt(`SELECT COUNT(*) AS c FROM ${t}`)]))));
const auditsFor = async (id: string) => (await db.all(`SELECT action, state_version, reason FROM audit_event WHERE entity_id = ? ORDER BY state_version, recorded_at, id`, [id])).map((a: any) => ({ action: String(a.action), sv: Number(a.state_version), reason: a.reason == null ? null : String(a.reason) }));
const idemFor = (k: string) => cnt(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key = ?`, [k]);
const hold = (d: string, body: Record<string, unknown>, actor = PICKUP, key = randomUUID()) => inj('POST', `/v1/dismissals/${d}/hold`, actor, { expectedVersion: 1, ...body }, { key });
const retain = (d: string, body: Record<string, unknown>, actor = PICKUP, key = randomUUID()) => inj('POST', `/v1/dismissals/${d}/retain`, actor, { expectedVersion: 1, reason: 'probe retain', responsibleStaffId: STAFF, safeDisposition: 'office', ...body }, { key });
/** run `during` once, just before the transaction opened by the service whose stack matches fnRe (after its pre-checks) */
async function inTxRace<T>(fnRe: RegExp, during: () => Promise<any>, run: () => Promise<T>) {
  const orig = db.transaction.bind(db); let fired = false; let mid: any = null;
  db.transaction = async (fn: any) => { if (!fired && fnRe.test(new Error().stack ?? '')) { fired = true; db.transaction = orig; mid = await during(); } return orig(fn); };
  let r: T; try { r = await run(); } finally { db.transaction = orig; }
  return { fired, mid, r: r! };
}
/** in-transaction spy: just before the first db.run whose SQL matches sqlRe, run `bump` on the same transaction */
async function inTxBump<T>(sqlRe: RegExp, bumpSql: string, bumpParams: unknown[], run: () => Promise<T>) {
  const orig = db.run.bind(db); let fired = false; let changes = -1;
  db.run = async (sql: string, params?: unknown[]) => { if (!fired && sqlRe.test(sql)) { fired = true; await orig(bumpSql, bumpParams); const res = await orig(sql, params); changes = res?.changes; return res; } return orig(sql, params); };
  let r: T; try { r = await run(); } finally { db.run = orig; }
  return { fired, changes, r: r! };
}
const DIS_CAS = /UPDATE student_dismissal SET state = \?, version = \?\s+WHERE id = \? AND school_id = \? AND version = \? AND state = \?/;
const STAGE_DIS_CAS = /UPDATE student_dismissal SET state = \?, version = \? WHERE id = \? AND version = \? AND state = \?/;
const BATCH_CAS = /UPDATE batch SET state = \?, version = \? WHERE id = \? AND school_id = \? AND version = \? AND state = \?/;

before(async () => {
  db = await openProbeDb(R, DRIVER, seedSyntheticFixture);
  await user(ADMIN, ['school_admin']); await user(PICKUP, ['pickup_staff']); await user(PICKUP2, ['pickup_staff']); await user(RCC, ['rcc_operator']); await user(RCC2, ['rcc_operator']);
  await user(STAFF, ['classroom_staff']); await user(DEACT, ['classroom_staff']); await user(LATE, ['classroom_staff']); await user(DMEMB, ['classroom_staff']);
  await user(GUARD, ['guardian']); await user(DEV, ['device_adapter']); await user(TEACH, ['classroom_staff']); await user(NOROLE, []); await user(GSTAFF, ['guardian', 'pickup_staff']);
  const alice = await db.get(`SELECT classroom_id FROM student WHERE id = ?`, [IDS.studentAlice]);
  await db.run(`INSERT INTO staff_classroom_assignment (id, tenant_id, school_id, user_id, classroom_id) VALUES (?, ?, ?, ?, ?)`, [randomUUID(), IDS.tenant, IDS.schoolOak, TEACH, alice.classroom_id]);
  app = await buildApp(db); await app.ready();
  note(`driver=${db.driver} store=${db.constructor?.name}`);
});
after(async () => { await app.close(); await db.close(); await probeDrop(); });

// ============ item 1: D-1 hold/retain ============
describe('item1 D-1 hold/retain', { concurrency: 1 }, () => {
  it('1a handoff commits between hold pre-check and write: hold 409, full rollback', async () => {
    const sid = await session(); const v = await visit(sid); const d = await dismissal(sid, IDS.studentAlice);
    const key = randomUUID();
    let g0 = ''; const x = await inTxRace(/holdDismissal/, async () => { const m = await inj('POST', `/v1/dismissals/${d}/handoff`, PICKUP2, { expectedVersion: 1, visitId: v }); g0 = await globals(); return m; }, () => hold(d, { reason: 'HOLD-SENT-58S', responsibleStaffId: STAFF }, RCC, key));
    const g1 = await globals(); const row = JSON.parse(await disRow(d)); const body = x.r.json(); const a = await auditsFor(d);
    note(`1a: fired=${x.fired} handoff(mid)=${rc(x.mid)} hold(outer)=${rc(x.r)} bodyKeys=${Object.keys(body).join(',')} bodyDisposition=${body.disposition}; row=${JSON.stringify(row)}; audit=${a.map((z: any) => z.action + '@' + z.sv).join(',')}; globals after handoff == after hold: ${g0 === g1} (${g1}); idem(hold key)=${await idemFor(key)}`);
    assert.ok(x.fired); assert.equal(rc(x.mid), '200/ok'); assert.equal(rc(x.r), '409/STALE_VERSION'); assert.equal(row.state, 'release_authorized'); assert.equal(row.hold_disposition, null); assert.equal(row.hold_reason, null); assert.equal(row.held_responsible_staff_id, null);
    assert.equal(g0, g1); assert.equal(await idemFor(key), 0); assert.ok(!a.some((z: any) => z.action === 'hold_dismissal')); assert.notEqual(body.disposition, 'held');
    // same key, fresh evaluation with the now-current version: hold from release_authorized is legal and should succeed (key not burned)
    const retry = await inj('POST', `/v1/dismissals/${d}/hold`, RCC, { expectedVersion: 2, reason: 'HOLD-SENT-58S', responsibleStaffId: STAFF }, { key });
    note(`1a: same key retry with expectedVersion=2 => ${rc(retry)} disposition=${retry.json().disposition} (key not burned by the 409)`);
  });
  it('1b hold commits between handoff pre-check and write: handoff 409, no release commit', async () => {
    const sid = await session(); const v = await visit(sid); const d = await dismissal(sid, IDS.studentAlice); const key = randomUUID();
    let g0 = ''; const x = await inTxRace(/authorizeRelease/, async () => { const m = await hold(d, { reason: 'MID-HOLD' }, RCC); g0 = await globals(); return m; }, () => inj('POST', `/v1/dismissals/${d}/handoff`, PICKUP2, { expectedVersion: 1, visitId: v }, { key }));
    const row = JSON.parse(await disRow(d)); const g1 = await globals();
    note(`1b: fired=${x.fired} hold(mid)=${rc(x.mid)} handoff(outer)=${rc(x.r)} row=${JSON.stringify(row)} nothingElseWritten=${g0 === g1} visit=${await visitRow(v)} idem=${await idemFor(key)}`);
    assert.equal(rc(x.r), '409/INVALID_TRANSITION'); assert.equal(row.state, 'held'); assert.equal(row.release_commit_id, null); assert.equal(row.visit_id, null); assert.equal(g0, g1);
  });
  it('1c pairwise in-window races: one winner, loser 409, unique audit versions, winner detail kept', async () => {
    const pairs: Array<[string, (d: string) => Promise<any>, (d: string) => Promise<any>]> = [
      ['hold vs hold', (d) => hold(d, { reason: 'OUTER', responsibleStaffId: STAFF }), (d) => hold(d, { reason: 'MID-WIN' }, RCC)],
      ['retain vs retain', (d) => retain(d, { reason: 'OUTER' }), (d) => retain(d, { reason: 'MID-WIN' }, RCC)],
      ['hold(outer) vs retain(mid)', (d) => hold(d, { reason: 'OUTER' }), (d) => retain(d, { reason: 'MID-WIN' }, RCC)],
      ['retain(outer) vs hold(mid)', (d) => retain(d, { reason: 'OUTER' }), (d) => hold(d, { reason: 'MID-WIN' }, RCC)],
    ];
    for (const [label, outer, mid] of pairs) {
      const sid = await session(); const d = await dismissal(sid, IDS.studentAlice);
      let g0 = ''; const x = await inTxRace(/holdDismissal|retainDismissal/, async () => { const m = await mid(d); g0 = await globals(); return m; }, () => outer(d));
      const row = JSON.parse(await disRow(d)); const a = await auditsFor(d); const g1 = await globals();
      const winnerBody = x.mid.json();
      note(`1c: ${label}: mid ${rc(x.mid)} outer ${rc(x.r)}; row state=${row.state} v=${row.version} disp=${row.hold_disposition} reason=${row.hold_reason} safe=${row.retain_safe_disposition}; audits=${a.map((z: any) => `${z.action}@${z.sv}`).join(',')}; loser wrote nothing=${g0 === g1}; winner response disp/reason == row: ${winnerBody.disposition === row.hold_disposition && winnerBody.reason === row.hold_reason}`);
      assert.equal(rc(x.mid), '200/ok'); assert.equal(x.r.statusCode, 409); assert.equal(row.hold_reason, 'MID-WIN'); assert.equal(a.length, 1); assert.equal(new Set(a.map((z: any) => z.sv)).size, a.length); assert.equal(g0, g1);
      assert.equal(winnerBody.disposition, row.hold_disposition); assert.equal(x.r.json().disposition, undefined);
    }
  });
  it(`1d parallel rounds (x${ROUNDS} each): exactly one winner, loser(s) 409, audit versions unique`, async () => {
    const kinds: Record<string, (d: string, v: string, i: number) => Promise<any>[]> = {
      '2 holds + 2 retains': (d, _v, i) => [hold(d, { reason: `H1-${i}` }, PICKUP), hold(d, { reason: `H2-${i}`, responsibleStaffId: STAFF }, RCC), retain(d, { reason: `R1-${i}` }, PICKUP2), retain(d, { reason: `R2-${i}` }, RCC2)],
      'hold|hold': (d, _v, i) => [hold(d, { reason: `H1-${i}` }, PICKUP), hold(d, { reason: `H2-${i}` }, RCC)],
      'retain|retain': (d, _v, i) => [retain(d, { reason: `R1-${i}` }, PICKUP), retain(d, { reason: `R2-${i}` }, RCC)],
      'hold|retain': (d, _v, i) => [hold(d, { reason: `H1-${i}` }, PICKUP), retain(d, { reason: `R1-${i}` }, RCC)],
      'handoff|hold': (d, v, i) => [inj('POST', `/v1/dismissals/${d}/handoff`, PICKUP2, { expectedVersion: 1, visitId: v }), hold(d, { reason: `H-${i}` }, RCC)],
    };
    for (const [kind, mk] of Object.entries(kinds)) {
      const outs: string[] = []; let violations = 0; const viol: string[] = [];
      for (let i = 0; i < ROUNDS; i++) {
        const sid = await session(); const v = await visit(sid); const d = await dismissal(sid, IDS.studentAlice);
        const rs = await Promise.all(mk(d, v, i)); const wins = rs.filter((r) => r.statusCode === 200);
        const row = JSON.parse(await disRow(d)); const a = await auditsFor(d);
        const losersOk = rs.filter((r) => r.statusCode !== 200).every((r) => r.statusCode === 409 && r.json().disposition === undefined);
        const w = wins[0]?.json();
        const consistent = w && w.state === row.state && (w.disposition ?? null) === (row.hold_disposition ?? null) && (w.reason ?? null) === (row.hold_reason ?? null);
        const relHold = row.state === 'release_authorized' ? row.hold_disposition === null : row.state === 'held' ? row.release_commit_id === null : true;
        const ok = wins.length === 1 && losersOk && consistent && relHold && Number(row.version) === 2 && new Set(a.map((z: any) => z.sv)).size === a.length && a.length <= 1;
        if (!ok) { violations++; viol.push(`${rs.map(rc).join('|')} row=${JSON.stringify(row)} audits=${JSON.stringify(a)}`); }
        outs.push(rs.map(rc).join('|'));
      }
      note(`1d: ${kind}: ${[...new Set(outs)].map((o) => `${o} x${outs.filter((z) => z === o).length}`).join('; ')}; violations=${violations}${viol.length ? ' ' + viol.slice(0, 3).join(' || ') : ''}`);
      assert.equal(violations, 0, kind);
    }
  });
  it('1e response comes from the written row (no forced disposition)', async () => {
    const sid = await session(); const d = await dismissal(sid, IDS.studentAlice);
    const h = await hold(d, { reason: 'RESP-HOLD', responsibleStaffId: STAFF });
    const list = (await inj('GET', `/v1/dismissals?sessionId=${sid}`, ADMIN, undefined, { key: null })).json().dismissals.find((z: any) => z.dismissalId === d);
    const r = await inj('POST', `/v1/dismissals/${d}/retain`, PICKUP, { expectedVersion: 2, reason: 'RESP-RET', responsibleStaffId: STAFF, safeDisposition: 'office' });
    const list2 = (await inj('GET', `/v1/dismissals?sessionId=${sid}`, ADMIN, undefined, { key: null })).json().dismissals.find((z: any) => z.dismissalId === d);
    // a hold without a reason: response reason must be the stored null, not forced
    const d2 = await dismissal(sid, IDS.studentBob); const h2 = await hold(d2, {}); const row2 = JSON.parse(await disRow(d2));
    note(`1e: hold ${rc(h)} == list ${JSON.stringify(h.json()) === JSON.stringify(list)}; retain-from-held ${rc(r)} == list ${JSON.stringify(r.json()) === JSON.stringify(list2)} disp=${r.json().disposition} safe=${r.json().safeDisposition}; reasonless hold response reason=${JSON.stringify(h2.json().reason)} stored=${JSON.stringify(row2.hold_reason)} staff=${JSON.stringify(h2.json().responsibleStaffId)}`);
    assert.deepEqual(h.json(), list); assert.deepEqual(r.json(), list2); assert.equal(h2.json().reason ?? null, row2.hold_reason);
  });
});

// ============ item 2: D-1 other guarded transitions ============
describe('item2 D-1 other transitions', { concurrency: 1 }, () => {
  type Case = { name: string; setup: () => Promise<{ entity: string; table: 'student_dismissal' | 'batch'; send: (key: string) => Promise<any>; snap: () => Promise<string>; casRe: RegExp; extra?: () => Promise<string>; fnRe: RegExp }> };
  const cases: Case[] = [
    { name: 'handoff', setup: async () => { const sid = await session(); const v = await visit(sid); const d = await dismissal(sid, IDS.studentAlice); return { entity: d, table: 'student_dismissal', casRe: DIS_CAS, fnRe: /authorizeRelease/, snap: () => disRow(d), extra: () => visitRow(v), send: (key) => inj('POST', `/v1/dismissals/${d}/handoff`, PICKUP, { expectedVersion: 1, visitId: v }, { key }) }; } },
    { name: 'acknowledge-staging', setup: async () => { const sid = await session(); const d = await dismissal(sid, IDS.studentAlice, 'staging_requested'); return { entity: d, table: 'student_dismissal', casRe: DIS_CAS, fnRe: /acknowledgeStaging/, snap: () => disRow(d), send: (key) => inj('POST', `/v1/dismissals/${d}/acknowledge-staging`, TEACH, { expectedVersion: 1 }, { key }) }; } },
    { name: 'ready', setup: async () => { const sid = await session(); const d = await dismissal(sid, IDS.studentAlice, 'staging_acknowledged'); return { entity: d, table: 'student_dismissal', casRe: DIS_CAS, fnRe: /markReady/, snap: () => disRow(d), send: (key) => inj('POST', `/v1/dismissals/${d}/ready`, TEACH, { expectedVersion: 1 }, { key }) }; } },
    { name: 'confirm-physical-handoff', setup: async () => { const sid = await session(); const v = await visit(sid, 'loading'); const rcid = randomUUID(); const d = await dismissal(sid, IDS.studentAlice, 'release_authorized', v, rcid); return { entity: d, table: 'student_dismissal', casRe: DIS_CAS, fnRe: /confirmPhysicalHandoff/, snap: () => disRow(d), send: (key) => inj('POST', `/v1/dismissals/${d}/confirm-physical-handoff`, PICKUP, { expectedVersion: 1, releaseCommitId: rcid }, { key }) }; } },
    { name: 'batch lock', setup: async () => { const sid = await session(); const v = await visit(sid, 'assigned_to_batch'); const b = await batch(sid, 'forming', 1, [v]); return { entity: b, table: 'batch', casRe: BATCH_CAS, fnRe: /lockBatch/, snap: () => batchRow(b), send: (key) => inj('POST', `/v1/batches/${b}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true }, { key }) }; } },
    { name: 'batch stage', setup: async () => { const sid = await session(); const v = await visit(sid, 'assigned_to_batch'); const b = await batch(sid, 'locked', 2, [v]); const d = await dismissal(sid, IDS.studentAlice, 'expected', v); return { entity: b, table: 'batch', casRe: BATCH_CAS, fnRe: /stageBatch/, snap: () => batchRow(b), extra: () => disRow(d), send: (key) => inj('POST', `/v1/batches/${b}/stage`, RCC, { expectedVersion: 2, studentIds: [IDS.studentAlice] }, { key }) }; } },
    { name: 'batch stage (per-student CAS)', setup: async () => { const sid = await session(); const v = await visit(sid, 'assigned_to_batch'); const b = await batch(sid, 'locked', 2, [v]); const d = await dismissal(sid, IDS.studentAlice, 'expected', v); return { entity: d, table: 'student_dismissal', casRe: STAGE_DIS_CAS, fnRe: /stageBatch/, snap: () => disRow(d), extra: () => batchRow(b), send: (key) => inj('POST', `/v1/batches/${b}/stage`, RCC, { expectedVersion: 2, studentIds: [IDS.studentAlice] }, { key }) }; } },
    { name: 'batch authorize-exit', setup: async () => { const sid = await session(); const v = await visit(sid, 'assigned_to_batch'); const b = await batch(sid, 'staging', 3, [v]); return { entity: b, table: 'batch', casRe: BATCH_CAS, fnRe: /authorizeBatchExit/, snap: () => batchRow(b), extra: () => visitRow(v), send: (key) => inj('POST', `/v1/batches/${b}/authorize-exit`, RCC, { expectedVersion: 3, staffMovementConfirmation: true }, { key }) }; } },
    { name: 'batch hold', setup: async () => { const sid = await session(); const v = await visit(sid, 'assigned_to_batch'); const b = await batch(sid, 'locked', 2, [v]); return { entity: b, table: 'batch', casRe: BATCH_CAS, fnRe: /holdBatch/, snap: () => batchRow(b), send: (key) => inj('POST', `/v1/batches/${b}/hold`, RCC, { expectedVersion: 2, reason: 'probe batch hold' }, { key }) }; } },
  ];
  it('control, committed-bump race and in-transaction bump per transition', async () => {
    let bad = 0;
    for (const c of cases) {
      // control: the fixture is valid and the transition succeeds once
      const ctl = await c.setup(); const ck = randomUUID(); const ctlR = await ctl.send(ck);
      // A: a competing committed write between pre-check and the write transaction
      const a = await c.setup(); const a0 = await a.snap(); const ax0 = a.extra ? await a.extra() : ''; const ka = randomUUID();
      let ga = ''; const xa = await inTxRace(a.fnRe, async () => { await db.run(`UPDATE ${a.table} SET version = version + 1 WHERE id = ?`, [a.entity]); ga = await globals(); }, () => a.send(ka));
      const a1 = await a.snap(); const ax1 = a.extra ? await a.extra() : ''; const ga1 = await globals();
      const expA = a.table === 'batch' ? a0.replace(/@(\d+)$/, (_m, n) => `@${Number(n) + 1}`) : JSON.stringify({ ...JSON.parse(a0), version: JSON.parse(a0).version + 1 });
      // per-student stage CAS: the dismissal version is server-read INSIDE the tx (batchService.ts stageBatch), so a bump committed before the tx is legitimately absorbed (200); only the in-tx bump (B) can force 0 rows.
      const okA = c.name === 'batch stage (per-student CAS)' ? (xa.fired && rc(xa.r) === '200/ok') : xa.fired && rc(xa.r) === '409/STALE_VERSION' && a1 === expA && ax0 === ax1 && ga === ga1 && (await idemFor(ka)) === 0;
      // B: in-transaction bump just before the guarded UPDATE; the 409 must roll the bump (and every earlier write) back
      const b = await c.setup(); const b0 = await b.snap(); const bx0 = b.extra ? await b.extra() : ''; const gb0 = await globals(); const kb = randomUUID();
      const xb = await inTxBump(b.casRe, `UPDATE ${b.table} SET version = version + 1 WHERE id = ?`, [b.entity], () => b.send(kb));
      const b1 = await b.snap(); const bx1 = b.extra ? await b.extra() : ''; const gb1 = await globals();
      const okB = xb.fired && xb.changes === 0 && rc(xb.r) === '409/STALE_VERSION' && b0 === b1 && bx0 === bx1 && gb0 === gb1 && (await idemFor(kb)) === 0;
      if (rc(ctlR) !== '200/ok' || !okA || !okB) bad++;
      note(`2: ${c.name}: control ${rc(ctlR)} | committed-bump fired=${xa.fired} ${rc(xa.r)} row ${a0}->${a1} other ${ax0 || '-'}->${ax1 || '-'} globals unchanged=${ga === ga1} idem=${await idemFor(ka)} ok=${okA} | in-tx bump fired=${xb.fired} casChanges=${xb.changes} ${rc(xb.r)} row unchanged=${b0 === b1} other unchanged=${bx0 === bx1} (${bx1 || '-'}) globals unchanged=${gb0 === gb1} idem=${await idemFor(kb)} ok=${okB}`);
    }
    note(`2: signal_command rows total=${await cnt('SELECT COUNT(*) AS c FROM signal_command')} (controls only: 1 expected from the authorize-exit control)`);
    assert.equal(bad, 0);
  });
  it('2b parallel competing batch ops: exactly one winner, no duplicate signal command', async () => {
    const out: string[] = []; let viol = 0;
    for (let i = 0; i < ROUNDS; i++) {
      const sid = await session(); const v = await visit(sid, 'assigned_to_batch'); const b = await batch(sid, 'staging', 3, [v]);
      const rs = await Promise.all([inj('POST', `/v1/batches/${b}/authorize-exit`, RCC, { expectedVersion: 3, staffMovementConfirmation: true }), inj('POST', `/v1/batches/${b}/authorize-exit`, RCC2, { expectedVersion: 3, staffMovementConfirmation: true }), inj('POST', `/v1/batches/${b}/hold`, RCC2, { expectedVersion: 3, reason: 'par hold' })]);
      const sig = await cnt(`SELECT COUNT(*) AS c FROM signal_command WHERE batch_id = ?`, [b]); const wins = rs.filter((r) => r.statusCode === 200).length; const row = await batchRow(b);
      const exitWon = rs.slice(0, 2).some((r) => r.statusCode === 200);
      if (wins !== 1 || sig !== (exitWon ? 1 : 0) || rs.some((r) => r.statusCode >= 500)) viol++;
      out.push(`${rs.map(rc).join('|')}`);
    }
    note(`2b: exit|exit|batch-hold x${ROUNDS}: ${[...new Set(out)].map((o) => `${o} x${out.filter((z) => z === o).length}`).join('; ')}; violations=${viol}`);
    assert.equal(viol, 0);
  });
});

// ============ item 3: D-2 ============
describe('item3 D-2 listDismissals service gate', { concurrency: 1 }, () => {
  it('direct service call', async () => {
    const sid = await session(); const d = await dismissal(sid, IDS.studentAlice); assert.equal((await hold(d, { reason: 'D2-SENT', responsibleStaffId: STAFF })).statusCode, 200);
    const actor = (id: string, roles: string[], school = IDS.schoolOak) => ({ actorId: id, tenantId: IDS.tenant, schoolId: school, roles, displayName: 'p', membershipVersion: 1 });
    const cases: Array<[string, any]> = [
      ['guardian', actor(GUARD, ['guardian'])], ['device_adapter', actor(DEV, ['device_adapter'])], ['guardian+device', actor(GUARD, ['guardian', 'device_adapter'])], ['no roles', actor(NOROLE, [])], ['unknown role', actor(NOROLE, ['superuser'])], ['case variant PICKUP_STAFF', actor(NOROLE, ['PICKUP_STAFF'])],
      ['school_admin', actor(ADMIN, ['school_admin'])], ['rcc_operator', actor(RCC, ['rcc_operator'])], ['pickup_staff', actor(PICKUP, ['pickup_staff'])], ['exception_operator', actor(NOROLE, ['exception_operator'])], ['enhanced_verifier', actor(NOROLE, ['enhanced_verifier'])],
      ['classroom_staff assigned', actor(TEACH, ['classroom_staff'])], ['classroom_staff unassigned', actor(STAFF, ['classroom_staff'])], ['guardian+pickup_staff', actor(GSTAFF, ['guardian', 'pickup_staff'])],
      ['pine school_admin on Oak session', actor(ADMIN, ['school_admin'], IDS.schoolPine)],
    ];
    const res: Record<string, string> = {};
    for (const [n, a] of cases) {
      try { const rows = await listDismissals(db, a, sid); res[n] = `ok rows=${rows.length} reasonVisible=${JSON.stringify(rows).includes('D2-SENT')}`; }
      catch (e: any) { res[n] = `${e.statusCode ?? e.status ?? '?'}/${e.code ?? e.message}`; }
      note(`3: ${n}: ${res[n]}`);
    }
    for (const n of ['guardian', 'device_adapter', 'guardian+device', 'no roles', 'unknown role', 'case variant PICKUP_STAFF']) assert.equal(res[n], '403/ROLE_DENIED', n);
    for (const n of ['school_admin', 'rcc_operator', 'pickup_staff', 'exception_operator', 'enhanced_verifier', 'classroom_staff assigned']) assert.match(res[n], /^ok rows=\d+ reasonVisible=true/, n);
    assert.match(res['pine school_admin on Oak session'], /^404\//);
    const route = await Promise.all([GUARD, DEV].map((u) => inj('GET', `/v1/dismissals?sessionId=${sid}`, u, undefined, { key: null })));
    note(`3: route guardian=${rc(route[0])} device=${rc(route[1])}`);
  });
});

// ============ item 4: D-3 ============
describe('item4 D-3 deactivated responsible staff', { concurrency: 1 }, () => {
  it('deactivated app_user, active membership: 422, nothing written; reactivation; in-tx deactivation', async () => {
    const sid = await session();
    await deactUser(DEACT, true);
    const memb = await db.get(`SELECT deactivated_at FROM membership WHERE user_id = ? AND school_id = ?`, [DEACT, IDS.schoolOak]);
    const dh = await dismissal(sid, IDS.studentAlice); const dr = await dismissal(sid, IDS.studentBob);
    const g0 = await globals(); const r0 = [await disRow(dh), await disRow(dr)]; const kh = randomUUID(); const kr = randomUUID();
    const h = await hold(dh, { reason: 'D3', responsibleStaffId: DEACT }, PICKUP, kh); const r = await retain(dr, { responsibleStaffId: DEACT }, PICKUP, kr);
    const g1 = await globals(); const r1 = [await disRow(dh), await disRow(dr)];
    note(`4a: app_user deactivated, membership.deactivated_at=${memb.deactivated_at}: hold ${rc(h)} retain ${rc(r)} globals unchanged=${g0 === g1} rows unchanged=${r0[0] === r1[0] && r0[1] === r1[1]} idem=${(await idemFor(kh)) + (await idemFor(kr))}`);
    assert.equal(rc(h), '422/RESPONSIBLE_STAFF_INVALID'); assert.equal(rc(r), '422/RESPONSIBLE_STAFF_INVALID'); assert.equal(g0, g1);
    await deactUser(DEACT, false);
    const h2 = await hold(dh, { reason: 'D3', responsibleStaffId: DEACT }, PICKUP, kh); const r2 = await retain(dr, { responsibleStaffId: DEACT }, PICKUP, kr);
    note(`4b: after reactivation, same keys: hold ${rc(h2)} staff=${h2.json().responsibleStaffId === DEACT} retain ${rc(r2)} staff=${r2.json().responsibleStaffId === DEACT}`);
    assert.equal(h2.statusCode, 200); assert.equal(r2.statusCode, 200);
    // membership-deactivated control (regression)
    await deactMemb(DMEMB, true); const d3 = await dismissal(sid, IDS.studentCarol); const h3 = await hold(d3, { responsibleStaffId: DMEMB }); await deactMemb(DMEMB, false);
    note(`4c: membership deactivated (app_user active): hold ${rc(h3)}`); assert.equal(rc(h3), '422/RESPONSIBLE_STAFF_INVALID');
    // deactivation between pre-check and write transaction
    for (const [label, fn, re] of [['hold', (d: string) => hold(d, { reason: 'LATE', responsibleStaffId: LATE }), /holdDismissal/], ['retain', (d: string) => retain(d, { responsibleStaffId: LATE }), /retainDismissal/]] as const) {
      const d = await dismissal(sid, IDS.studentJordan); const rowBefore = await disRow(d); let g = '';
      const x = await inTxRace(re, async () => { await deactUser(LATE, true); g = await globals(); }, () => fn(d));
      const ok = rc(x.r) === '422/RESPONSIBLE_STAFF_INVALID' && (await disRow(d)) === rowBefore && g === (await globals());
      note(`4d: ${label}: app_user deactivated inside the window: fired=${x.fired} ${rc(x.r)} nothing written=${ok}`); assert.ok(ok);
      await deactUser(LATE, false);
    }
  });
});

// ============ item 5: D-4 ============
describe('item5 D-4 non-uuid staff id', { concurrency: 1 }, () => {
  it('422 on every value, nothing written', async () => {
    const sid = await session(); const out: string[] = []; let bad = 0; const res: Record<string, string> = {};
    const vals: Record<string, unknown> = { 'not-a-uuid': 'not-a-uuid', empty: '', space: ' ', sqli: "x' OR '1'='1", braces: `{${STAFF}}`, trailingSpace: `${STAFF} `, nonHex36: 'zzzzzzzz-zzzz-4zzz-8zzz-zzzzzzzzzzzz', noHyphens: STAFF.replace(/-/g, ''), long: 'a'.repeat(5000), unicode: '３３３３３３３３-3333-4333-8333-333333580006', number: 12345, object: { id: STAFF }, upperCaseOfValidStaff: STAFF.toUpperCase() };
    for (const [n, val] of Object.entries(vals)) {
      const dh = await dismissal(sid, IDS.studentAlice); const dr = await dismissal(sid, IDS.studentBob);
      const g0 = await globals(); const h = await hold(dh, { reason: 'D4', responsibleStaffId: val }); const r = await retain(dr, { responsibleStaffId: val }); const g1 = await globals();
      res[n] = `${rc(h)} ${rc(r)}`;
      const nothing = g0 === g1;
      if (n !== 'upperCaseOfValidStaff' && (h.statusCode >= 500 || r.statusCode >= 500 || h.statusCode === 200 || r.statusCode === 200 || !nothing)) bad++;
      out.push(`${n}: hold ${rc(h)} retain ${rc(r)} nothingWritten=${nothing}${h.statusCode === 200 ? ` storedStaff=${JSON.parse(await disRow(dh)).held_responsible_staff_id}` : ''}`);
    }
    for (const o of out) note(`5: ${o}`);
    assert.equal(bad, 0);
    for (const n of ['not-a-uuid', 'empty', 'space', 'sqli', 'braces', 'trailingSpace', 'nonHex36', 'long', 'unicode']) assert.equal(res[n], '422/RESPONSIBLE_STAFF_INVALID 422/RESPONSIBLE_STAFF_INVALID', n);
  });
});

// ============ item 6 (partial): roles/seed ============
describe('item6 roles/seed', { concurrency: 1 }, () => {
  it('userOakRcc and cover', async () => {
    const rows = await db.all(`SELECT user_id, school_id, roles_json, deactivated_at FROM membership WHERE user_id IN (?, ?) ORDER BY user_id`, [IDS.userOakRcc, IDS.userOakExceptionCover]);
    note(`6: ${JSON.stringify(rows.map((r: any) => ({ u: r.user_id.slice(-4), roles: typeof r.roles_json === 'string' ? JSON.parse(r.roles_json) : r.roles_json, deact: r.deactivated_at })))}`);
    const rr = (id: string) => rows.filter((r: any) => r.user_id === id).map((r: any) => (typeof r.roles_json === 'string' ? JSON.parse(r.roles_json) : r.roles_json).slice().sort().join('+'));
    assert.deepEqual(rr(IDS.userOakRcc), ['pickup_staff+rcc_operator']); assert.deepEqual(rr(IDS.userOakExceptionCover), ['pickup_staff']);
  });
});
