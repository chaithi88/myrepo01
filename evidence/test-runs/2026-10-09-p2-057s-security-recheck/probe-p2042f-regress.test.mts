// P2-057s: re-pointed at /workspace/rideguard-wt-security-p2057s (f19e4a7). Assertions unchanged.
/** P2-055s regression re-run (via P2-054s) of the P2-042f/P2-045s probes against a505fec (path re-pointed only; assertions unchanged). Synthetic/local only. */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
const R = '/workspace/rideguard-wt-security-p2057s/services/cloud-api';
const { openCloudDb } = await import(`${R}/src/db/client.ts`);
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { assertSecondaryApprovalGate } = await import(`${R}/src/services/exceptionsService.ts`);

const PROP = '33333333-3333-4333-8333-33333333dc01';
const REV = '33333333-3333-4333-8333-33333333dc02';
const CREATOR = '33333333-3333-4333-8333-33333333dc03';
const OWNER = '33333333-3333-4333-8333-33333333dc04';
const RESOLVER = '33333333-3333-4333-8333-33333333dc05';
const PINE_ADMIN = '33333333-3333-4333-8333-33333333dc06';
const PINE_EXOP = '33333333-3333-4333-8333-33333333dc07';
const PINE_OWNER = '33333333-3333-4333-8333-33333333dc08';
const MULTI = '33333333-3333-4333-8333-33333333dc09';
const PICKUP = '33333333-3333-4333-8333-33333333dc0a';
const ADMIN2 = '33333333-3333-4333-8333-33333333dc0b';
const RECON = '0f0f0f0f-0000-4000-8000-00000000c045';
const SIX = ['unknown_tag','changed_driver','custody_restriction','stalled_vehicle','overtaking','staff_disagreement'];
const SPEC = ['disassociate_false_observation','reconcile_duplicate_visit','retain_missing_student','reject_invalid_delegation','reschedule_pickup_method','correct_misread_plate'];
const DRIVER = (process.env.PROBE_DRIVER ?? 'sqljs') as 'sqljs' | 'pglite';

let db: any; let app: any;
const inj = (method: string, url: string, actorId: string, body?: unknown, schoolId = IDS.schoolOak) =>
  app.inject({ method, url, headers: authHeaders(actorId, schoolId, randomUUID()), payload: body as object | undefined });
