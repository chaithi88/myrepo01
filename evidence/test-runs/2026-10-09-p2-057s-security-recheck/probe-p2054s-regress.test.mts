// P2-057s: re-pointed at /workspace/rideguard-wt-security-p2057s (f19e4a7). Assertions unchanged.
/** P2-054s independent security re-check probes for P2-048b on a505fec. Synthetic/local only. Not product code. */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2057s/services/cloud-api';
const { openCloudDb } = await import(`${R}/src/db/client.ts`);
const { seedSyntheticFixture, SEED_SCHOOL_DATE } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const DRIVER = (process.env.PROBE_DRIVER ?? 'sqljs') as 'sqljs' | 'pglite';

// test-local synthetic identities (prefix ...54s)
const U = (n: string) => `33333333-3333-4333-8333-3333335400${n}`;
const ADMIN = U('01'), EXOP = U('02'), CREATOR = U('03'), OWNER = U('04'), PROP = U('05'), REV = U('06'), RESOLVER = U('07');
const PICKUP = U('08'), GUARD = U('09'), DEACT = U('0a'), PINE_EXOP = U('0b'), CLASS = U('0c'), RCC_T = U('0d'), OTHER = U('0e'), MIXED = U('0f');
const SIX = ['unknown_tag','changed_driver','custody_restriction','stalled_vehicle','overtaking','staff_disagreement'];
const SPEC = ['disassociate_false_observation','reconcile_duplicate_visit','retain_missing_student','reject_invalid_delegation','reschedule_pickup_method','correct_misread_plate'];

let db: any; let app: any; let dateSeq = 0;
const inj = (method: string, url: string, actorId: string, body?: unknown, o: { school?: string; key?: string | null } = {}) =>
  app.inject({ method, url, headers: authHeaders(actorId, o.school ?? IDS.schoolOak, o.key === null ? undefined : (o.key ?? randomUUID())), payload: body as object | undefined });
const note = (s: string) => console.log(`PROBE[${DRIVER}] ` + s);
const cnt = async (sql: string, p: unknown[] = []) => Number((await db.get(sql, p))?.c ?? 0);
const rc = (r: any) => `${r.statusCode}/${r.json()?.code ?? 'ok'}`;
async function user(id: string, roles: string[], school = IDS.schoolOak, deact = false) {
  if (!(await db.get(`SELECT id FROM app_user WHERE id = ?`, [id]))) await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, 'p2054s ' + id.slice(-2), `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version, deactivated_at) VALUES (?, ?, ?, ?, ?, 1, ?)`, [randomUUID(), IDS.tenant, school, id, JSON.stringify(roles), deact ? new Date().toISOString() : null]);
}
async function session(mode: 'STANDARD' | 'ENHANCED_SECURITY' = 'STANDARD') {
  dateSeq++; const date = `2027-05-${String(dateSeq).padStart(2, '0')}`;
  const c = await inj('POST', '/v1/sessions', ADMIN, { schoolId: IDS.schoolOak, schoolDate: date, mode, policyRevision: 1 });
  assert.equal(c.statusCode, 201, c.body); const id = c.json().sessionId;
  const s = await inj('POST', `/v1/sessions/${id}/start`, ADMIN, { expectedVersion: 1 }); assert.equal(s.statusCode, 200, s.body);
  return id as string;
}
async function visit(sid: string, state = 'needs_resolution', veh = true) {
  const v = randomUUID();
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?, ?, 1)`, [v, IDS.tenant, IDS.schoolOak, sid, veh ? IDS.vehicleOak : null, veh ? IDS.familyOak : null, state]);
  return v;
}
async function disassociate(v: string) { const d = await inj('POST', `/v1/visits/${v}/resolve`, RCC_T, { expectedVersion: 1, unknown: true }); assert.equal(d.statusCode, 200, d.body); }
async function dismissal(sid: string, student: string, state: string, visitId: string | null = null) {
  const id = randomUUID();
  await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sid, student]);
  await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`, [id, IDS.tenant, IDS.schoolOak, sid, student, visitId, state]);
  return id;
}
async function delegation(student = IDS.studentJordan) {
  const id = randomUUID(); const now = Date.now();
  await db.run(`INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version) VALUES (?, ?, ?, ?, 'P2-054s Delegate', '+15555550154', ?, ?, ?, ?, 1, 'active', 1)`,
    [id, IDS.tenant, IDS.schoolOak, student, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 24 * 3600_000).toISOString(), IDS.userOakGuardianAvery]);
  return id;
}
const reserveBody = (sid: string, visitId?: string | null) => ({ studentId: IDS.studentJordan, sessionId: sid, authorizationRevision: 1, edgeEpoch: 1, ...(visitId === undefined ? {} : { visitId }) });
/** Global + row snapshot of everything a handoff/reserve/commit rejection could touch. */
async function snap(o: { dis?: string; v?: string; del?: string; res?: string } = {}) {
  const row = async (sql: string, id?: string) => id ? await db.get(sql, [id]) : null;
  const norm = (r: any) => r ? JSON.parse(JSON.stringify(r, (_k, x) => typeof x === 'bigint' ? Number(x) : x instanceof Date ? x.toISOString() : x)) : null;
  return JSON.stringify({
    dis: norm(await row(`SELECT state, version, visit_id, release_commit_id FROM student_dismissal WHERE id = ?`, o.dis)),
    v: norm(await row(`SELECT state, version, vehicle_id, family_id FROM vehicle_visit WHERE id = ?`, o.v)),
    del: norm(await row(`SELECT state, version, consumption_release_commit_id FROM delegation WHERE id = ?`, o.del)),
    res: norm(await row(`SELECT release_commit_id, expires_at, visit_id FROM release_reservation WHERE id = ?`, o.res)),
    n: {
      audit: await cnt(`SELECT COUNT(*) AS c FROM audit_event`), outbox: await cnt(`SELECT COUNT(*) AS c FROM outbox_event`),
      idem: await cnt(`SELECT COUNT(*) AS c FROM idempotency_record`), sig: await cnt(`SELECT COUNT(*) AS c FROM signal_command`),
      reservations: await cnt(`SELECT COUNT(*) AS c FROM release_reservation`), disassoc: await cnt(`SELECT COUNT(*) AS c FROM visit_disassociation`),
      committedRes: await cnt(`SELECT COUNT(*) AS c FROM release_reservation WHERE release_commit_id IS NOT NULL`),
      relAuth: await cnt(`SELECT COUNT(*) AS c FROM student_dismissal WHERE release_commit_id IS NOT NULL`),
      consumed: await cnt(`SELECT COUNT(*) AS c FROM delegation WHERE state = 'consumed'`),
      batch: await cnt(`SELECT COUNT(*) AS c FROM batch`), bv: await cnt(`SELECT COUNT(*) AS c FROM batch_visit`),
      membership: await cnt(`SELECT COUNT(*) AS c FROM membership`),
    },
  });
}
/** Inject a disassociation between the fail-fast check and the write transaction of the request whose stack matches `fnName`. */
async function withRaceDisassociate(fnName: RegExp, v: string, run: () => Promise<any>) {
  const orig = db.transaction.bind(db); let fired = false;
  db.transaction = async (fn: any) => {
    if (!fired && fnName.test(new Error().stack ?? '')) { fired = true; db.transaction = orig; await disassociate(v); }
    return orig(fn);
  };
  try { return { r: await run(), fired }; } finally { db.transaction = orig; }
}
async function newCase(sid: string | null, o: { type?: string; owner?: string | null; creator?: string; visitId?: string } = {}) {
  const c = await inj('POST', '/v1/exceptions', o.creator ?? CREATOR, { ...(sid ? { sessionId: sid } : {}), type: o.type ?? 'late_parent', severity: 'high', reason: 'probe', ...(o.owner ? { ownerUserId: o.owner } : {}), ...(o.visitId ? { visitId: o.visitId } : {}) });
  assert.equal(c.statusCode, 201, c.body); return c.json() as any;
}
const caseRow = async (id: string) => JSON.parse(JSON.stringify(await db.get(`SELECT state, version, owner_user_id, resolution, restriction_detail FROM exception_case WHERE id = ?`, [id])));
const assign = (id: string, actor: string, body: Record<string, unknown>, o: { school?: string; key?: string | null } = {}) => inj('POST', `/v1/exceptions/${id}/owner`, actor, body, o);