async function user(id: string, roles: string[], school = IDS.schoolOak) {
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, 'probe ' + id.slice(-4), `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, school, id, JSON.stringify(roles)]);
}
async function session(date: string, school = IDS.schoolOak, admin = IDS.userOakAdmin) {
  const c = await inj('POST', '/v1/sessions', admin, { schoolId: school, schoolDate: date, mode: 'STANDARD', policyRevision: 1 }, school);
  assert.equal(c.statusCode, 201, c.body);
  const id = c.json().sessionId;
  const s = await inj('POST', `/v1/sessions/${id}/start`, admin, { expectedVersion: 1 }, school);
  assert.equal(s.statusCode, 200, s.body);
  return id as string;
}
const ctx = (actorId: string, roles = ['exception_operator'], schoolId = IDS.schoolOak) => ({ actorId, tenantId: IDS.tenant, schoolId, roles, displayName: 'p', membershipVersion: 1 });
async function code(fn: () => Promise<unknown>): Promise<string> { try { await fn(); return 'PASSED_GATE'; } catch (e: any) { return `${e.statusCode ?? e.status}/${e.code}`; } }
const cnt = async (sql: string, p: unknown[] = []) => Number((await db.get(sql, p))?.c ?? 0);
const note = (s: string) => console.log(`PROBE[${DRIVER}] ` + s);
async function custodyCase(sid: string, creator = CREATOR, owner: string | null = OWNER, type = 'custody_restriction', school = IDS.schoolOak) {
  const c = await inj('POST', '/v1/exceptions', creator, { sessionId: sid, type, severity: 'high', reason: 'probe', ...(owner ? { ownerUserId: owner } : {}) }, school);
  assert.equal(c.statusCode, 201, c.body); return c.json().exceptionId as string;
}
async function propose(id: string, v: number, actor = PROP, res = 'retain_missing_student', school = IDS.schoolOak) {
  const r = await inj('POST', `/v1/exceptions/${id}/resolution-proposals`, actor, { expectedVersion: v, proposedResolution: res }, school);
  assert.equal(r.statusCode, 201, r.body); return r.json().proposal;
}
const approve = (id: string, v: number, pid: string, actor: string, extra: Record<string, unknown> = {}, school = IDS.schoolOak) =>
  inj('POST', `/v1/exceptions/${id}/secondary-approvals`, actor, { expectedVersion: v, proposalId: pid, ...extra }, school);

before(async () => {
  db = DRIVER === 'sqljs' ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
    : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
  for (const u of [PROP, REV, CREATOR, OWNER, RESOLVER]) await user(u, ['exception_operator']);
  await user(PINE_ADMIN, ['school_admin'], IDS.schoolPine); await user(PINE_EXOP, ['exception_operator'], IDS.schoolPine); await user(PINE_OWNER, ['exception_operator'], IDS.schoolPine);
  await user(MULTI, ['exception_operator','rcc_operator','pickup_staff']); await user(PICKUP, ['pickup_staff']); await user(ADMIN2, ['school_admin']);
  app = await buildApp(db); await app.ready();
});
after(async () => { await app.close(); await db.close(); });

describe('obs a separation', { concurrency: 1 }, () => {
  it('proposer/creator/owner each 403; non-proposer roles cannot propose; approver cannot author', async () => {
    const sid = await session('2026-12-10');
    const id = await custodyCase(sid, CREATOR, OWNER);
    const denied: string[] = [];
    for (const [n, a] of Object.entries({ admin: IDS.userOakAdmin, rcc: IDS.userOakRcc, cover: IDS.userOakExceptionCover, guardian: IDS.userOakGuardianAvery, pickup: PICKUP, teacher: IDS.userOakTeacher })) {
      const r = await inj('POST', `/v1/exceptions/${id}/resolution-proposals`, a, { expectedVersion: 1, proposedResolution: 'retain_missing_student' });
      denied.push(`${n}=${r.statusCode}/${r.json().code}`); assert.equal(r.statusCode, 403);
    }
    note(`a: propose by non-exop: ${denied.join(' ')}`);
    const p = await propose(id, 1, PROP);
    assert.equal(p.proposerUserId, PROP);
    const row = await db.get(`SELECT proposer_user_id FROM exception_resolution_proposal WHERE id = ?`, [p.proposalId]);
    assert.equal(row.proposer_user_id, PROP);
    const out: string[] = [];
    for (const [n, a] of Object.entries({ proposer: PROP, creator: CREATOR, owner: OWNER })) {
      const r = await approve(id, 2, p.proposalId, a);
      out.push(`${n}=${r.statusCode}/${r.json().code}`); assert.equal(r.statusCode, 403); assert.equal(r.json().code, 'SELF_APPROVAL_FORBIDDEN');
    }
    note(`a: approver ${out.join(' ')} (creator!=owner!=proposer)`);
    const auth: string[] = [];
    for (const [k, v] of [['proposedResolution','reconcile_duplicate_visit'],['proposerUserId',REV],['proposalDigest','x'],['evidenceRevision','r1:evidence:none']] as const) {
      const r = await approve(id, 2, p.proposalId, REV, { [k]: v }); auth.push(`${k}=${r.statusCode}/${r.json().code}`); assert.equal(r.statusCode, 422);
    }
    note(`a: approver-supplied proposal fields: ${auth.join(' ')}`);
    // spoof attempt: caller-specified proposer on proposal creation
    const sp = await inj('POST', `/v1/exceptions/${id}/resolution-proposals`, PROP, { expectedVersion: 2, proposedResolution: 'retain_missing_student', proposerUserId: REV });
    note(`a: propose with proposerUserId spoof => ${sp.statusCode}/${sp.json().code}`); assert.notEqual(sp.statusCode, 201);
    assert.equal(await cnt(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [id]), 0);
    const ok = await approve(id, 2, p.proposalId, REV); assert.equal(ok.statusCode, 201, ok.body);
    note(`a: independent REV approve => 201 authorizesResolution=${ok.json().approval.authorizesResolution}`);
    const g = {
      resolverIsApprover: await code(() => assertSecondaryApprovalGate(db, ctx(REV), id, 'retain_missing_student')),
      resolverIsProposer: await code(() => assertSecondaryApprovalGate(db, ctx(PROP), id, 'retain_missing_student')),
      independent: await code(() => assertSecondaryApprovalGate(db, ctx(RESOLVER), id, 'retain_missing_student')),
      differentResolution: await code(() => assertSecondaryApprovalGate(db, ctx(RESOLVER), id, 'reconcile_duplicate_visit')),
    };
    note(`a: gate ${JSON.stringify(g)}`);
    assert.equal(g.resolverIsApprover, '403/RESOLVER_IS_APPROVER'); assert.equal(g.independent, 'PASSED_GATE');
    // approver later becomes creator (actor_id) -> approval stops counting
    await db.run(`UPDATE exception_case SET actor_id = ? WHERE id = ?`, [REV, id]);
    const gc = await code(() => assertSecondaryApprovalGate(db, ctx(RESOLVER), id, 'retain_missing_student'));
    await db.run(`UPDATE exception_case SET actor_id = ? WHERE id = ?`, [CREATOR, id]);
    note(`a: gate when approver == creator (row edited) => ${gc}`); assert.equal(gc, '409/SECONDARY_APPROVAL_INVALID');
    // approver loses role -> stops counting
    await db.run(`UPDATE membership SET deactivated_at = ? WHERE user_id = ?`, [new Date().toISOString(), REV]);
    const gd = await code(() => assertSecondaryApprovalGate(db, ctx(RESOLVER), id, 'retain_missing_student'));
    await db.run(`UPDATE membership SET deactivated_at = NULL WHERE user_id = ?`, [REV]);
    note(`a: gate when approver deactivated => ${gd}`);
    const rr = await inj('POST', `/v1/exceptions/${id}/resolve`, RESOLVER, { expectedVersion: 3, resolution: 'retain_missing_student', reason: 'x' });
    note(`a: route resolve after valid approval => ${rr.statusCode}/${rr.json().code}`);
    // creator = school_admin approving
    const id2 = await custodyCase(sid, IDS.userOakAdmin, OWNER);
    const p2 = await propose(id2, 1, PROP);
    const adm = await approve(id2, 2, p2.proposalId, IDS.userOakAdmin);
    note(`a: school_admin creator approve => ${adm.statusCode}/${adm.json().code}`); assert.equal(adm.json().code, 'SELF_APPROVAL_FORBIDDEN');
  });
});

describe('obs b revision', { concurrency: 1 }, () => {
  it('server revision, invalidation, superseded, tamper, cross-case/cross-school', async () => {
    const sid = await session('2026-12-11');
    const id = await custodyCase(sid, CREATOR, OWNER);
    const rej: string[] = [];
    for (const k of ['evidenceRevision','revision','proposalDigest']) {
      const r = await inj('POST', `/v1/exceptions/${id}/resolution-proposals`, PROP, { expectedVersion: 1, proposedResolution: 'retain_missing_student', [k]: k === 'revision' ? 99 : 'client' });
      rej.push(`${k}=${r.statusCode}/${r.json().code}`); assert.equal(r.statusCode, 422);
    }
    note(`b: client revision fields on proposal: ${rej.join(' ')}`);
    const p1 = await propose(id, 1);
    const a1 = await approve(id, 2, p1.proposalId, REV); assert.equal(a1.statusCode, 201);
    const a1b = await approve(id, 3, p1.proposalId, ADMIN2); assert.equal(a1b.statusCode, 201);
    const p2 = await propose(id, 4, RESOLVER, 'reconcile_duplicate_visit');
    note(`b: p1 rev=${p1.revision} ev=${p1.evidenceRevision}; p2 rev=${p2.revision} ev=${p2.evidenceRevision} supersedes=${p2.supersedesProposalId === p1.proposalId}`);
    assert.equal(p2.revision, 2);
    const rows = await db.all(`SELECT valid, invalidated_at FROM exception_secondary_approval WHERE exception_id = ?`, [id]);
    note(`b: approvals after new proposal: ${JSON.stringify(rows.map((r: any) => [Number(r.valid), !!r.invalidated_at]))}`);
    assert.ok(rows.every((r: any) => Number(r.valid) === 0));
    const st = await code(() => assertSecondaryApprovalGate(db, ctx(OWNER), id, 'reconcile_duplicate_visit'));
    const reuse = await approve(id, 5, p1.proposalId, REV);
    note(`b: gate after new proposal => ${st}; approve superseded p1 => ${reuse.statusCode}/${reuse.json().code}`);
    assert.equal(st, '409/SECONDARY_APPROVAL_STALE'); assert.equal(reuse.json().code, 'PROPOSAL_SUPERSEDED');
    const rev = await inj('GET', `/v1/exceptions/${id}/secondary-review`, IDS.userOakRcc);
    note(`b: secondary-review read by rcc => ${rev.statusCode} approvedForCurrentRevision=${rev.json().approvedForCurrentRevision} authorizesResolution=${rev.json().authorizesResolution} approvals.valid=${JSON.stringify(rev.json().approvals?.map((x: any) => x.valid))}`);
    // tamper stored proposal -> approve rejected
    await db.run(`UPDATE exception_resolution_proposal SET proposer_user_id = ? WHERE id = ?`, [OWNER, p2.proposalId]);
    const t = await approve(id, 5, p2.proposalId, REV);
    note(`b: approve after proposer_user_id tamper => ${t.statusCode}/${t.json().code}`); assert.equal(t.statusCode, 409);
    await db.run(`UPDATE exception_resolution_proposal SET proposer_user_id = ? WHERE id = ?`, [RESOLVER, p2.proposalId]);
    // cross-case proposal id
    const id2 = await custodyCase(sid, CREATOR, OWNER, 'staff_disagreement');
    const x = await approve(id2, 1, p2.proposalId, REV);
    note(`b: approve case B with case A proposalId => ${x.statusCode}/${x.json().code}`); assert.equal(x.statusCode, 404);
    // cross-school
    const xs = await inj('POST', `/v1/exceptions/${id}/resolution-proposals`, PINE_EXOP, { expectedVersion: 5, proposedResolution: 'retain_missing_student' }, IDS.schoolPine);
    const xa = await approve(id, 5, p2.proposalId, PINE_ADMIN, {}, IDS.schoolPine);
    const xr = await inj('GET', `/v1/exceptions/${id}/secondary-review`, PINE_ADMIN, undefined, IDS.schoolPine);
    note(`b: Pine actors on Oak case: propose=${xs.statusCode}/${xs.json().code} approve=${xa.statusCode}/${xa.json().code} review=${xr.statusCode}/${xr.json().code}`);
    assert.equal(xs.statusCode, 404); assert.equal(xa.statusCode, 404); assert.equal(xr.statusCode, 404);
    const vr = await approve(id, 5, p2.proposalId, REV); assert.equal(vr.statusCode, 201, vr.body);
    const vreq = await inj('POST', `/v1/exceptions/${id}/secondary-approvals`, ADMIN2, { proposalId: p2.proposalId });
    const vstale = await approve(id, 1, p2.proposalId, ADMIN2);
    note(`b: approve missing version => ${vreq.statusCode}/${vreq.json().code}; stale => ${vstale.statusCode}/${vstale.json().code}`);
  });
});

describe('obs c ordering', { concurrency: 1 }, () => {
  it('Pine: proposer only eligible, and owner/creator approval with no other eligible => 403 not 409', async () => {
    const sid = await session('2026-12-12', IDS.schoolPine, PINE_ADMIN);
    const id = await custodyCase(sid, PINE_EXOP, PINE_OWNER, 'custody_restriction', IDS.schoolPine);
    const p = await propose(id, 1, PINE_EXOP, 'retain_missing_student', IDS.schoolPine);
    await db.run(`UPDATE membership SET deactivated_at = ? WHERE user_id = ?`, [new Date().toISOString(), PINE_ADMIN]);
    try {
      const self = await approve(id, 2, p.proposalId, PINE_EXOP, {}, IDS.schoolPine);
      const owner = await approve(id, 2, p.proposalId, PINE_OWNER, {}, IDS.schoolPine);
      note(`c: Pine (eligible = proposer+owner only): proposer approve => ${self.statusCode}/${self.json().code}; owner approve => ${owner.statusCode}/${owner.json().code}`);
      assert.equal(self.json().code, 'SELF_APPROVAL_FORBIDDEN'); assert.equal(owner.json().code, 'SELF_APPROVAL_FORBIDDEN');
    } finally { await db.run(`UPDATE membership SET deactivated_at = NULL WHERE user_id = ?`, [PINE_ADMIN]); }
  });
});

describe('obs e disassociated visit', { concurrency: 1 }, () => {
  it('create/stage/exit rejected; probe re-bind via failing visit resolve', async () => {
    const sid = await session('2026-12-13');
    const ins = async (state: string, veh: boolean) => { const v = randomUUID(); await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?, ?, 1)`, [v, IDS.tenant, IDS.schoolOak, sid, veh ? IDS.vehicleOak : null, veh ? IDS.familyOak : null, state]); return v; };
    const dv = await ins('needs_resolution', true);
    const d = await inj('POST', `/v1/visits/${dv}/resolve`, IDS.userOakRcc, { expectedVersion: 1, unknown: true }); assert.equal(d.statusCode, 200, d.body);
    const ok = await ins('queued', true);
    const mixed = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [ok, dv] });
    const alone = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [dv] });
    note(`e: create batch [ok, disassociated] => ${mixed.statusCode}/${mixed.json().code}; [disassociated] => ${alone.statusCode}/${alone.json().code}; batches=${await cnt(`SELECT COUNT(*) AS c FROM batch WHERE session_id = ?`, [sid])}`);
    assert.equal(mixed.json().code, 'VISIT_DISASSOCIATED'); assert.equal(alone.json().code, 'VISIT_DISASSOCIATED');
    const bid = randomUUID();
    await db.run(`INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', 'locked', 2)`, [bid, IDS.tenant, IDS.schoolOak, sid]);
    await db.run(`INSERT INTO batch_visit (batch_id, visit_id, ordinal) VALUES (?, ?, 1)`, [bid, ok]);
    await db.run(`INSERT INTO batch_visit (batch_id, visit_id, ordinal) VALUES (?, ?, 2)`, [bid, dv]);
    const sig0 = await cnt(`SELECT COUNT(*) AS c FROM signal_command`);
    const stage = await inj('POST', `/v1/batches/${bid}/stage`, IDS.userOakRcc, { expectedVersion: 2, studentIds: [] });
    await db.run(`UPDATE batch SET state = 'staging', version = 3 WHERE id = ?`, [bid]);
    const exit = await inj('POST', `/v1/batches/${bid}/authorize-exit`, IDS.userOakRcc, { expectedVersion: 3, staffMovementConfirmation: true });
    note(`e: stage (locked, mixed batch) => ${stage.statusCode}/${stage.json().code}; authorize-exit (staging) => ${exit.statusCode}/${exit.json().code}; signal_command delta=${(await cnt(`SELECT COUNT(*) AS c FROM signal_command`)) - sig0}`);
    assert.equal(stage.json().code, 'VISIT_DISASSOCIATED'); assert.equal(exit.json().code, 'VISIT_DISASSOCIATED');
    // re-bind probe: a failing visit resolve with selectedVehicleId (wrong version)
    const vrow0 = await db.get(`SELECT state, version, vehicle_id, family_id FROM vehicle_visit WHERE id = ?`, [dv]);
    const rb = await inj('POST', `/v1/visits/${dv}/resolve`, IDS.userOakRcc, { expectedVersion: 999, selectedVehicleId: IDS.vehicleOak });
    const vrow1 = await db.get(`SELECT state, version, vehicle_id, family_id FROM vehicle_visit WHERE id = ?`, [dv]);
    note(`e: re-bind attempt (expectedVersion 999) => ${rb.statusCode}/${rb.json().code}; visit before=${JSON.stringify(vrow0)} after=${JSON.stringify(vrow1)}`);
    const after = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [dv] });
    note(`e: create batch with disassociated visit after failed re-bind => ${after.statusCode}/${after.json().code}`);
  });
});

describe('obs e rebind bypass (clean)', { concurrency: 1 }, () => {
  it('disassociated visit, not in any batch: failing resolve with selectedVehicleId then create batch', async () => {
    const sid = await session('2026-12-21');
    const dv = randomUUID();
    await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?, 'needs_resolution', 1)`, [dv, IDS.tenant, IDS.schoolOak, sid, IDS.vehicleOak, IDS.familyOak]);
    const d = await inj('POST', `/v1/visits/${dv}/resolve`, IDS.userOakRcc, { expectedVersion: 1, unknown: true }); assert.equal(d.statusCode, 200, d.body);
    const pre = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [dv] });
    const rb = await inj('POST', `/v1/visits/${dv}/resolve`, IDS.userOakRcc, { expectedVersion: 2, selectedVehicleId: IDS.vehicleOak });
    const row = await db.get(`SELECT state, version, vehicle_id, family_id FROM vehicle_visit WHERE id = ?`, [dv]);
    const disRows = await cnt(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [dv]);
    const audits = await cnt(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ? AND action LIKE 'visit%'`, [dv]);
    const post = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [dv] });
    note(`e-rebind: pre-create=${pre.statusCode}/${pre.json().code}; resolve(queued, correct version, selectedVehicleId)=${rb.statusCode}/${rb.json().code}; visit after=${JSON.stringify(row)} disassociation rows=${disRows} visit audits=${audits}; create batch after=${post.statusCode}/${post.json().code ?? post.json().batchId}`);
    if (post.statusCode === 201) {
      const bid = post.json().batchId ?? post.json().id;
      const lock = await inj('POST', `/v1/batches/${bid}/lock`, IDS.userOakRcc, { expectedVersion: 1, physicalOrderConfirmed: true });
      const stage = await inj('POST', `/v1/batches/${bid}/stage`, IDS.userOakRcc, { expectedVersion: 2, studentIds: [] });
      const b = await db.get(`SELECT state, version FROM batch WHERE id = ?`, [bid]);
      const sig0 = await cnt(`SELECT COUNT(*) AS c FROM signal_command`);
      const exit = await inj('POST', `/v1/batches/${bid}/authorize-exit`, IDS.userOakRcc, { expectedVersion: Number(b.version), staffMovementConfirmation: true });
      note(`e-rebind: lock => ${lock.statusCode}/${lock.json().code ?? lock.json().state}; stage => ${stage.statusCode}/${stage.json().code ?? stage.json().state}; authorize-exit => ${exit.statusCode}/${exit.json().code ?? exit.json().state}; signal_command delta=${(await cnt(`SELECT COUNT(*) AS c FROM signal_command`)) - sig0}`);
    }
  });
});