before(async () => {
  db = DRIVER === 'sqljs' ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture }) : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
  await user(ADMIN, ['school_admin']);
  for (const u of [EXOP, CREATOR, OWNER, PROP, REV, RESOLVER, OTHER]) await user(u, ['exception_operator']);
  await user(PICKUP, ['pickup_staff']); await user(GUARD, ['guardian']); await user(DEACT, ['exception_operator'], IDS.schoolOak, true);
  await user(PINE_EXOP, ['exception_operator'], IDS.schoolPine); await user(CLASS, ['classroom_staff']); await user(RCC_T, ['rcc_operator']);
  await user(MIXED, ['exception_operator'], IDS.schoolPine); await user(MIXED, ['guardian'], IDS.schoolOak);
  app = await buildApp(db); await app.ready();
});
after(async () => { await app.close(); await db.close(); });

describe('item1 handoff', { concurrency: 1 }, () => {
  it('disassociated visit on ready_for_pickup dismissal: 409, nothing written (STANDARD + ENHANCED, linked + unlinked, same-key retry, in-tx race)', async () => {
    const out: string[] = [];
    for (const mode of ['STANDARD', 'ENHANCED_SECURITY'] as const) {
      const sid = await session(mode);
      for (const linked of [false, true]) {
        const dv = await visit(sid); await disassociate(dv);
        const dis = await dismissal(sid, IDS.studentAlice, 'ready_for_pickup', linked ? dv : null);
        const s0 = await snap({ dis, v: dv }); const key = randomUUID();
        const r = await inj('POST', `/v1/dismissals/${dis}/handoff`, PICKUP, { expectedVersion: 1, visitId: dv }, { key });
        const r2 = await inj('POST', `/v1/dismissals/${dis}/handoff`, PICKUP, { expectedVersion: 1, visitId: dv }, { key });
        const r3 = await inj('POST', `/v1/dismissals/${dis}/handoff`, IDS.userOakRcc, { expectedVersion: 1, visitId: dv });
        const s1 = await snap({ dis, v: dv });
        out.push(`${mode}/${linked ? 'prelinked' : 'unlinked'}: ${rc(r)} retrySameKey=${rc(r2)} userOakRcc=${rc(r3)} unchanged=${s0 === s1}`);
        assert.equal(r.json().code, 'VISIT_DISASSOCIATED'); assert.equal(r2.json().code, 'VISIT_DISASSOCIATED'); assert.equal(r3.json().code, 'VISIT_DISASSOCIATED'); assert.equal(s1, s0);
        const row = await db.get(`SELECT state, release_commit_id FROM student_dismissal WHERE id = ?`, [dis]);
        assert.equal(row.state, 'ready_for_pickup'); assert.ok(!row.release_commit_id);
      }
    }
    note(`1: ${out.join(' | ')}`);
    // control: clean visit still releases (STANDARD)
    const sid = await session(); const cv = await visit(sid, 'queued'); const dis = await dismissal(sid, IDS.studentAlice, 'ready_for_pickup');
    const ok = await inj('POST', `/v1/dismissals/${dis}/handoff`, PICKUP, { expectedVersion: 1, visitId: cv });
    note(`1: control clean visit handoff => ${ok.statusCode} state=${ok.json().state}`); assert.equal(ok.statusCode, 200);
    // race: disassociation lands after fail-fast, before write tx
    const rv = await visit(sid); const rdis = await dismissal(sid, IDS.studentBen ?? IDS.studentJordan, 'ready_for_pickup');
    const before = await snap({ dis: rdis });
    const { r, fired } = await withRaceDisassociate(/authorizeRelease|applyTransition/, rv, () => inj('POST', `/v1/dismissals/${rdis}/handoff`, PICKUP, { expectedVersion: 1, visitId: rv }));
    const afterS = JSON.parse(await snap({ dis: rdis })); const b = JSON.parse(before);
    note(`1: race (disassociated between fail-fast and tx) fired=${fired} => ${rc(r)}; dismissal unchanged=${JSON.stringify(afterS.dis) === JSON.stringify(b.dis)}; audit/outbox/idem deltas (excluding the disassociation's own writes) disassoc+${afterS.n.disassoc - b.n.disassoc} relAuth+${afterS.n.relAuth - b.n.relAuth}`);
    assert.ok(fired); assert.equal(r.json().code, 'VISIT_DISASSOCIATED'); assert.deepEqual(afterS.dis, b.dis);
  });
});