describe('obs f atomicity (own triggers)', { concurrency: 1 }, () => {
  async function withTrigger(kind: 'raise' | 'mutate', table: string, timing: string, when: string, mutateSql: string, fn: () => Promise<void>) {
    const name = `p2045s_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
    if (db.driver === 'sqljs') {
      const action = kind === 'raise' ? `SELECT RAISE(ABORT, 'p2045s forced');` : `${mutateSql};`;
      await db.exec(`CREATE TRIGGER ${name} ${timing} ON ${table} WHEN ${when} BEGIN ${action} END;`);
    } else {
      const action = kind === 'raise' ? `RAISE EXCEPTION 'p2045s forced';` : `${mutateSql};`;
      await db.exec(`CREATE FUNCTION ${name}_fn() RETURNS trigger AS $$ BEGIN ${action} RETURN NEW; END $$ LANGUAGE plpgsql;`);
      await db.exec(`CREATE TRIGGER ${name} ${timing} ON ${table} FOR EACH ROW WHEN (${when}) EXECUTE FUNCTION ${name}_fn();`);
    }
    try { await fn(); } finally { await db.exec(db.driver === 'sqljs' ? `DROP TRIGGER ${name};` : `DROP TRIGGER ${name} ON ${table}; DROP FUNCTION ${name}_fn();`); }
  }
  let sid = ''; let dis = ''; let caseId = '';
  const snap = async () => ({
    s: await db.get(`SELECT status, version FROM dismissal_session WHERE id = ?`, [sid]),
    reports: await db.all(`SELECT id, report_json FROM session_closure_report WHERE session_id = ? ORDER BY id`, [sid]),
    audits: await cnt(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ? AND action IN ('session_close','session_reopen')`, [sid]),
    outbox: await cnt(`SELECT COUNT(*) AS c FROM outbox_event WHERE aggregate_id = ?`, [sid]),
    dis: await db.get(`SELECT state, version FROM student_dismissal WHERE id = ?`, [dis]),
    del: await db.get(`SELECT state, version FROM delegation WHERE id = ?`, [IDS.delegationJordanActive]),
    cs: await db.get(`SELECT state FROM exception_case WHERE id = ?`, [caseId]),
  });
  const body = () => ({ reconciliationReportId: RECON, unresolvedCaseAcknowledgements: [{ caseId, reasonForRemainingOpen: 'o', nextFollowUp: 'n' }] });
  it('close: integrity failure via dismissal mutation in a trigger on closure report insert', async () => {
    sid = await session('2026-12-14');
    dis = randomUUID();
    await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, state, version) VALUES (?, ?, ?, ?, ?, 'absent', 1)`, [dis, IDS.tenant, IDS.schoolOak, sid, IDS.studentAlice]);
    caseId = await custodyCase(sid, CREATOR, OWNER, 'unknown_tag');
    const b = await snap();
    let r: any;
    await withTrigger('mutate', 'session_closure_report', 'AFTER INSERT', db.driver === 'sqljs' ? '1' : 'true', `UPDATE student_dismissal SET state = 'held' WHERE id = '${dis}'`, async () => {
      r = await inj('POST', `/v1/sessions/${sid}/close`, IDS.userOakAdmin, { expectedVersion: Number(b.s.version), ...body() });
    });
    const a = await snap();
    note(`f: close forced integrity => ${r.statusCode}/${r.json().code} "${r.json().message}"; unchanged=${JSON.stringify(a) === JSON.stringify(b)} dis=${JSON.stringify(a.dis)} session=${JSON.stringify(a.s)}`);
    assert.equal(r.statusCode, 500); assert.deepEqual(a, b);
  });
  it('close: forced failure of closure report insert', async () => {
    const b = await snap(); let r: any;
    await withTrigger('raise', 'session_closure_report', 'BEFORE INSERT', db.driver === 'sqljs' ? '1' : 'true', '', async () => {
      r = await inj('POST', `/v1/sessions/${sid}/close`, IDS.userOakAdmin, { expectedVersion: Number(b.s.version), ...body() });
    });
    const a = await snap();
    note(`f: close forced report-insert failure => ${r.statusCode}; unchanged=${JSON.stringify(a) === JSON.stringify(b)}`); assert.deepEqual(a, b);
  });
  it('close ok, then reopen: integrity failure via delegation mutation; outbox failure', async () => {
    const b0 = await snap();
    const ok = await inj('POST', `/v1/sessions/${sid}/close`, IDS.userOakAdmin, { expectedVersion: Number(b0.s.version), ...body() });
    assert.equal(ok.statusCode, 200, ok.body);
    const b = await snap(); let r: any;
    await withTrigger('mutate', 'audit_event', 'AFTER INSERT', db.driver === 'sqljs' ? `NEW.action = 'session_reopen'` : `NEW.action = 'session_reopen'`, `UPDATE delegation SET version = version + 100 WHERE id = '${IDS.delegationJordanActive}'`, async () => {
      r = await inj('POST', `/v1/sessions/${sid}/reopen`, IDS.userOakAdmin, { expectedVersion: Number(b.s.version), reason: 'probe' });
    });
    const a = await snap();
    note(`f: reopen forced integrity (delegation changed) => ${r.statusCode}/${r.json().code} "${r.json().message}"; unchanged=${JSON.stringify(a) === JSON.stringify(b)} session=${JSON.stringify(a.s)}`);
    assert.equal(r.statusCode, 500); assert.deepEqual(a, b);
    let r2: any;
    await withTrigger('raise', 'outbox_event', 'BEFORE INSERT', `NEW.event_type = 'session.reopened'`, '', async () => {
      r2 = await inj('POST', `/v1/sessions/${sid}/reopen`, IDS.userOakAdmin, { expectedVersion: Number(b.s.version), reason: 'probe' });
    });
    const a2 = await snap();
    note(`f: reopen forced outbox failure => ${r2.statusCode}; unchanged=${JSON.stringify(a2) === JSON.stringify(b)}`); assert.deepEqual(a2, b);
    const fin = await inj('POST', `/v1/sessions/${sid}/reopen`, IDS.userOakAdmin, { expectedVersion: Number(b.s.version), reason: 'probe' });
    note(`f: reopen without forcing => ${fin.statusCode} status=${fin.json().status}`); assert.equal(fin.statusCode, 200);
  });
});

describe('original items', { concurrency: 1 }, () => {
  it('1 close/reopen admin-only, cross-school 404, VERSION_REQUIRED', async () => {
    const sid = await session('2026-12-15');
    const bad: string[] = [];
    for (const [n, a] of Object.entries({ rcc: IDS.userOakRcc, teacher: IDS.userOakTeacher, verifier: IDS.userOakVerifier, guardian: IDS.userOakGuardianAvery, exop: PROP, multi: MULTI, pickup: PICKUP, cover: IDS.userOakExceptionCover })) {
      for (const op of ['close','reopen']) {
        const r = await inj('POST', `/v1/sessions/${sid}/${op}`, a, op === 'close' ? { expectedVersion: 2, reconciliationReportId: RECON, unresolvedCaseAcknowledgements: [] } : { expectedVersion: 2, reason: 'x' });
        if (r.statusCode !== 403) bad.push(`${n}/${op}=${r.statusCode}`);
      }
    }
    const pine = await session('2026-12-15', IDS.schoolPine, PINE_ADMIN);
    const x1 = await inj('POST', `/v1/sessions/${pine}/close`, IDS.userOakAdmin, { expectedVersion: 2, reconciliationReportId: RECON, unresolvedCaseAcknowledgements: [] });
    const x2 = await inj('POST', `/v1/sessions/${pine}/reopen`, IDS.userOakAdmin, { expectedVersion: 2, reason: 'x' });
    const m1 = await inj('POST', `/v1/sessions/${sid}/close`, IDS.userOakAdmin, { reconciliationReportId: RECON, unresolvedCaseAcknowledgements: [] });
    const m2 = await inj('POST', `/v1/sessions/${sid}/reopen`, IDS.userOakAdmin, { reason: 'x' });
    note(`1: non-admin non-403s=${JSON.stringify(bad)} (8 actors x2); cross-school close=${x1.statusCode}/${x1.json().code} reopen=${x2.statusCode}/${x2.json().code}; missing version close=${m1.statusCode}/${m1.json().code} reopen=${m2.statusCode}/${m2.json().code}`);
    assert.deepEqual(bad, []); assert.equal(x1.statusCode, 404); assert.equal(x2.statusCode, 404); assert.equal(m1.json().code, 'VERSION_REQUIRED');
  });
  it('2 break-glass on proposal and approval', async () => {
    const sid = await session('2026-12-16');
    const id = await custodyCase(sid, CREATOR, OWNER, 'staff_disagreement');
    const out: string[] = [];
    for (const k of ['breakGlass','break_glass','override','emergencyOverride']) {
      const r1 = await inj('POST', `/v1/exceptions/${id}/resolution-proposals`, PROP, { expectedVersion: 1, proposedResolution: 'retain_missing_student', [k]: true });
      out.push(`prop.${k}=${r1.statusCode}/${r1.json().code}`); assert.equal(r1.json().code, 'BREAK_GLASS_FORBIDDEN');
    }
    const p = await propose(id, 1);
    for (const k of ['breakGlass','break_glass','override','emergencyOverride']) {
      const r2 = await approve(id, 2, p.proposalId, REV, { [k]: true });
      out.push(`appr.${k}=${r2.statusCode}/${r2.json().code}`); assert.equal(r2.json().code, 'BREAK_GLASS_FORBIDDEN');
    }
    note(`2: ${out.join(' ')}`);
  });
  it('3 guardian-only routes refuse staff; guardian refused on new routes', async () => {
    const routes: Array<[string, string, unknown?]> = [
      ['GET', '/v1/relationships'], ['GET', '/v1/parent/today'], ['GET', '/v1/pickup-plans'],
      ['GET', `/v1/pickup-plans/${IDS.studentJordan}`], ['GET', `/v1/pickup-plans/${IDS.studentJordan}/change-requests`],
      ['POST', `/v1/pickup-plans/${IDS.studentJordan}/change-requests`, { planDate: '2026-12-17', toMethod: 'walker', reason: 'x' }],
      ['POST', '/v1/relationships/self-link', {}], ['POST', '/v1/invitations/accept', {}],
      ['GET', '/v1/delegations'], ['POST', '/v1/delegations', {}], ['GET', `/v1/delegations/${IDS.delegationJordanActive}`],
      ['POST', `/v1/delegations/${IDS.delegationJordanActive}/revoke`, { expectedVersion: 1, reason: 'x' }],
    ];
    const staff = { admin: IDS.userOakAdmin, rcc: IDS.userOakRcc, exop: PROP, multi: MULTI, pickup: PICKUP, teacher: IDS.userOakTeacher, verifier: IDS.userOakVerifier, cover: IDS.userOakExceptionCover };
    const bad: string[] = []; let n = 0;
    for (const [m, u, b] of routes) for (const [nm, a] of Object.entries(staff)) { const r = await inj(m, u, a, b); n++; if (r.statusCode !== 403) bad.push(`${nm} ${m} ${u}=${r.statusCode}`); }
    const sid = await session('2026-12-17');
    const id = await custodyCase(sid);
    const g = [
      await inj('POST', `/v1/exceptions/${id}/resolution-proposals`, IDS.userOakGuardianAvery, { expectedVersion: 1, proposedResolution: 'retain_missing_student' }),
      await inj('POST', `/v1/exceptions/${id}/secondary-approvals`, IDS.userOakGuardianAvery, { expectedVersion: 1, proposalId: randomUUID() }),
      await inj('GET', `/v1/exceptions/${id}/secondary-review`, IDS.userOakGuardianAvery),
    ].map((r) => r.statusCode);
    note(`3: ${routes.length} routes x ${Object.keys(staff).length} staff = ${n}; non-403=${JSON.stringify(bad)}; guardian on proposals/approvals/review => ${g}`);
    assert.deepEqual(bad, []); assert.deepEqual(g, [403, 403, 403]);
  });
  it('4 six types RESOLUTION_NOT_ALLOWED even with valid approval; 5 D1', async () => {
    const sid = await session('2026-12-18'); let n = 0;
    for (const t of SIX) {
      const id = await custodyCase(sid, CREATOR, OWNER, t); let v = 1;
      for (const res of SPEC) {
        if (t === 'custody_restriction' || t === 'staff_disagreement') {
          if (res !== 'correct_misread_plate') {
            const p = await propose(id, v, PROP, res); v++;
            const a = await approve(id, v, p.proposalId, REV); assert.equal(a.statusCode, 201, a.body); v++;
            assert.equal(await code(() => assertSecondaryApprovalGate(db, ctx(RESOLVER), id, res)), 'PASSED_GATE');
          }
        }
        const r = await inj('POST', `/v1/exceptions/${id}/resolve`, RESOLVER, { expectedVersion: v, resolution: res, reason: 'x' });
        const want = res === 'correct_misread_plate' ? 'EVIDENCE_REQUIRED' : 'RESOLUTION_NOT_ALLOWED';
        assert.equal(r.statusCode, 422, `${t}/${res} ${r.body}`); assert.equal(r.json().code, want, `${t}/${res}`); n++;
      }
      assert.notEqual((await db.get(`SELECT state FROM exception_case WHERE id = ?`, [id])).state, 'resolved');
    }
    note(`4: ${n} resolve attempts (B1 types with gate-passing approval) => all 422 RESOLUTION_NOT_ALLOWED (correct_misread_plate => EVIDENCE_REQUIRED); none resolved`);
    const id = await custodyCase(sid, CREATOR, OWNER, 'custody_restriction');
    const d1 = [
      await inj('POST', `/v1/exceptions/${id}/resolve`, RESOLVER, { expectedVersion: 1, resolution: 'retain_missing_student', reason: 'x', evidenceRefs: ['e1'] }),
      await inj('POST', `/v1/exceptions/${id}/resolution-proposals`, PROP, { expectedVersion: 1, proposedResolution: 'retain_missing_student', evidenceIds: ['e1'] }),
      await approve(id, 1, randomUUID(), REV, { evidenceIds: ['e1'] }),
    ].map((r) => `${r.statusCode}/${r.json().code}`);
    note(`5: D1 resolve.evidenceRefs / proposal.evidenceIds / approval.evidenceIds => ${d1.join(' ')}`);
    assert.ok(d1.every((x) => x === '422/EVIDENCE_REGISTRY_UNAVAILABLE'));
  });
  it('6 E1 custody keys; restriction preserved through propose/approve/close/reopen', async () => {
    const sid = await session('2026-12-19');
    const out: string[] = [];
    for (const k of ['restrictionDetail','custodyNarrative','custodyText','narrative','restriction_detail']) {
      const r = await inj('POST', '/v1/exceptions', PROP, { sessionId: sid, type: 'custody_restriction', severity: 'high', reason: 'p', [k]: 's' }); out.push(`create.${k}=${r.json().code}`);
      const r2 = await inj('POST', `/v1/exceptions/${randomUUID()}/resolution-proposals`, PROP, { expectedVersion: 1, proposedResolution: 'retain_missing_student', [k]: 's' }); out.push(`prop.${k}=${r2.json().code}`);
      const r3 = await inj('POST', `/v1/exceptions/${randomUUID()}/secondary-approvals`, REV, { expectedVersion: 1, proposalId: randomUUID(), [k]: 's' }); out.push(`appr.${k}=${r3.json().code}`);
    }
    note(`6: ${out.join(' ')}`);
    const id = await custodyCase(sid);
    await db.run(`UPDATE exception_case SET restriction_detail = 'RESTRICT-SENTINEL' WHERE id = ?`, [id]);
    const p = await propose(id, 1); await approve(id, 2, p.proposalId, REV);
    const cl = await inj('POST', `/v1/sessions/${sid}/close`, IDS.userOakAdmin, { expectedVersion: 2, reconciliationReportId: RECON, unresolvedCaseAcknowledgements: [{ caseId: id, reasonForRemainingOpen: 'free text custody story', nextFollowUp: 'n' }] });
    const ro = await inj('POST', `/v1/sessions/${sid}/reopen`, IDS.userOakAdmin, { expectedVersion: 3, reason: 'p' });
    const row = await db.get(`SELECT restriction_detail FROM exception_case WHERE id = ?`, [id]);
    const cols = DRIVER === 'sqljs' ? (await db.all(`PRAGMA table_info(exception_resolution_proposal)`)).map((c: any) => c.name) : (await db.all(`SELECT column_name AS name FROM information_schema.columns WHERE table_name = 'exception_resolution_proposal'`)).map((c: any) => c.name);
    note(`6: close=${cl.statusCode} reopen=${ro.statusCode}; restriction_detail=${row.restriction_detail}; proposal cols=${cols.join(',')}; obs d free-text reasonForRemainingOpen accepted=${cl.statusCode === 200}`);
    assert.equal(row.restriction_detail, 'RESTRICT-SENTINEL');
  });
  it('7 disassociation side effects', async () => {
    const sid = await session('2026-12-20');
    const visitId = randomUUID();
    await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?, 'needs_resolution', 1)`, [visitId, IDS.tenant, IDS.schoolOak, sid, IDS.vehicleOak, IDS.familyOak]);
    const disId = randomUUID();
    await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, state, version) VALUES (?, ?, ?, ?, ?, 'expected', 1)`, [disId, IDS.tenant, IDS.schoolOak, sid, IDS.studentAlice]);
    const ec = await inj('POST', '/v1/exceptions', IDS.userOakRcc, { sessionId: sid, type: 'mismatched_tag_plate', severity: 'high', reason: 'p', visitId, dismissalId: disId, studentId: IDS.studentAlice });
    const cid = ec.json().exceptionId;
    const snap = async () => JSON.stringify({ d: await db.get(`SELECT state, version, release_commit_id FROM student_dismissal WHERE id = ?`, [disId]), rr: await cnt(`SELECT COUNT(*) AS c FROM release_reservation`), sc: await cnt(`SELECT COUNT(*) AS c FROM signal_command`), c: await db.get(`SELECT state, version, resolution FROM exception_case WHERE id = ?`, [cid]), ob: await cnt(`SELECT COUNT(*) AS c FROM outbox_event WHERE aggregate_id = ? AND event_type = 'exception.resolved'`, [cid]) });
    const b = await snap();
    const v = await inj('POST', `/v1/visits/${visitId}/resolve`, IDS.userOakRcc, { expectedVersion: 1, unknown: true });
    const a = await snap();
    note(`7: disassociate ${v.statusCode}; case/dismissal/release/signal/outbox unchanged=${a === b} ${a}`); assert.equal(a, b);
  });
  it('8 roles; 9 cancel', async () => {
    const me = await inj('GET', '/v1/me', IDS.userOakRcc);
    const cover = await inj('GET', '/v1/me', IDS.userOakExceptionCover);
    const rows = await db.all(`SELECT school_id, roles_json FROM membership WHERE user_id = ?`, [IDS.userOakRcc]);
    const self = await inj('POST', '/v1/memberships', IDS.userOakRcc, { userId: IDS.userOakRcc, schoolId: IDS.schoolOak, roles: ['rcc_operator','pickup_staff','exception_operator'], expectedVersion: 1, reason: 'x' });
    note(`8: rcc roles=${JSON.stringify(me.json().memberships.map((x: any) => x.roles))} rows=${rows.length}; cover roles=${JSON.stringify(cover.json().memberships.map((x: any) => x.roles))} version=${cover.json().memberships[0].version}; rcc self-grant=${self.statusCode}/${self.json().code}`);
    assert.deepEqual(me.json().memberships[0].roles, ['rcc_operator','pickup_staff']); assert.deepEqual(cover.json().memberships[0].roles, ['pickup_staff']); assert.equal(self.statusCode, 403);
    const out: string[] = [];
    for (const [n, a] of Object.entries({ rcc: IDS.userOakRcc, teacher: IDS.userOakTeacher, verifier: IDS.userOakVerifier, cover: IDS.userOakExceptionCover, exop: PROP })) {
      const r = await inj('POST', `/v1/pickup-plan-change-requests/${randomUUID()}/cancel`, a, { expectedVersion: 1, reason: 'x' }); out.push(`${n}=${r.statusCode}`); assert.equal(r.statusCode, 403);
    }
    note(`9: cancel by non-guardian/non-admin: ${out.join(' ')}`);
  });
});

describe('migration 0014 twice', () => {
  it('re-apply 0014 twice; counts unchanged', async () => {
    const sql = fs.readFileSync('/workspace/rideguard-wt-security-p2057s/database/migrations/0014_p2_042d_b1_resolution_proposal.sql', 'utf8');
    if (DRIVER !== 'pglite') { note('mig: sqljs uses schema.sqlite.sql (no migration runner); skipped'); return; }
    const before = [await cnt(`SELECT COUNT(*) AS c FROM exception_resolution_proposal`), await cnt(`SELECT COUNT(*) AS c FROM exception_secondary_approval`), await cnt(`SELECT COUNT(*) AS c FROM exception_case`)];
    await db.exec(sql); await db.exec(sql);
    const after = [await cnt(`SELECT COUNT(*) AS c FROM exception_resolution_proposal`), await cnt(`SELECT COUNT(*) AS c FROM exception_secondary_approval`), await cnt(`SELECT COUNT(*) AS c FROM exception_case`)];
    note(`mig: 0014 applied 2 more times on populated PGlite; counts before=${before} after=${after}`); assert.deepEqual(after, before);
  });
});

// ======================= P2-042f additions =======================
const VEH_SNAP = async (v: string) => {
  const r = await db.get(`SELECT state, version, vehicle_id, family_id FROM vehicle_visit WHERE id = ?`, [v]);
  return { state: String(r.state), version: Number(r.version), vehicle: r.vehicle_id ?? null, family: r.family_id ?? null };
};
const fullSnap = async (v: string) => JSON.stringify({
  v: await VEH_SNAP(v),
  audits: await cnt(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ?`, [v]),
  dis: await cnt(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [v]),
  idem: await cnt(`SELECT COUNT(*) AS c FROM idempotency_record`),
  outbox: await cnt(`SELECT COUNT(*) AS c FROM outbox_event`),
  sig: await cnt(`SELECT COUNT(*) AS c FROM signal_command`),
  batches: await cnt(`SELECT COUNT(*) AS c FROM batch`),
  bv: await cnt(`SELECT COUNT(*) AS c FROM batch_visit WHERE visit_id = ?`, [v]),
});
async function insVisit(sid: string, state: string, veh: boolean) {
  const v = randomUUID();
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?, ?, 1)`, [v, IDS.tenant, IDS.schoolOak, sid, veh ? IDS.vehicleOak : null, veh ? IDS.familyOak : null, state]);
  return v;
}
async function trig(kind: 'raise' | 'mutate', table: string, timing: string, when: string, mutateSql: string, fn: () => Promise<void>) {
  const name = `p2042f_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
  if (db.driver === 'sqljs') {
    const action = kind === 'raise' ? `SELECT RAISE(ABORT, 'p2042f forced');` : `${mutateSql};`;
    await db.exec(`CREATE TRIGGER ${name} ${timing} ON ${table} WHEN ${when} BEGIN ${action} END;`);
  } else {
    const action = kind === 'raise' ? `RAISE EXCEPTION 'p2042f forced';` : `${mutateSql};`;
    await db.exec(`CREATE FUNCTION ${name}_fn() RETURNS trigger AS $$ BEGIN ${action} RETURN NEW; END $$ LANGUAGE plpgsql;`);
    await db.exec(`CREATE TRIGGER ${name} ${timing} ON ${table} FOR EACH ROW WHEN (${when}) EXECUTE FUNCTION ${name}_fn();`);
  }
  try { await fn(); } finally { await db.exec(db.driver === 'sqljs' ? `DROP TRIGGER ${name};` : `DROP TRIGGER ${name} ON ${table}; DROP FUNCTION ${name}_fn();`); }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function deferred() { let res!: () => void; const p = new Promise<void>((r) => { res = r; }); return { p, res }; }

describe('P2-042f item1: obs e rejected-resolve paths change nothing; batch path blocked', { concurrency: 1 }, () => {
  it('every rejection path on a disassociated visit; then create/lock/stage/exit', async () => {
    const sid = await session('2027-01-05');
    const dv = await insVisit(sid, 'needs_resolution', true);
    const d = await inj('POST', `/v1/visits/${dv}/resolve`, IDS.userOakRcc, { expectedVersion: 1, unknown: true }); assert.equal(d.statusCode, 200, d.body);
    const s0 = await fullSnap(dv);
    note(`e1: disassociated visit baseline ${s0}`);
    const attempts: [string, string, Record<string, unknown>, string?][] = [
      ['VERSION_CONFLICT (999)+vehicle', IDS.userOakRcc, { expectedVersion: 999, selectedVehicleId: IDS.vehicleOak }],
      ['INVALID_TRANSITION (correct v2)+vehicle', IDS.userOakRcc, { expectedVersion: 2, selectedVehicleId: IDS.vehicleOak }],
      ['INVALID_TRANSITION unknown+vehicle', IDS.userOakRcc, { expectedVersion: 2, unknown: true, selectedVehicleId: IDS.vehicleOak }],
      ['INVALID_TRANSITION unknown only', IDS.userOakRcc, { expectedVersion: 2, unknown: true }],
      ['CROSS_SCHOOL vehicle (Pine)', IDS.userOakRcc, { expectedVersion: 2, selectedVehicleId: IDS.vehiclePine }],
      ['nonexistent vehicle', IDS.userOakRcc, { expectedVersion: 2, selectedVehicleId: randomUUID() }],
      ['missing expectedVersion', IDS.userOakRcc, { selectedVehicleId: IDS.vehicleOak }],
      ['teacher role', IDS.userOakTeacher, { expectedVersion: 2, selectedVehicleId: IDS.vehicleOak }],
      ['guardian role', IDS.userOakGuardianAvery, { expectedVersion: 2, selectedVehicleId: IDS.vehicleOak }],
      ['Pine RCC (other school)', IDS.userPineRcc, { expectedVersion: 2, selectedVehicleId: IDS.vehicleOak }, IDS.schoolPine],
    ];
    const out: string[] = [];
    for (const [n, a, b, sch] of attempts) {
      const r = await inj('POST', `/v1/visits/${dv}/resolve`, a, b, sch ?? IDS.schoolOak);
      const s = await fullSnap(dv);
      out.push(`${n}=${r.statusCode}/${r.json().code} unchanged=${s === s0}`);
      assert.notEqual(r.statusCode, 200, n); assert.equal(s, s0, n);
    }
    note(`e1: rejected resolves: ${out.join(' | ')}`);
    const ok = await insVisit(sid, 'queued', true);
    const alone = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [dv] });
    const mixed1 = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [ok, dv] });
    const mixed2 = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [dv, ok] });
    const okRow = await VEH_SNAP(ok);
    note(`e1: create alone=${alone.statusCode}/${alone.json().code} mixed[ok,dv]=${mixed1.statusCode}/${mixed1.json().code} mixed[dv,ok]=${mixed2.statusCode}/${mixed2.json().code}; ok visit after=${JSON.stringify(okRow)} (rolled back, still queued); dv snap unchanged=${(await fullSnap(dv)) === s0}`);
    for (const r of [alone, mixed1, mixed2]) assert.equal(r.json().code, 'VISIT_DISASSOCIATED');
    assert.equal(okRow.state, 'queued'); assert.equal(await cnt(`SELECT COUNT(*) AS c FROM batch_visit WHERE visit_id = ?`, [ok]), 0);
    // Record-keyed: re-populate vehicle/family by SQL (simulates any re-link) -> still blocked
    await db.run(`UPDATE vehicle_visit SET vehicle_id = ?, family_id = ? WHERE id = ?`, [IDS.vehicleOak, IDS.familyOak, dv]);
    const relinked = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [dv] });
    note(`e1: after SQL re-link of vehicle/family: create => ${relinked.statusCode}/${relinked.json().code} (block keyed on record)`);
    assert.equal(relinked.json().code, 'VISIT_DISASSOCIATED');
    // Pre-built batches holding dv (SQL): forming->lock, locked->stage, staging->authorize-exit
    const mk = async (state: string, version: number) => { const b = randomUUID(); await db.run(`INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?)`, [b, IDS.tenant, IDS.schoolOak, sid, state, version]); return b; };
    const sig0 = await cnt(`SELECT COUNT(*) AS c FROM signal_command`);
    const bF = await mk('forming', 1); await db.run(`INSERT INTO batch_visit (batch_id, visit_id, ordinal) VALUES (?, ?, 1)`, [bF, dv]);
    const lock = await inj('POST', `/v1/batches/${bF}/lock`, IDS.userOakRcc, { expectedVersion: 1, physicalOrderConfirmed: true });
    const st = await db.get(`SELECT state, version FROM batch WHERE id = ?`, [bF]);
    const stage = await inj('POST', `/v1/batches/${bF}/stage`, IDS.userOakRcc, { expectedVersion: Number(st.version), studentIds: [] });
    await db.run(`UPDATE batch SET state = 'staging', version = 9 WHERE id = ?`, [bF]);
    const exit = await inj('POST', `/v1/batches/${bF}/authorize-exit`, IDS.userOakRcc, { expectedVersion: 9, staffMovementConfirmation: true });
    const sig1 = await cnt(`SELECT COUNT(*) AS c FROM signal_command`);
    note(`e1: SQL-built batch with dv: lock(forming)=${lock.statusCode}/${lock.json().code ?? lock.json().state} [no lock check, known residual]; stage=${stage.statusCode}/${stage.json().code}; authorize-exit=${exit.statusCode}/${exit.json().code}; signal_command delta=${sig1 - sig0}`);
    assert.equal(stage.json().code, 'VISIT_DISASSOCIATED'); assert.equal(exit.json().code, 'VISIT_DISASSOCIATED'); assert.equal(sig1 - sig0, 0);
    await db.run(`DELETE FROM batch_visit WHERE batch_id = ?`, [bF]);
    // Legit empty-vehicle queued visit without a record: batchable
    const empty = await insVisit(sid, 'queued', false);
    const eb = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [empty] });
    note(`e1: queued visit with empty vehicle/family and no disassociation record => create ${eb.statusCode} (not misclassified)`);
    assert.equal(eb.statusCode, 201, eb.body);
  });
  it('the exact P2-045s clean bypass sequence', async () => {
    const sid = await session('2027-01-06');
    const dv = await insVisit(sid, 'needs_resolution', true);
    assert.equal((await inj('POST', `/v1/visits/${dv}/resolve`, IDS.userOakRcc, { expectedVersion: 1, unknown: true })).statusCode, 200);
    const sig0 = await cnt(`SELECT COUNT(*) AS c FROM signal_command`);
    const rb = await inj('POST', `/v1/visits/${dv}/resolve`, IDS.userOakRcc, { expectedVersion: 2, selectedVehicleId: IDS.vehicleOak });
    const row = await VEH_SNAP(dv);
    const post = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [dv] });
    note(`e-rebind: resolve=${rb.statusCode}/${rb.json().code}; visit after=${JSON.stringify(row)}; create batch=${post.statusCode}/${post.json().code}; signal delta=${(await cnt(`SELECT COUNT(*) AS c FROM signal_command`)) - sig0}`);
    assert.equal(rb.json().code, 'INVALID_TRANSITION'); assert.equal(row.vehicle, null); assert.equal(row.family, null); assert.equal(row.version, 2);
    assert.equal(post.json().code, 'VISIT_DISASSOCIATED');
  });
  it('forced failure after the version write rolls back re-link and disassociation (triggers)', async () => {
    const sid = await session('2027-01-07');
    // (a) select-vehicle resolve on needs_resolution with no vehicle; force post-update version mismatch
    const v1 = await insVisit(sid, 'needs_resolution', false);
    const b1 = await fullSnap(v1); let r1: any;
    await trig('mutate', 'vehicle_visit', 'AFTER UPDATE', db.driver === 'sqljs' ? `NEW.id = '${v1}' AND NEW.version = 2 AND OLD.version = 1` : `NEW.id = '${v1}' AND NEW.version = 2 AND OLD.version = 1`,
      `UPDATE vehicle_visit SET version = 77 WHERE id = '${v1}'`, async () => {
        r1 = await inj('POST', `/v1/visits/${v1}/resolve`, IDS.userOakRcc, { expectedVersion: 1, selectedVehicleId: IDS.vehicleOak });
      });
    const a1 = await fullSnap(v1);
    note(`e1f: forced concurrent-version mismatch on select-vehicle resolve => ${r1.statusCode}/${r1.json().code}; unchanged=${a1 === b1} ${a1}`);
    assert.equal(a1, b1);
    // (b) unknown:true disassociation; force failure on the audit insert
    const v2 = await insVisit(sid, 'needs_resolution', true);
    const b2 = await fullSnap(v2); let r2: any;
    await trig('raise', 'audit_event', 'BEFORE INSERT', `NEW.action = 'visit_disassociate_observation'`, '', async () => {
      r2 = await inj('POST', `/v1/visits/${v2}/resolve`, IDS.userOakRcc, { expectedVersion: 1, unknown: true });
    });
    const a2 = await fullSnap(v2);
    note(`e1f: forced audit failure on disassociation => ${r2.statusCode}/${r2.json().code}; unchanged=${a2 === b2}`);
    assert.equal(a2, b2);
    // and the visit is still resolvable normally afterwards (no stuck lock)
    const r3 = await inj('POST', `/v1/visits/${v2}/resolve`, IDS.userOakRcc, { expectedVersion: 1, unknown: true });
    note(`e1f: subsequent normal disassociation => ${r3.statusCode}; dis rows=${await cnt(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [v2])}`);
    assert.equal(r3.statusCode, 200);
  });
  it('concurrent rejected resolves + batch creates (interleaved) never batch a disassociated visit', async () => {
    const sid = await session('2027-01-08');
    const dv = await insVisit(sid, 'needs_resolution', true);
    assert.equal((await inj('POST', `/v1/visits/${dv}/resolve`, IDS.userOakRcc, { expectedVersion: 1, unknown: true })).statusCode, 200);
    const reqs: Promise<any>[] = [];
    for (let i = 0; i < 15; i++) {
      reqs.push(inj('POST', `/v1/visits/${dv}/resolve`, IDS.userOakRcc, { expectedVersion: i % 2 ? 2 : 999, selectedVehicleId: IDS.vehicleOak }));
      reqs.push(inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [dv] }));
    }
    const res = await Promise.all(reqs);
    const codes = [...new Set(res.map((r) => `${r.statusCode}/${r.json().code}`))];
    note(`e1c: 30 interleaved requests => ${codes.join(',')}; batch_visit rows for dv=${await cnt(`SELECT COUNT(*) AS c FROM batch_visit WHERE visit_id = ?`, [dv])}; visit=${JSON.stringify(await VEH_SNAP(dv))}`);
    assert.ok(res.every((r) => r.statusCode === 409));
  });
});