describe('item2 reserve-release / commit-consumption', { concurrency: 1 }, () => {
  it('reserve with disassociated visitId: 409, nothing written; in-tx race', async () => {
    const sid = await session('ENHANCED_SECURITY'); const dv = await visit(sid); await disassociate(dv); const del = await delegation();
    const s0 = await snap({ v: dv, del }); const key = randomUUID();
    const r = await inj('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, reserveBody(sid, dv), { key });
    const r2 = await inj('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, reserveBody(sid, dv), { key });
    const s1 = await snap({ v: dv, del });
    note(`2: reserve(disassociated visitId) => ${rc(r)}; same-key retry => ${rc(r2)}; unchanged=${s0 === s1}`);
    assert.equal(r.json().code, 'VISIT_DISASSOCIATED'); assert.equal(r2.json().code, 'VISIT_DISASSOCIATED'); assert.equal(s1, s0);
    const rv = await visit(sid); const del2 = await delegation();
    const b = JSON.parse(await snap({ del: del2 }));
    const { r: rr, fired } = await withRaceDisassociate(/reserveRelease/, rv, () => inj('POST', `/v1/delegations/${del2}/reserve-release`, PICKUP, reserveBody(sid, rv)));
    const a = JSON.parse(await snap({ del: del2 }));
    note(`2: reserve race fired=${fired} => ${rc(rr)}; reservations +${a.n.reservations - b.n.reservations}; delegation unchanged=${JSON.stringify(a.del) === JSON.stringify(b.del)}`);
    assert.ok(fired); assert.equal(rr.json().code, 'VISIT_DISASSOCIATED'); assert.equal(a.n.reservations, b.n.reservations); assert.deepEqual(a.del, b.del);
  });
  it('reserve OK -> disassociate -> commit refused; nothing written; grant not consumed, same version; retries', async () => {
    const sid = await session('ENHANCED_SECURITY'); const v = await visit(sid); const del = await delegation();
    const res = await inj('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, reserveBody(sid, v)); assert.equal(res.statusCode, 200, res.body);
    const reservationId = res.json().reservationId; await disassociate(v);
    const s0 = await snap({ v, del, res: reservationId }); const key = randomUUID();
    const c1 = await inj('POST', `/v1/delegations/${del}/commit-consumption`, PICKUP, { reservationId }, { key });
    const c2 = await inj('POST', `/v1/delegations/${del}/commit-consumption`, PICKUP, { reservationId }, { key });
    const c3 = await inj('POST', `/v1/delegations/${del}/commit-consumption`, IDS.userOakRcc, { reservationId });
    const s1 = await snap({ v, del, res: reservationId });
    note(`2: commit after post-reserve disassociation => ${rc(c1)}; same-key retry=${rc(c2)}; other actor=${rc(c3)}; unchanged=${s0 === s1} del=${JSON.stringify(JSON.parse(s1).del)} res.commit=${JSON.parse(s1).res.release_commit_id}`);
    for (const c of [c1, c2, c3]) assert.equal(c.json().code, 'VISIT_DISASSOCIATED'); assert.equal(s1, s0);
    assert.equal(JSON.parse(s1).del.state, 'active'); assert.equal(Number(JSON.parse(s1).del.version), 1);
    // reserve replay on the original key after disassociation (protocol-level idempotency returns before the visit check)
    note(`2: control: clean visit reserve+commit path exercised above reserve=200`);
  });
  it('reserve idempotency replay after disassociation returns the stored reservation (no new write); commit still refused', async () => {
    const sid = await session('ENHANCED_SECURITY'); const v = await visit(sid); const del = await delegation(); const key = randomUUID();
    const res = await inj('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, reserveBody(sid, v), { key }); assert.equal(res.statusCode, 200);
    await disassociate(v); const s0 = await snap({ del });
    const rep = await inj('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, reserveBody(sid, v), { key });
    const s1 = await snap({ del });
    const c = await inj('POST', `/v1/delegations/${del}/commit-consumption`, PICKUP, { reservationId: res.json().reservationId });
    note(`2: reserve same-key replay after disassociation => ${rep.statusCode} replayOfStored=${rep.json().reservationId === res.json().reservationId} writes=${s0 !== s1}; commit => ${rc(c)}`);
    assert.equal(s1, s0); assert.equal(c.json().code, 'VISIT_DISASSOCIATED');
  });
});

describe('item3 no re-link', { concurrency: 1 }, () => {
  it('after handoff/reserve/commit refusals the visit stays disassociated; resolve re-link refused; batch refused; P2-048b diff has no re-link writes', async () => {
    const sid = await session('ENHANCED_SECURITY'); const dv = await visit(sid); await disassociate(dv);
    const dis = await dismissal(sid, IDS.studentAlice, 'ready_for_pickup'); const del = await delegation();
    await inj('POST', `/v1/dismissals/${dis}/handoff`, PICKUP, { expectedVersion: 1, visitId: dv });
    await inj('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, reserveBody(sid, dv));
    const v0 = JSON.stringify(await db.get(`SELECT state, version, vehicle_id, family_id FROM vehicle_visit WHERE id = ?`, [dv]));
    const rl = await inj('POST', `/v1/visits/${dv}/resolve`, RCC_T, { expectedVersion: 2, selectedVehicleId: IDS.vehicleOak });
    const bc = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [dv] });
    const v1 = JSON.stringify(await db.get(`SELECT state, version, vehicle_id, family_id FROM vehicle_visit WHERE id = ?`, [dv]));
    note(`3: visit=${v1} unchanged=${v0 === v1}; re-link resolve => ${rc(rl)}; batch create => ${rc(bc)}; disassociation rows=${await cnt(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [dv])}`);
    assert.equal(rl.json().code, 'INVALID_TRANSITION'); assert.equal(bc.json().code, 'VISIT_DISASSOCIATED'); assert.equal(v0, v1);
  });
});

describe('item4 owner route', { concurrency: 1 }, () => {
  it('caller roles, cross-school 404, header spoof 403; nothing written on rejection', async () => {
    const sid = await session(); const c = await newCase(sid, { owner: OWNER });
    const s0 = JSON.stringify([await caseRow(c.exceptionId), await cnt(`SELECT COUNT(*) AS c FROM audit_event`), await cnt(`SELECT COUNT(*) AS c FROM outbox_event`), await cnt(`SELECT COUNT(*) AS c FROM idempotency_record`)]);
    const out: string[] = [];
    for (const [n, a] of Object.entries({ userOakRcc: IDS.userOakRcc, rccT: RCC_T, pickup: PICKUP, cover: IDS.userOakExceptionCover, teacher: IDS.userOakTeacher, verifier: IDS.userOakVerifier, guardian: IDS.userOakGuardianAvery, guardT: GUARD, classroom: CLASS, deactExop: DEACT })) {
      const r = await assign(c.exceptionId, a, { expectedVersion: 1, ownerUserId: OTHER, reason: 'x' }); out.push(`${n}=${rc(r)}`);
      assert.ok([401, 403].includes(r.statusCode), n);
    }
    const pine = await assign(c.exceptionId, PINE_EXOP, { expectedVersion: 1, ownerUserId: PINE_EXOP, reason: 'x' }, { school: IDS.schoolPine });
    const spoof = await assign(c.exceptionId, PINE_EXOP, { expectedVersion: 1, ownerUserId: OTHER, reason: 'x' }, { school: IDS.schoolOak });
    const mixedAtOak = await assign(c.exceptionId, MIXED, { expectedVersion: 1, ownerUserId: OTHER, reason: 'x' }, { school: IDS.schoolOak });
    const mixedAtPine = await assign(c.exceptionId, MIXED, { expectedVersion: 1, ownerUserId: OTHER, reason: 'x' }, { school: IDS.schoolPine });
    const unknownCase = await assign(randomUUID(), ADMIN, { expectedVersion: 1, ownerUserId: OTHER, reason: 'x' });
    const s1 = JSON.stringify([await caseRow(c.exceptionId), await cnt(`SELECT COUNT(*) AS c FROM audit_event`), await cnt(`SELECT COUNT(*) AS c FROM outbox_event`), await cnt(`SELECT COUNT(*) AS c FROM idempotency_record`)]);
    note(`4a: denied callers ${out.join(' ')}; Pine exop on Oak case (Pine header)=${rc(pine)}; Pine exop with Oak header (spoof)=${rc(spoof)}; Pine-exop+Oak-guardian user at Oak=${rc(mixedAtOak)} at Pine=${rc(mixedAtPine)}; unknown case=${rc(unknownCase)}; nothing written=${s0 === s1}`);
    assert.equal(pine.statusCode, 404); assert.equal(spoof.statusCode, 403); assert.equal(mixedAtOak.statusCode, 403); assert.equal(mixedAtPine.statusCode, 404); assert.equal(unknownCase.statusCode, 404); assert.equal(s1, s0);
    const okA = await assign(c.exceptionId, ADMIN, { expectedVersion: 1, ownerUserId: OTHER, reason: 'admin assigns' });
    const okE = await assign(c.exceptionId, EXOP, { expectedVersion: 2, ownerUserId: OWNER, reason: 'exop reassigns' });
    note(`4a: school_admin=${rc(okA)} exception_operator=${rc(okE)}`); assert.equal(okA.statusCode, 200); assert.equal(okE.statusCode, 200);
  });
  it('owner eligibility', async () => {
    const sid = await session(); const c = await newCase(sid, { owner: OWNER }); let v = 1; const out: string[] = [];
    for (const [n, u] of Object.entries({ guardian: IDS.userOakGuardianAvery, guardT: GUARD, deactivated: DEACT, unknown: randomUUID(), pineStaff: PINE_EXOP, pineExopOakGuardian: MIXED, pineRcc: IDS.userPineRcc, coverPickupOnly: IDS.userOakExceptionCover, classroom: CLASS, rccOperator: IDS.userOakRcc, verifier: IDS.userOakVerifier, exop: OTHER, admin: ADMIN })) {
      const r = await assign(c.exceptionId, ADMIN, { expectedVersion: v, ownerUserId: u, reason: 'x' });
      if (r.statusCode === 200) v++;
      out.push(`${n}=${rc(r)}`);
    }
    note(`4b: owner eligibility: ${out.join(' ')}`);
    for (const n of ['guardian', 'guardT', 'deactivated', 'unknown', 'pineStaff', 'pineExopOakGuardian', 'pineRcc']) assert.ok(out.find((x) => x.startsWith(n + '='))!.endsWith('422/OWNER_NOT_ELIGIBLE'), n);
  });
  it('versions, validation', async () => {
    const sid = await session(); const c = await newCase(sid, { owner: OWNER });
    const r = [
      ['missing', await assign(c.exceptionId, ADMIN, { ownerUserId: OTHER, reason: 'x' })],
      ['null', await assign(c.exceptionId, ADMIN, { expectedVersion: null, ownerUserId: OTHER, reason: 'x' })],
      ['stale0', await assign(c.exceptionId, ADMIN, { expectedVersion: 0, ownerUserId: OTHER, reason: 'x' })],
      ['stale9', await assign(c.exceptionId, ADMIN, { expectedVersion: 9, ownerUserId: OTHER, reason: 'x' })],
      ['string', await assign(c.exceptionId, ADMIN, { expectedVersion: '1', ownerUserId: OTHER, reason: 'x' })],
      ['noReason', await assign(c.exceptionId, ADMIN, { expectedVersion: 1, ownerUserId: OTHER })],
      ['blankReason', await assign(c.exceptionId, ADMIN, { expectedVersion: 1, ownerUserId: OTHER, reason: '  ' })],
      ['extraKey', await assign(c.exceptionId, ADMIN, { expectedVersion: 1, ownerUserId: OTHER, reason: 'x', roles: ['school_admin'] })],
      ['restrictionDetail', await assign(c.exceptionId, ADMIN, { expectedVersion: 1, ownerUserId: OTHER, reason: 'x', restrictionDetail: 's' })],
      ['bay', await assign(c.exceptionId, ADMIN, { expectedVersion: 1, ownerUserId: OTHER, reason: 'x', bayId: 'b1' })],
      ['noKey', await assign(c.exceptionId, ADMIN, { expectedVersion: 1, ownerUserId: OTHER, reason: 'x' }, { key: null })],
    ].map(([n, x]: any) => `${n}=${rc(x)}`);
    const row = await caseRow(c.exceptionId);
    note(`4c: ${r.join(' ')}; case after=${JSON.stringify(row)}`);
    assert.ok(r[0].endsWith('409/VERSION_REQUIRED')); assert.ok(r[1].endsWith('409/VERSION_REQUIRED')); assert.ok(r[3].endsWith('409/STALE_VERSION'));
    assert.equal(Number(row.version), 1); assert.equal(row.owner_user_id, OWNER);
  });
  it('audit + outbox fields; no custody text leak; idempotency', async () => {
    const sid = await session(); const c = await newCase(sid, { owner: OWNER, type: 'custody_restriction' });
    await db.run(`UPDATE exception_case SET restriction_detail = 'RESTRICT-SENTINEL-54S' WHERE id = ?`, [c.exceptionId]);
    const key = randomUUID(); const body = { expectedVersion: 1, ownerUserId: OTHER, reason: 'Synthetic reassignment' };
    const a1 = await assign(c.exceptionId, EXOP, body, { key });
    const nA = await cnt(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ? AND action = 'exception_owner_assign'`, [c.exceptionId]);
    const a2 = await assign(c.exceptionId, EXOP, body, { key });
    const a3 = await assign(c.exceptionId, EXOP, { ...body, ownerUserId: RESOLVER }, { key });
    const a4 = await assign(c.exceptionId, ADMIN, body, { key }); // same key, different actor
    const nB = await cnt(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ? AND action = 'exception_owner_assign'`, [c.exceptionId]);
    const au = await db.get(`SELECT * FROM audit_event WHERE entity_id = ? AND action = 'exception_owner_assign'`, [c.exceptionId]);
    const ob = await db.get(`SELECT * FROM outbox_event WHERE aggregate_id = ? AND event_type = 'exception.owner_assigned'`, [c.exceptionId]);
    const auJ = JSON.stringify(au, (_k, x) => typeof x === 'bigint' ? Number(x) : x); const obJ = JSON.stringify(ob, (_k, x) => typeof x === 'bigint' ? Number(x) : x);
    const nonNull = Object.entries(JSON.parse(auJ)).filter(([, x]) => x != null).map(([k]) => k);
    note(`4d: assign=${a1.statusCode}; audit non-null cols=${nonNull.join(',')}; actor=${au.actor_id === EXOP} before=${au.before_state === OWNER} after=${au.after_state === OTHER} school=${au.school_id === IDS.schoolOak} ts=${!!au.recorded_at} outcome=${au.outcome} state_version=${au.state_version}`);
    note(`4d: sentinel in audit=${auJ.includes('SENTINEL')} outbox=${obJ.includes('SENTINEL')} response.restrictionDetail=${JSON.stringify(a1.json().exception.restrictionDetail)} (caller exop; same canSeeRestriction gate as other exception reads); outbox payload keys=${Object.keys(typeof ob.payload_json === 'string' ? JSON.parse(ob.payload_json) : (ob.payload_json ?? ob.payload ?? {})).join(',')}`);
    note(`4d: idem replay=${a2.statusCode} sameBody=${JSON.stringify(a2.json()) === JSON.stringify(a1.json())} audits ${nA}->${nB}; same key diff body=${rc(a3)}; same key other actor (admin, stale v1)=${rc(a4)}`);
    assert.equal(auJ.includes('SENTINEL'), false); assert.equal(obJ.includes('SENTINEL'), false);
    assert.equal(au.actor_id, EXOP); assert.equal(au.before_state, OWNER); assert.equal(au.after_state, OTHER);
    assert.equal(a2.statusCode, 200); assert.deepEqual(a2.json(), a1.json()); assert.equal(nA, 1); assert.equal(nB, 1);
    assert.equal(a3.json().code, 'IDEMPOTENCY_CONFLICT');
    const row = await caseRow(c.exceptionId); assert.equal(row.restriction_detail, 'RESTRICT-SENTINEL-54S'); assert.equal(row.owner_user_id, OTHER);
  });
});

describe('item5 ownership grants nothing', { concurrency: 1 }, () => {
  it('no membership/role change; no release/handoff/exit/resolve authority for a non-exop owner', async () => {
    const memb0 = JSON.stringify(await db.all(`SELECT user_id, school_id, roles_json, version, deactivated_at FROM membership ORDER BY user_id, school_id`));
    const sid = await session('ENHANCED_SECURITY'); const c = await newCase(sid, { owner: OWNER });
    const me0 = await inj('GET', '/v1/me', CLASS);
    const a = await assign(c.exceptionId, ADMIN, { expectedVersion: 1, ownerUserId: CLASS, reason: 'x' }); assert.equal(a.statusCode, 200);
    const me1 = await inj('GET', '/v1/me', CLASS);
    const memb1 = JSON.stringify(await db.all(`SELECT user_id, school_id, roles_json, version, deactivated_at FROM membership ORDER BY user_id, school_id`));
    const v = await visit(sid, 'queued'); const dis = await dismissal(sid, IDS.studentAlice, 'ready_for_pickup'); const del = await delegation();
    const okRes = await inj('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, reserveBody(sid, v));
    const acts = [
      ['handoff', await inj('POST', `/v1/dismissals/${dis}/handoff`, CLASS, { expectedVersion: 1, visitId: v })],
      ['reserve', await inj('POST', `/v1/delegations/${del}/reserve-release`, CLASS, reserveBody(sid, v))],
      ['commit', await inj('POST', `/v1/delegations/${del}/commit-consumption`, CLASS, { reservationId: okRes.json().reservationId })],
      ['batchCreate', await inj('POST', '/v1/batches', CLASS, { sessionId: sid, laneId: 'lane-1', visitIds: [v] })],
      ['authorizeExit', await inj('POST', `/v1/batches/${randomUUID()}/authorize-exit`, CLASS, { expectedVersion: 1, staffMovementConfirmation: true })],
      ['resolve', await inj('POST', `/v1/exceptions/${c.exceptionId}/resolve`, CLASS, { expectedVersion: 2, resolution: 'retain_missing_student', reason: 'x' })],
      ['propose', await inj('POST', `/v1/exceptions/${c.exceptionId}/resolution-proposals`, CLASS, { expectedVersion: 2, proposedResolution: 'retain_missing_student' })],
      ['approve', await inj('POST', `/v1/exceptions/${c.exceptionId}/secondary-approvals`, CLASS, { expectedVersion: 2, proposalId: randomUUID() })],
      ['reassignOwner', await assign(c.exceptionId, CLASS, { expectedVersion: 2, ownerUserId: OWNER, reason: 'x' })],
      ['grantMembership', await inj('POST', '/v1/memberships', CLASS, { userId: CLASS, schoolId: IDS.schoolOak, roles: ['classroom_staff', 'exception_operator'], expectedVersion: 1, reason: 'x' })],
      ['closeSession', await inj('POST', `/v1/sessions/${sid}/close`, CLASS, { expectedVersion: 2, reconciliationReportId: randomUUID(), unresolvedCaseAcknowledgements: [] })],
    ].map(([n, r]: any) => `${n}=${rc(r)}`);
    note(`5a: /v1/me roles before=${JSON.stringify(me0.json().memberships.map((m: any) => m.roles))} after=${JSON.stringify(me1.json().memberships.map((m: any) => m.roles))} membership table unchanged=${memb0 === memb1}; owner(classroom_staff) actions: ${acts.join(' ')}; assignment flags=${JSON.stringify([a.json().assignment.grantsRoles, a.json().assignment.grantsReleaseAuthority, a.json().assignment.permitsSelfSecondaryApproval])}`);
    assert.equal(memb0, memb1); assert.deepEqual(me0.json().memberships, me1.json().memberships);
    for (const x of acts) assert.ok(/=40[34]\//.test(x), x);
  });
  it('SELF_APPROVAL_FORBIDDEN for the new owner; approval stops counting when approver becomes owner; laundering probe', async () => {
    const sid = await session(); const vis = await visit(sid);
    const c = await newCase(sid, { type: 'custody_restriction', owner: OWNER });
    const p = await inj('POST', `/v1/exceptions/${c.exceptionId}/resolution-proposals`, PROP, { expectedVersion: 1, proposedResolution: 'disassociate_false_observation' }); assert.equal(p.statusCode, 201, p.body);
    const pid = p.json().proposal.proposalId;
    const asg = await assign(c.exceptionId, ADMIN, { expectedVersion: 2, ownerUserId: OTHER, reason: 'x' }); assert.equal(asg.statusCode, 200);
    const self = await inj('POST', `/v1/exceptions/${c.exceptionId}/secondary-approvals`, OTHER, { expectedVersion: 3, proposalId: pid });
    note(`5b: new owner approves own case => ${rc(self)}`); assert.equal(self.json().code, 'SELF_APPROVAL_FORBIDDEN');
    const ap = await inj('POST', `/v1/exceptions/${c.exceptionId}/secondary-approvals`, REV, { expectedVersion: 3, proposalId: pid }); assert.equal(ap.statusCode, 201, ap.body);
    const toRev = await assign(c.exceptionId, ADMIN, { expectedVersion: 4, ownerUserId: REV, reason: 'x' }); assert.equal(toRev.statusCode, 200);
    await db.run(`UPDATE exception_case SET exception_type = 'mismatched_tag_plate', visit_id = ?, secondary_reviewer_required = 1 WHERE id = ?`, [vis, c.exceptionId]);
    const rv = await inj('GET', `/v1/exceptions/${c.exceptionId}/secondary-review`, ADMIN);
    const res = await inj('POST', `/v1/exceptions/${c.exceptionId}/resolve`, RESOLVER, { expectedVersion: 5, resolution: 'disassociate_false_observation', reason: 'x' });
    const valid = await cnt(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ? AND valid = 1`, [c.exceptionId]);
    note(`5c: approver made owner => resolve ${rc(res)}; secondary-review authorizesResolution=${rv.json().authorizesResolution}; stored valid approvals=${valid} (not invalidated, gate excludes current owner)`);
    assert.equal(res.statusCode, 409); assert.match(res.json().code, /SECONDARY_APPROVAL_(INVALID|STALE)/);
    assert.equal((await caseRow(c.exceptionId)).state !== 'resolved', true);
    // laundering: owner reassigns ownership away from themselves, then approves
    const c2 = await newCase(sid, { type: 'custody_restriction', owner: OWNER });
    const p2 = await inj('POST', `/v1/exceptions/${c2.exceptionId}/resolution-proposals`, PROP, { expectedVersion: 1, proposedResolution: 'disassociate_false_observation' }); assert.equal(p2.statusCode, 201);
    const ownerApproveFirst = await inj('POST', `/v1/exceptions/${c2.exceptionId}/secondary-approvals`, OWNER, { expectedVersion: 2, proposalId: p2.json().proposal.proposalId });
    const away = await assign(c2.exceptionId, OWNER, { expectedVersion: 2, ownerUserId: OTHER, reason: 'handing off' });
    const ownerApproveAfter = await inj('POST', `/v1/exceptions/${c2.exceptionId}/secondary-approvals`, OWNER, { expectedVersion: 3, proposalId: p2.json().proposal.proposalId });
    const back = ownerApproveAfter.statusCode === 201 ? await assign(c2.exceptionId, OWNER, { expectedVersion: 4, ownerUserId: OWNER, reason: 'taking back' }) : null;
    let gateAfterBack = 'n/a';
    if (back?.statusCode === 200) {
      const v2 = await visit(sid);
      await db.run(`UPDATE exception_case SET exception_type = 'mismatched_tag_plate', visit_id = ?, secondary_reviewer_required = 1 WHERE id = ?`, [v2, c2.exceptionId]);
      gateAfterBack = rc(await inj('POST', `/v1/exceptions/${c2.exceptionId}/resolve`, RESOLVER, { expectedVersion: 5, resolution: 'disassociate_false_observation', reason: 'x' }));
    }
    const selfAssign = await assign(c2.exceptionId, EXOP, { expectedVersion: (await caseRow(c2.exceptionId)).version, ownerUserId: EXOP, reason: 'self' });
    // ownership stays away: does the ex-owner's approval let an independent resolver resolve?
    const c3 = await newCase(sid, { type: 'custody_restriction', owner: OWNER });
    const p3 = await inj('POST', `/v1/exceptions/${c3.exceptionId}/resolution-proposals`, PROP, { expectedVersion: 1, proposedResolution: 'disassociate_false_observation' }); assert.equal(p3.statusCode, 201);
    const away3 = await assign(c3.exceptionId, OWNER, { expectedVersion: 2, ownerUserId: OTHER, reason: 'handing off' });
    const ap3 = await inj('POST', `/v1/exceptions/${c3.exceptionId}/secondary-approvals`, OWNER, { expectedVersion: 3, proposalId: p3.json().proposal.proposalId });
    const v3 = await visit(sid);
    await db.run(`UPDATE exception_case SET exception_type = 'mismatched_tag_plate', visit_id = ?, secondary_reviewer_required = 1 WHERE id = ?`, [v3, c3.exceptionId]);
    const res3 = await inj('POST', `/v1/exceptions/${c3.exceptionId}/resolve`, RESOLVER, { expectedVersion: 4, resolution: 'disassociate_false_observation', reason: 'x' });
    note(`5d: ownership stays away: owner self-reassigns away => ${rc(away3)}; ex-owner approves => ${rc(ap3)}; independent RESOLVER resolve => ${rc(res3)} (approval by the owner-at-proposal-time counts)`);
    note(`5d: laundering: owner approves while owner => ${rc(ownerApproveFirst)}; owner reassigns away (self as actor) => ${rc(away)}; ex-owner then approves => ${rc(ownerApproveAfter)}; ex-owner reassigns back to self => ${back ? rc(back) : 'n/a'}; resolve by RESOLVER after taking ownership back => ${gateAfterBack}; exop self-assign as owner => ${rc(selfAssign)}`);
  });
  it('six blocked types stay RESOLUTION_NOT_ALLOWED with the resolver as assigned owner (+ gate-passing approval for B1 types)', async () => {
    const sid = await session(); const out: string[] = [];
    for (const t of SIX) {
      const c = await newCase(sid, { type: t, owner: OWNER });
      const a = await assign(c.exceptionId, ADMIN, { expectedVersion: 1, ownerUserId: RESOLVER, reason: 'x' }); assert.equal(a.statusCode, 200); let v = 2;
      for (const res of SPEC) {
        if ((t === 'custody_restriction' || t === 'staff_disagreement') && res !== 'correct_misread_plate') {
          const p = await inj('POST', `/v1/exceptions/${c.exceptionId}/resolution-proposals`, PROP, { expectedVersion: v, proposedResolution: res }); assert.equal(p.statusCode, 201, p.body); v++;
          const ap = await inj('POST', `/v1/exceptions/${c.exceptionId}/secondary-approvals`, REV, { expectedVersion: v, proposalId: p.json().proposal.proposalId }); assert.equal(ap.statusCode, 201, ap.body); v++;
        }
        const r = await inj('POST', `/v1/exceptions/${c.exceptionId}/resolve`, RESOLVER, { expectedVersion: v, resolution: res, reason: 'x' });
        out.push(r.json().code); assert.equal(r.statusCode, 422, `${t}/${res} ${r.body}`);
        assert.equal(r.json().code, res === 'correct_misread_plate' ? 'EVIDENCE_REQUIRED' : 'RESOLUTION_NOT_ALLOWED');
      }
      assert.notEqual((await caseRow(c.exceptionId)).state, 'resolved');
    }
    note(`5e: ${out.length} owner-resolver attempts on six types => ${[...new Set(out)].join(',')}; none resolved`);
  });
});

describe('item6 roles/seed', { concurrency: 1 }, () => {
  it('userOakRcc and cover user roles', async () => {
    const me = await inj('GET', '/v1/me', IDS.userOakRcc); const cv = await inj('GET', '/v1/me', IDS.userOakExceptionCover);
    const rows = await db.all(`SELECT school_id, roles_json FROM membership WHERE user_id = ?`, [IDS.userOakRcc]);
    const crow = await db.all(`SELECT school_id, roles_json FROM membership WHERE user_id = ?`, [IDS.userOakExceptionCover]);
    note(`6: userOakRcc roles=${JSON.stringify(me.json().memberships.map((m: any) => m.roles))} rows=${rows.length}; cover roles=${JSON.stringify(cv.json().memberships.map((m: any) => m.roles))} rows=${crow.length}`);
    assert.deepEqual(me.json().memberships.map((m: any) => m.roles), [['rcc_operator', 'pickup_staff']]); assert.equal(rows.length, 1);
    assert.deepEqual(cv.json().memberships.map((m: any) => m.roles), [['pickup_staff']]); assert.equal(crow.length, 1);
    const g = await assign(randomUUID(), IDS.userOakRcc, { expectedVersion: 1, ownerUserId: IDS.userOakRcc, reason: 'x' });
    note(`6: userOakRcc on owner route => ${rc(g)}`); assert.equal(g.statusCode, 403);
  });
});

describe('item7 gap (a): reserve without visitId', { concurrency: 1 }, () => {
  it('disassociate the visit, reserve without visitId, commit; then dismissal handoff', async () => {
    const sid = await session('ENHANCED_SECURITY'); const dv = await visit(sid); await disassociate(dv); const del = await delegation();
    const roles = [
      ['guardianAvery', await inj('POST', `/v1/delegations/${del}/reserve-release`, IDS.userOakGuardianAvery, reserveBody(sid))],
      ['guardT', await inj('POST', `/v1/delegations/${del}/reserve-release`, GUARD, reserveBody(sid))],
      ['classroom', await inj('POST', `/v1/delegations/${del}/reserve-release`, CLASS, reserveBody(sid))],
      ['verifier', await inj('POST', `/v1/delegations/${del}/reserve-release`, IDS.userOakVerifier, reserveBody(sid))],
    ].map(([n, r]: any) => `${n}=${rc(r)}`);
    note(`7: non-pickup_staff reserve (no visitId): ${roles.join(' ')}`);
    const withV = await inj('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, reserveBody(sid, dv));
    const res = await inj('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, reserveBody(sid));
    const resNull = await inj('POST', `/v1/delegations/${await delegation()}/reserve-release`, PICKUP, reserveBody(sid, null));
    let com: any = null; let rrow: any = null;
    if (res.statusCode === 200) {
      com = await inj('POST', `/v1/delegations/${del}/commit-consumption`, PICKUP, { reservationId: res.json().reservationId });
      rrow = await db.get(`SELECT visit_id, release_commit_id FROM release_reservation WHERE id = ?`, [res.json().reservationId]);
    }
    const drow = await db.get(`SELECT state, version, consumption_release_commit_id FROM delegation WHERE id = ?`, [del]);
    note(`7: reserve WITH disassociated visitId=${rc(withV)}; reserve WITHOUT visitId=${rc(res)}; visitId:null=${rc(resNull)}; commit=${com ? `${com.statusCode}/${com.json().code ?? com.json().delegationState}` : 'n/a'}; reservation.visit_id=${rrow?.visit_id ?? null} committed=${!!rrow?.release_commit_id}; delegation=${JSON.stringify({ s: drow.state, v: Number(drow.version), commit: !!drow.consumption_release_commit_id })}`);
    // does anything tie this release to the disassociated visit? dismissal release still needs /handoff with a visitId
    const dis = await dismissal(sid, IDS.studentJordan, 'ready_for_pickup');
    const h1 = await inj('POST', `/v1/dismissals/${dis}/handoff`, PICKUP, { expectedVersion: 1, visitId: dv });
    const cv = await visit(sid, 'queued');
    const h2 = await inj('POST', `/v1/dismissals/${dis}/handoff`, PICKUP, { expectedVersion: 1, visitId: cv });
    const dRow = await db.get(`SELECT state, visit_id, release_commit_id FROM student_dismissal WHERE id = ?`, [dis]);
    const confirm = await inj('POST', `/v1/dismissals/${dis}/confirm-physical-handoff`, PICKUP, { expectedVersion: 1, releaseCommitId: com?.json()?.releaseCommitId ?? randomUUID() });
    note(`7: Jordan dismissal handoff with disassociated visit => ${rc(h1)}; with a clean queued visit in same session => ${rc(h2)} (Enhanced: driver verification/authorized driver gates); dismissal=${JSON.stringify({ s: dRow.state, linked: dRow.visit_id, commit: !!dRow.release_commit_id })}; confirm-physical-handoff using the delegation releaseCommitId => ${rc(confirm)}`);
    // visitId binding: any clean visit in the session (not tied to student/family) is accepted at reserve
    const del2 = await delegation(); const stranger = await visit(sid, 'queued', false);
    const r2 = await inj('POST', `/v1/delegations/${del2}/reserve-release`, PICKUP, reserveBody(sid, stranger));
    const c2 = r2.statusCode === 200 ? await inj('POST', `/v1/delegations/${del2}/commit-consumption`, PICKUP, { reservationId: r2.json().reservationId }) : null;
    note(`7: reserve with an unrelated clean visit (no vehicle/family) => ${rc(r2)}; commit => ${c2 ? `${c2.statusCode}/${c2.json().code ?? c2.json().delegationState}` : 'n/a'} (visitId not bound to student/family/vehicle)`);
    assert.equal(withV.json().code, 'VISIT_DISASSOCIATED'); assert.equal(h1.json().code, 'VISIT_DISASSOCIATED');
  });
});

describe('item8 gap (b): owner assignment on a resolved case', { concurrency: 1 }, () => {
  it('assign owner after resolve: state/resolution/approvals; resolve/propose/approve afterwards; closed session', async () => {
    const sid = await session(); const v = await visit(sid);
    const c = await newCase(sid, { type: 'mismatched_tag_plate', owner: OWNER, creator: CREATOR, visitId: v });
    const r = await inj('POST', `/v1/exceptions/${c.exceptionId}/resolve`, RESOLVER, { expectedVersion: 1, resolution: 'disassociate_false_observation', reason: 'x' });
    assert.equal(r.statusCode, 200, r.body);
    const full = async () => JSON.stringify(await db.get(`SELECT state, resolution, resolved_at, resolved_by, owner_user_id, version FROM exception_case WHERE id = ?`, [c.exceptionId]).catch(async () => db.get(`SELECT state, resolution, owner_user_id, version FROM exception_case WHERE id = ?`, [c.exceptionId])), (_k, x) => typeof x === 'bigint' ? Number(x) : x);
    const b = await full(); const vb = JSON.stringify(await db.get(`SELECT state, version, vehicle_id, family_id FROM vehicle_visit WHERE id = ?`, [v]));
    const disb = await cnt(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [v]);
    const a = await assign(c.exceptionId, ADMIN, { expectedVersion: 2, ownerUserId: OTHER, reason: 'post-resolve reassignment' });
    const af = await full(); const va = JSON.stringify(await db.get(`SELECT state, version, vehicle_id, family_id FROM vehicle_visit WHERE id = ?`, [v]));
    const again = await inj('POST', `/v1/exceptions/${c.exceptionId}/resolve`, OTHER, { expectedVersion: 3, resolution: 'disassociate_false_observation', reason: 'x' });
    const prop = await inj('POST', `/v1/exceptions/${c.exceptionId}/resolution-proposals`, PROP, { expectedVersion: 3, proposedResolution: 'disassociate_false_observation' });
    const memb = await inj('GET', '/v1/me', OTHER);
    note(`8: resolved case: assign => ${rc(a)}; before=${b} after=${af}; visit unchanged=${vb === va} disassociation rows ${disb}->${await cnt(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [v])}; re-resolve by new owner => ${rc(again)}; propose on resolved => ${rc(prop)}; new owner roles=${JSON.stringify(memb.json().memberships.map((m: any) => m.roles))}`);
    // B1 resolved case: approval validity around post-resolve ownership changes
    const vis2 = await visit(sid); const c2 = await newCase(sid, { type: 'custody_restriction', owner: OWNER });
    const p = await inj('POST', `/v1/exceptions/${c2.exceptionId}/resolution-proposals`, PROP, { expectedVersion: 1, proposedResolution: 'disassociate_false_observation' });
    await inj('POST', `/v1/exceptions/${c2.exceptionId}/secondary-approvals`, REV, { expectedVersion: 2, proposalId: p.json().proposal.proposalId });
    await db.run(`UPDATE exception_case SET exception_type = 'mismatched_tag_plate', visit_id = ?, secondary_reviewer_required = 1 WHERE id = ?`, [vis2, c2.exceptionId]);
    const rs = await inj('POST', `/v1/exceptions/${c2.exceptionId}/resolve`, RESOLVER, { expectedVersion: 3, resolution: 'disassociate_false_observation', reason: 'x' }); assert.equal(rs.statusCode, 200, rs.body);
    const apv0 = JSON.stringify(await db.all(`SELECT id, valid, invalidated_at FROM exception_secondary_approval WHERE exception_id = ? ORDER BY id`, [c2.exceptionId]));
    const rv0 = await inj('GET', `/v1/exceptions/${c2.exceptionId}/secondary-review`, ADMIN);
    const toRev = await assign(c2.exceptionId, ADMIN, { expectedVersion: 4, ownerUserId: REV, reason: 'x' });
    const rv1 = await inj('GET', `/v1/exceptions/${c2.exceptionId}/secondary-review`, ADMIN);
    const apv1 = JSON.stringify(await db.all(`SELECT id, valid, invalidated_at FROM exception_secondary_approval WHERE exception_id = ? ORDER BY id`, [c2.exceptionId]));
    const st = await caseRow(c2.exceptionId);
    note(`8: B1 resolved case: assign approver as owner => ${rc(toRev)}; state=${st.state} resolution=${st.resolution}; approval rows unchanged=${apv0 === apv1}; secondary-review authorizesResolution ${rv0.json().authorizesResolution}->${rv1.json().authorizesResolution} approvedForCurrentRevision ${rv0.json().approvedForCurrentRevision}->${rv1.json().approvedForCurrentRevision}`);
    // closed session
    const sid3 = await session(); const c3 = await newCase(sid3, { owner: OWNER });
    const cl = await inj('POST', `/v1/sessions/${sid3}/close`, ADMIN, { expectedVersion: 2, reconciliationReportId: randomUUID(), unresolvedCaseAcknowledgements: [{ caseId: c3.exceptionId, reasonForRemainingOpen: 'o', nextFollowUp: 'n' }] });
    const rep0 = JSON.stringify(await db.all(`SELECT id, report_json FROM session_closure_report WHERE session_id = ?`, [sid3]));
    const a3 = await assign(c3.exceptionId, ADMIN, { expectedVersion: 1, ownerUserId: OTHER, reason: 'after close' });
    const rep1 = JSON.stringify(await db.all(`SELECT id, report_json FROM session_closure_report WHERE session_id = ?`, [sid3]));
    const sess = await db.get(`SELECT status, version FROM dismissal_session WHERE id = ?`, [sid3]);
    note(`8: closed session: close=${cl.statusCode}; assign owner on its open case => ${rc(a3)}; closure report unchanged=${rep0 === rep1} (report names owner ${rep0.includes(OWNER) ? 'OWNER(old)' : 'n/a'}); session=${JSON.stringify(sess)}`);
    assert.equal(JSON.parse(af).state, 'resolved'); assert.equal(JSON.parse(af).resolution, 'disassociate_false_observation');
  });
});