describe('P2-042f item2: related observations', { concurrency: 1 }, () => {
  it('(iii) visit already in a batch -> 409 VISIT_ALREADY_BATCHED; duplicate ids; rollback', async () => {
    const sid = await session('2027-01-09');
    const q1 = await insVisit(sid, 'queued', true); const q2 = await insVisit(sid, 'queued', true);
    const a = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [q1] }); assert.equal(a.statusCode, 201, a.body);
    const nb0 = await cnt(`SELECT COUNT(*) AS c FROM batch WHERE session_id = ?`, [sid]);
    const b = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [q1] });
    const c = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [q2, q1] });
    const dup = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [q2, q2] });
    const nb1 = await cnt(`SELECT COUNT(*) AS c FROM batch WHERE session_id = ?`, [sid]);
    const q2row = await VEH_SNAP(q2);
    note(`iii: second batch [q1]=${b.statusCode}/${b.json().code}; [q2,q1]=${c.statusCode}/${c.json().code}; [q2,q2]=${dup.statusCode}/${dup.json().code}; batches ${nb0}->${nb1}; q2=${JSON.stringify(q2row)} bv(q2)=${await cnt(`SELECT COUNT(*) AS c FROM batch_visit WHERE visit_id = ?`, [q2])}`);
    for (const r of [b, c, dup]) assert.equal(r.json().code, 'VISIT_ALREADY_BATCHED');
    assert.equal(nb1, nb0); assert.equal(q2row.state, 'queued');
    const ok = await inj('POST', '/v1/batches', IDS.userOakRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [q2] });
    note(`iii: q2 alone afterwards => ${ok.statusCode}`); assert.equal(ok.statusCode, 201);
  });
  it('(ii) B1 gate read and resolve write in one tx; concurrent invalidation serialized after commit', async () => {
    const sid = await session('2027-01-10');
    const visitId = await insVisit(sid, 'needs_resolution', true);
    const caseId = await custodyCase(sid, CREATOR, OWNER, 'custody_restriction');
    const p = await propose(caseId, 1, PROP, 'disassociate_false_observation');
    const ap = await approve(caseId, 2, p.proposalId, REV); assert.equal(ap.statusCode, 201, ap.body);
    await db.run(`UPDATE exception_case SET exception_type = 'mismatched_tag_plate', visit_id = ?, secondary_reviewer_required = 1 WHERE id = ?`, [visitId, caseId]);
    const order: string[] = []; const gate = deferred();
    const origGet = db.get.bind(db); const origAll = db.all.bind(db); let fired = false;
    const hook = (orig: any) => async (sql: string, params?: unknown[]) => {
      if (!fired && /exception_secondary_approval/.test(sql) && order.includes('resolve-sent')) { fired = true; order.push('gate-read'); note(`ii-debug: gate-read inTx=${(db as any).scope?.inTx?.()} sql=${sql.replace(/\s+/g,' ').slice(0,120)}`); gate.res(); await sleep(40); }
      return orig(sql, params);
    };
    db.get = hook(origGet); db.all = hook(origAll);
    const outside = (async () => { await Promise.race([gate.p, sleep(3000)]); await db.run(`UPDATE exception_secondary_approval SET valid = 0, invalidated_at = ? WHERE exception_id = ?`, [new Date().toISOString(), caseId]); order.push('outside-invalidate-done'); })();
    let r: any;
    try {
      order.push('resolve-sent');
      r = await inj('POST', `/v1/exceptions/${caseId}/resolve`, RESOLVER, { expectedVersion: 3, resolution: 'disassociate_false_observation', reason: 'p' });
      order.push('resolve-returned');
    } finally { db.get = origGet; db.all = origAll; }
    await outside;
    note(`ii: gated resolve => ${r.statusCode}/${r.json().code}; order=${order.join(' > ')}; case=${JSON.stringify(await db.get(`SELECT state, version FROM exception_case WHERE id = ?`, [caseId]))}`);
    assert.equal(r.statusCode, 200, r.body);
    assert.ok(order.findIndex((x) => x.startsWith('outside')) > order.findIndex((x) => x.startsWith('gate-read')));
    // stale approval inside the gate: invalidate first, then resolve
    const v2 = await insVisit(sid, 'needs_resolution', true);
    const c2 = await custodyCase(sid, CREATOR, OWNER, 'custody_restriction');
    const p2 = await propose(c2, 1, PROP, 'disassociate_false_observation'); assert.equal((await approve(c2, 2, p2.proposalId, REV)).statusCode, 201);
    await db.run(`UPDATE exception_case SET exception_type = 'mismatched_tag_plate', visit_id = ?, secondary_reviewer_required = 1 WHERE id = ?`, [v2, c2]);
    const self = await inj('POST', `/v1/exceptions/${c2}/resolve`, REV, { expectedVersion: 3, resolution: 'disassociate_false_observation', reason: 'p' });
    await db.run(`UPDATE exception_secondary_approval SET valid = 0 WHERE exception_id = ?`, [c2]);
    const stale = await inj('POST', `/v1/exceptions/${c2}/resolve`, RESOLVER, { expectedVersion: 3, resolution: 'disassociate_false_observation', reason: 'p' });
    note(`ii: approver-as-resolver => ${self.statusCode}/${self.json().code}; after invalidation => ${stale.statusCode}/${stale.json().code}; visit v2=${JSON.stringify(await VEH_SNAP(v2))} dis=${await cnt(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [v2])}`);
    assert.equal(self.statusCode, 403); assert.equal(stale.statusCode, 409);
  });
  it('(iv) case-owner assignment: any route/rule?', async () => {
    const routes = (app.printRoutes({ commonPrefix: false }) as string);
    const ownerRoutes = routes.split('\n').filter((l: string) => /owner/i.test(l));
    note(`iv: routes mentioning owner: ${JSON.stringify(ownerRoutes)}`);
  });
});

describe('P2-042f item3: txScope concurrency at the DbClient layer', { concurrency: 1 }, () => {
  it('outside read waits; outside write/tx not rolled back with a failing open tx; nested joins', async () => {
    await db.exec(`CREATE TABLE IF NOT EXISTS p2042f_probe (id TEXT PRIMARY KEY, tag TEXT)`);
    const inTx = deferred(); const release = deferred();
    let readDoneWhileOpen = false; let readResult = -1;
    const A = db.transaction(async () => {
      await db.run(`INSERT INTO p2042f_probe (id, tag) VALUES (?, 'A')`, [randomUUID()]);
      await db.transaction(async () => { await db.run(`INSERT INTO p2042f_probe (id, tag) VALUES (?, 'A-nested')`, [randomUUID()]); });
      inTx.res(); await release.p; throw new Error('forced A rollback');
    }).catch((e: Error) => e.message);
    await inTx.p;
    const R1 = db.get(`SELECT COUNT(*) AS c FROM p2042f_probe WHERE tag LIKE 'A%'`).then((r: any) => { readResult = Number(r.c); });
    const W = db.run(`INSERT INTO p2042f_probe (id, tag) VALUES (?, 'W')`, [randomUUID()]);
    const B = db.transaction(async () => { await db.run(`INSERT INTO p2042f_probe (id, tag) VALUES (?, 'B')`, [randomUUID()]); });
    await sleep(60);
    readDoneWhileOpen = readResult !== -1;
    release.res();
    const aMsg = await A; await R1; await W; await B;
    const rows = await db.all(`SELECT tag, COUNT(*) AS c FROM p2042f_probe GROUP BY tag ORDER BY tag`);
    note(`tx: A=${aMsg}; outside read completed while A open=${readDoneWhileOpen}; outside read saw A rows=${readResult}; final rows=${JSON.stringify(rows.map((r: any) => [r.tag, Number(r.c)]))}`);
    assert.equal(readResult, 0); assert.deepEqual(rows.map((r: any) => r.tag).sort(), ['B', 'W']);
  });
  it('API request concurrent with an open, then failing, transaction', async () => {
    const sid = await session('2027-01-11');
    const v = await insVisit(sid, 'needs_resolution', true);
    const inTx = deferred(); const release = deferred();
    const A = db.transaction(async () => { await db.run(`INSERT INTO p2042f_probe (id, tag) VALUES (?, 'A2')`, [randomUUID()]); inTx.res(); await release.p; throw new Error('forced'); }).catch(() => 'rolled');
    await inTx.p;
    let done = false;
    const api = inj('POST', `/v1/visits/${v}/resolve`, IDS.userOakRcc, { expectedVersion: 1, unknown: true }).then((r: any) => { done = true; return r; });
    await sleep(60); const doneWhileOpen = done;
    release.res(); await A; const r = await api;
    note(`tx-api: API resolve while foreign tx open completed early=${doneWhileOpen}; result=${r.statusCode}; visit=${JSON.stringify(await VEH_SNAP(v))}; dis=${await cnt(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [v])}; A2 rows=${await cnt(`SELECT COUNT(*) AS c FROM p2042f_probe WHERE tag = 'A2'`)}`);
    assert.equal(r.statusCode, 200); assert.equal(doneWhileOpen, false);
  });
  it('LATENT: detached async work spawned inside a committed tx inherits the ALS frame', async () => {
    const inB = deferred(); const releaseB = deferred();
    await db.transaction(async () => {
      await db.run(`INSERT INTO p2042f_probe (id, tag) VALUES (?, 'T1')`, [randomUUID()]);
      setTimeout(() => { void db.run(`INSERT INTO p2042f_probe (id, tag) VALUES (?, 'DETACHED')`, [randomUUID()]).catch((e: Error) => note(`detached err ${e.message}`)); }, 30);
    });
    const B = (async () => { await sleep(5); return db.transaction(async () => { await db.run(`INSERT INTO p2042f_probe (id, tag) VALUES (?, 'T2')`, [randomUUID()]); inB.res(); await releaseB.p; throw new Error('B fails'); }).catch(() => 'B rolled'); })();
    await inB.p; await sleep(80); releaseB.res(); await B; await sleep(20);
    const det = await cnt(`SELECT COUNT(*) AS c FROM p2042f_probe WHERE tag = 'DETACHED'`);
    note(`tx-latent: detached write (scheduled inside T1, fired while T2 open, T2 then rolled back) persisted=${det === 1} (0 => it ran without the lock inside T2 and was rolled back with it)`);
  });
});

describe('P2-042f item2(i): handoff + Enhanced reserve/commit with a disassociated visit (report only)', { concurrency: 1 }, () => {
  it('handoff (authorize_release) on dismissal pointing at disassociated visit', async () => {
    const sid = await session('2027-01-12');
    const dv = await insVisit(sid, 'needs_resolution', true);
    assert.equal((await inj('POST', `/v1/visits/${dv}/resolve`, IDS.userOakRcc, { expectedVersion: 1, unknown: true })).statusCode, 200);
    const out: string[] = [];
    for (const st of ['ready_for_pickup', 'expected']) {
      const dis = randomUUID();
      await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`, [dis, IDS.tenant, IDS.schoolOak, sid, IDS.studentAlice, null, st]).catch(async () => {
        await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sid, IDS.studentAlice]);
        await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`, [dis, IDS.tenant, IDS.schoolOak, sid, IDS.studentAlice, null, st]);
      });
      const r = await inj('POST', `/v1/dismissals/${dis}/handoff`, IDS.userOakRcc, { expectedVersion: 1, visitId: dv });
      const row = await db.get(`SELECT state, visit_id, release_commit_id FROM student_dismissal WHERE id = ?`, [dis]);
      out.push(`${st}=>${r.statusCode}/${r.json().code ?? r.json().state} row=${JSON.stringify({ s: row.state, linked: row.visit_id === dv, commit: !!row.release_commit_id })}`);
      await db.run(`DELETE FROM student_dismissal WHERE id = ?`, [dis]);
    }
    note(`i: handoff with disassociated visit: ${out.join(' | ')}`);
  });
  it('Enhanced reserve-release + commit-consumption with disassociated visitId', async () => {
    const dv = randomUUID();
    await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?, 'needs_resolution', 1)`, [dv, IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced, IDS.vehicleOak, IDS.familyOak]);
    const d = await inj('POST', `/v1/visits/${dv}/resolve`, IDS.userOakRcc, { expectedVersion: 1, unknown: true });
    const res = await inj('POST', `/v1/delegations/${IDS.delegationJordanActive}/reserve-release`, IDS.userOakRcc, { studentId: IDS.studentJordan, sessionId: IDS.sessionOakEnhanced, visitId: dv, authorizationRevision: 1, edgeEpoch: 1 });
    let com: any = null;
    if (res.statusCode === 200) com = await inj('POST', `/v1/delegations/${IDS.delegationJordanActive}/commit-consumption`, IDS.userOakRcc, { reservationId: res.json().reservationId });
    note(`i: Enhanced disassociate=${d.statusCode}/${d.json().code ?? 'ok'}; reserve(visitId=disassociated)=${res.statusCode}/${res.json().code ?? 'reserved'}; commit=${com ? `${com.statusCode}/${com.json().code ?? com.json().delegationState}` : 'n/a'}`);
  });
});

describe('P2-042g: auth reads through sql-prep (both drivers)', { concurrency: 1 }, () => {
  it('/v1/me, requireRole, cross-school 404, staff-role reads, delegation reads', async () => {
    const me: string[] = [];
    for (const [n, a, s] of [['rcc', IDS.userOakRcc, IDS.schoolOak], ['admin', IDS.userOakAdmin, IDS.schoolOak], ['teacher', IDS.userOakTeacher, IDS.schoolOak], ['cover', IDS.userOakExceptionCover, IDS.schoolOak], ['avery', IDS.userOakGuardianAvery, IDS.schoolOak], ['pineRcc', IDS.userPineRcc, IDS.schoolPine], ['pineRccAtOak', IDS.userPineRcc, IDS.schoolOak], ['nobody', randomUUID(), IDS.schoolOak]] as const) {
      const r = await inj('GET', '/v1/me', a, undefined, s);
      me.push(`${n}=${r.statusCode}:${r.statusCode === 200 ? JSON.stringify(r.json().memberships?.map((m: any) => [m.schoolId?.slice(-2), m.roles])) : r.json().code}`);
    }
    note(`g-auth /v1/me: ${me.join(' ')}`);
    const sid = await session('2027-01-20');
    const v = await insVisit(sid, 'queued', true);
    const rr = [
      ['teacher create batch', await inj('POST', '/v1/batches', IDS.userOakTeacher, { sessionId: sid, laneId: 'lane-1', visitIds: [v] })],
      ['guardian create batch', await inj('POST', '/v1/batches', IDS.userOakGuardianAvery, { sessionId: sid, laneId: 'lane-1', visitIds: [v] })],
      ['cover(pickup_staff) create batch', await inj('POST', '/v1/batches', IDS.userOakExceptionCover, { sessionId: sid, laneId: 'lane-1', visitIds: [v] })],
      ['rcc close session', await inj('POST', `/v1/sessions/${sid}/close`, IDS.userOakRcc, { expectedVersion: 2, reconciliationReportId: RECON, unresolvedCaseAcknowledgements: [] })],
      ['pineRcc get Oak session', await inj('GET', `/v1/sessions/${sid}`, IDS.userPineRcc, undefined, IDS.schoolPine)],
      ['pineRcc resolve Oak visit', await inj('POST', `/v1/visits/${v}/resolve`, IDS.userPineRcc, { expectedVersion: 1 }, IDS.schoolPine)],
      ['pineRcc create batch w/ Oak visit', await inj('POST', '/v1/batches', IDS.userPineRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [v] }, IDS.schoolPine)],
      ['pineRcc as Oak (header spoof)', await inj('POST', '/v1/batches', IDS.userPineRcc, { sessionId: sid, laneId: 'lane-1', visitIds: [v] }, IDS.schoolOak)],
    ].map(([n, r]: any) => `${n}=${r.statusCode}/${r.json().code ?? 'ok'}`);
    note(`g-auth gates: ${rr.join(' | ')}`);
    // staff-role reads rewritten by P2-042g (dismissal hold responsibleStaffId + session close staff check)
    const DEACT = '33333333-3333-4333-8333-33333333dcff';
    if (!(await db.get(`SELECT id FROM app_user WHERE id = ?`, [DEACT]))) { await user(DEACT, ['pickup_staff']); await db.run(`UPDATE membership SET deactivated_at = ? WHERE user_id = ?`, [new Date().toISOString(), DEACT]); }
    const hold: string[] = [];
    for (const [n, staff] of [['guardian', IDS.userOakGuardianAvery], ['pineRcc', IDS.userPineRcc], ['deactivated', DEACT], ['unknown', randomUUID()], ['oakTeacher', IDS.userOakTeacher], ['oakCover', IDS.userOakExceptionCover], ['oakRcc', IDS.userOakRcc]] as const) {
      const dis = randomUUID();
      await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sid, IDS.studentAlice]);
      await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, state, version) VALUES (?, ?, ?, ?, ?, 'expected', 1)`, [dis, IDS.tenant, IDS.schoolOak, sid, IDS.studentAlice]);
      const r = await inj('POST', `/v1/dismissals/${dis}/hold`, IDS.userOakRcc, { expectedVersion: 1, reason: 'p', responsibleStaffId: staff });
      const row = await db.get(`SELECT state, held_responsible_staff_id AS s FROM student_dismissal WHERE id = ?`, [dis]);
      hold.push(`${n}=${r.statusCode}/${r.json().code ?? row.state}${row.s ? '(named)' : ''}`);
    }
    note(`g-auth hold responsibleStaffId: ${hold.join(' ')}`);
    const dl: string[] = [];
    for (const [n, a, s] of [['avery', IDS.userOakGuardianAvery, IDS.schoolOak], ['casey', IDS.userOakGuardianCasey, IDS.schoolOak], ['pineGuardian', IDS.userPineGuardian, IDS.schoolPine], ['pineGuardianAtOak', IDS.userPineGuardian, IDS.schoolOak], ['rcc', IDS.userOakRcc, IDS.schoolOak]] as const) {
      const l = await inj('GET', '/v1/delegations', a, undefined, s);
      const one = await inj('GET', `/v1/delegations/${IDS.delegationJordanActive}`, a, undefined, s);
      dl.push(`${n}: list=${l.statusCode}${l.statusCode === 200 ? `(${(l.json().delegations ?? l.json().items ?? []).length})` : '/' + l.json().code} get=${one.statusCode}/${one.json().code ?? 'ok'}`);
    }
    note(`g-auth delegation reads: ${dl.join(' | ')}`);
    const pr = await inj('POST', `/v1/delegations/${IDS.delegationJordanActive}/reserve-release`, IDS.userPineRcc, { studentId: IDS.studentJordan, sessionId: IDS.sessionOakEnhanced, authorizationRevision: 1, edgeEpoch: 1 }, IDS.schoolPine);
    note(`g-auth Pine RCC reserve on Oak delegation => ${pr.statusCode}/${pr.json().code}`);
  });
});
