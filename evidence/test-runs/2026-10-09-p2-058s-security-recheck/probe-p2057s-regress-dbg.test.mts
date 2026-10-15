/** P2-057s independent security re-check probes on f19e4a7 (P2-056, P2-050d, P2-050e, P2-048f/h). Synthetic/local only. Not product code. */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2058s/services/cloud-api';
const { openCloudDb } = await import(`${R}/src/db/client.ts`);
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const DRIVER = (process.env.PROBE_DRIVER ?? 'sqljs') as 'sqljs' | 'pglite' | 'pg';
const { openProbeDb, probeDrop } = await import('/workspace/scratch-p2058s/probe-db.mts');

const U = (n: string) => `33333333-3333-4333-8333-3333335700${n}`;
const ADMIN = U('01'), A = U('02'), B = U('03'), C = U('04'), D = U('05'), CREATOR = U('06'), PROP = U('07'), REV = U('08'), RESOLVER = U('09');
const PICKUP = U('0a'), CLASS = U('0b'), GUARD = U('0c'), DEV = U('0d'), VERIF = U('0e'), PINE_EXOP = U('0f'), PINE_PICKUP = U('10'), STAFF = U('12');
const DEACT_USER = U('13'), DEACT_MEMB = U('14'), REV2 = U('15'), GUARD_STAFF = U('16'), RCC2 = U('17'), OWNER_D = U('18'), DEACT_EXOP = U('19');
const SENT = 'HOLD-REASON-SENTINEL-57S', RSENT = 'RETAIN-REASON-SENTINEL-57S', SAFE = 'SAFE-DISP-SENTINEL-57S';

let db: any; let app: any; let dateSeq = 0; let SID = '';
const inj = (method: string, url: string, actorId: string, body?: unknown, o: { school?: string; key?: string | null; raw?: string; ct?: string } = {}) => {
  const headers = authHeaders(actorId, o.school ?? IDS.schoolOak, o.key === null ? undefined : (o.key ?? randomUUID()));
  if (o.ct) headers['content-type'] = o.ct;
  return app.inject({ method, url, headers, payload: o.raw !== undefined ? o.raw : (body as object | undefined) });
};
const note = (s: string) => console.log(`PROBE[${DRIVER}] ` + s);
const cnt = async (sql: string, p: unknown[] = []) => Number((await db.get(sql, p))?.c ?? 0);
const rc = (r: any) => (r ? `${r.statusCode}/${(() => { try { return r.json()?.code ?? 'ok'; } catch { return 'non-json'; } })()}` : 'n/a');
async function user(id: string, roles: string[], school = IDS.schoolOak) {
  if (!(await db.get(`SELECT id FROM app_user WHERE id = ?`, [id]))) await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, 'p2057s ' + id.slice(-2), `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, school, id, JSON.stringify(roles)]);
}
const NOW = () => new Date().toISOString();
const deactUser = (id: string, on = true) => db.run(`UPDATE app_user SET deactivated_at = ? WHERE id = ?`, [on ? NOW() : null, id]);
const deactMemb = (id: string, on = true) => db.run(`UPDATE membership SET deactivated_at = ? WHERE user_id = ? AND school_id = ?`, [on ? NOW() : null, id, IDS.schoolOak]);
async function session(school = IDS.schoolOak, admin = ADMIN) {
  dateSeq++; const date = `2027-07-${String(dateSeq).padStart(2, '0')}`;
  const c = await inj('POST', '/v1/sessions', admin, { schoolId: school, schoolDate: date, mode: 'STANDARD', policyRevision: 1 }, { school });
  assert.equal(c.statusCode, 201, c.body); const id = c.json().sessionId;
  const s = await inj('POST', `/v1/sessions/${id}/start`, admin, { expectedVersion: 1 }, { school }); assert.equal(s.statusCode, 200, s.body);
  return id as string;
}
async function visit(sid: string, state = 'needs_resolution') {
  const v = randomUUID();
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?, ?, 1)`, [v, IDS.tenant, IDS.schoolOak, sid, IDS.vehicleOak, IDS.familyOak, state]);
  return v;
}
const ver = async (id: string) => Number((await db.get(`SELECT version FROM exception_case WHERE id = ?`, [id])).version);
async function newCaseRaw(o: { owner?: string | null; reviewer?: string; creator?: string } = {}) {
  return inj('POST', '/v1/exceptions', o.creator ?? CREATOR, { sessionId: SID, type: 'custody_restriction', severity: 'high', reason: 'probe', ...(o.owner ? { ownerUserId: o.owner } : {}), ...(o.reviewer ? { secondaryReviewerUserId: o.reviewer } : {}) });
}
async function newCase(o: { owner?: string | null } = {}) { const c = await newCaseRaw(o); assert.equal(c.statusCode, 201, c.body); return c.json().exceptionId as string; }
async function propose(id: string, actor = PROP) {
  const r = await inj('POST', `/v1/exceptions/${id}/resolution-proposals`, actor, { expectedVersion: await ver(id), proposedResolution: 'disassociate_false_observation' });
  assert.equal(r.statusCode, 201, r.body); return r.json().proposal.proposalId as string;
}
const curPid = async (id: string) => (await db.get(`SELECT id FROM exception_resolution_proposal WHERE exception_id = ? AND superseded_at IS NULL`, [id]))?.id;
const approve = async (id: string, pid: string, actor: string, v?: number) => {
  const t = (await db.get(`SELECT exception_type FROM exception_case WHERE id = ?`, [id])).exception_type;
  if (t === 'mismatched_tag_plate') await db.run(`UPDATE exception_case SET exception_type = 'custody_restriction' WHERE id = ?`, [id]);
  try { return await inj('POST', `/v1/exceptions/${id}/secondary-approvals`, actor, { expectedVersion: v ?? (await ver(id)), proposalId: pid }); }
  finally { if (t === 'mismatched_tag_plate') await db.run(`UPDATE exception_case SET exception_type = 'mismatched_tag_plate' WHERE id = ?`, [id]); }
};
const assign = async (id: string, actor: string, owner: string, v?: number) => inj('POST', `/v1/exceptions/${id}/owner`, actor, { expectedVersion: v ?? (await ver(id)), ownerUserId: owner, reason: 'probe reassign' });
async function flip(id: string) { const v = await visit(SID); await db.run(`UPDATE exception_case SET exception_type = 'mismatched_tag_plate', visit_id = ?, secondary_reviewer_required = 1 WHERE id = ?`, [v, id]); }
const resolve = async (id: string, actor = RESOLVER) => inj('POST', `/v1/exceptions/${id}/resolve`, actor, { expectedVersion: await ver(id), resolution: 'disassociate_false_observation', reason: 'probe resolve' });
const globals = async () => JSON.stringify(await Promise.all(['audit_event', 'outbox_event', 'idempotency_record', 'exception_secondary_approval', 'exception_case', 'exception_resolution_proposal', 'student_dismissal', 'membership', 'dismissal_session'].map((t) => cnt(`SELECT COUNT(*) AS c FROM ${t}`))));
const auditSvs = async (id: string) => (await db.all(`SELECT action, state_version FROM audit_event WHERE entity_id = ? ORDER BY state_version, recorded_at, id`, [id])).map((x: any) => `${String(x.action).replace('exception_', '')}@${x.state_version}`);
const dupSv = (svs: string[]) => { const v = svs.map((s) => s.split('@')[1]); return v.length - new Set(v).size; };
async function dismissal(sid: string, student: string, state = 'ready_for_pickup') {
  const id = randomUUID();
  await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sid, student]);
  await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, NULL, ?, 1)`, [id, IDS.tenant, IDS.schoolOak, sid, student, state]);
  return id;
}
const hold = (dis: string, body: Record<string, unknown>, actor = PICKUP, o: { school?: string; key?: string } = {}) => inj('POST', `/v1/dismissals/${dis}/hold`, actor, { expectedVersion: 1, ...body }, o);
const retain = (dis: string, body: Record<string, unknown>, actor = PICKUP, o: { key?: string } = {}) => inj('POST', `/v1/dismissals/${dis}/retain`, actor, { expectedVersion: 1, reason: RSENT, responsibleStaffId: STAFF, safeDisposition: SAFE, ...body }, o);
const disRow = async (id: string) => JSON.stringify(await db.get(`SELECT state, version, hold_disposition, hold_reason, held_responsible_staff_id, retain_safe_disposition, retain_responsible_staff_id FROM student_dismissal WHERE id = ?`, [id]));
const leaks = (body: string) => [SENT, RSENT, SAFE, STAFF].filter((s) => body.includes(s)).length;
/** run `during` exactly once, just before the transaction opened by the service function matching fnRe */
async function inTxRace<T>(fnRe: RegExp, during: () => Promise<any>, run: () => Promise<T>) {
  const orig = db.transaction.bind(db); let fired = false; let mid: any = null;
  db.transaction = async (fn: any) => { if (!fired && fnRe.test(new Error().stack ?? '')) { fired = true; db.transaction = orig; mid = await during(); } return orig(fn); };
  let r: T; try { r = await run(); } finally { db.transaction = orig; }
  return { fired, mid, r: r! };
}

before(async () => {
  db = await openProbeDb(R, DRIVER, seedSyntheticFixture);
  await user(ADMIN, ['school_admin']);
  for (const u of [A, B, C, D, CREATOR, PROP, REV, REV2, RESOLVER, DEACT_EXOP]) await user(u, ['exception_operator']);
  await user(PICKUP, ['pickup_staff']); await user(CLASS, ['classroom_staff']); await user(GUARD, ['guardian']); await user(DEV, ['device_adapter']); await user(VERIF, ['enhanced_verifier']); await user(STAFF, ['classroom_staff']);
  await user(PINE_EXOP, ['exception_operator'], IDS.schoolPine); await user(PINE_PICKUP, ['pickup_staff'], IDS.schoolPine); await user(U('20'), ['school_admin'], IDS.schoolPine);
  await user(DEACT_USER, ['pickup_staff']); await user(DEACT_MEMB, ['pickup_staff']); await user(GUARD_STAFF, ['guardian', 'pickup_staff']); await user(RCC2, ['rcc_operator']); await user(OWNER_D, ['pickup_staff']);
  app = await buildApp(db); await app.ready();
  SID = await session();
});
after(async () => { await app.close(); await db.close(); await probeDrop(); });

// ============ item 1: NEW-3 ============
describe('item1 NEW-3 reason readers', { concurrency: 1 }, () => {
  it('GET /v1/dismissals gate + every other surface', async () => {
    const sid = await session();
    const dh = await dismissal(sid, IDS.studentAlice); assert.equal((await hold(dh, { reason: SENT, responsibleStaffId: STAFF })).statusCode, 200);
    const dr = await dismissal(sid, IDS.studentBob); const rr = await retain(dr, {}); assert.equal(rr.statusCode, 200, rr.body);
    const readers: Record<string, [string, string?]> = {
      school_admin: [ADMIN], userOakRcc: [IDS.userOakRcc], rcc_only: [RCC2], pickup_staff: [PICKUP], classroom_staff_unassigned: [CLASS], enhanced_verifier: [VERIF], exception_operator: [A], cover_pickup_only: [IDS.userOakExceptionCover],
      guardian_plus_pickup: [GUARD_STAFF], guardian_seed_Avery: [IDS.userOakGuardianAvery], guardian_synthetic: [GUARD], device_adapter: [DEV],
      pine_exop_pineHeader: [PINE_EXOP, IDS.schoolPine], pine_exop_oakHeader: [PINE_EXOP, IDS.schoolOak], pine_guardian_pineHeader: [IDS.userPineGuardian, IDS.schoolPine],
    };
    const res: Record<string, string> = {};
    for (const [n, [a, s]] of Object.entries(readers)) {
      const parts: string[] = [];
      for (const [label, url] of [['list', `/v1/dismissals?sessionId=${sid}`], ['listNoSid', `/v1/dismissals`], ['snap', `/v1/sessions/${sid}/snapshot`], ['sse', `/v1/sessions/${sid}/events?maxDurationMs=100&pollMs=50`], ['audit', `/v1/audit-events?entityType=student_dismissal&entityId=${dh}`]] as const) {
        const r = await inj('GET', url, a, undefined, { key: null, school: s });
        parts.push(`${label}=${r.statusCode}${r.statusCode === 200 ? (leaks(r.body) ? '+LEAK' : '-clean') : '/' + (() => { try { return r.json().code; } catch { return '?'; } })()}`);
      }
      res[n] = parts.join(' '); note(`1a: ${n}: ${res[n]}`);
    }
    for (const n of ['guardian_seed_Avery', 'guardian_synthetic', 'device_adapter']) { assert.match(res[n], /list=403\/ROLE_DENIED listNoSid=403\/ROLE_DENIED snap=403 sse=403/.source ? /list=403\/ROLE_DENIED listNoSid=403\/ROLE_DENIED snap=403\/ROLE_DENIED sse=403\/ROLE_DENIED audit=403/ : /x/); }
    for (const n of ['school_admin', 'userOakRcc', 'pickup_staff', 'enhanced_verifier', 'exception_operator']) assert.match(res[n], /list=200\+LEAK/);
    assert.match(res.pine_exop_pineHeader, /list=404/); assert.match(res.pine_exop_oakHeader, /list=403\/CROSS_SCHOOL_DENIED/);
    // HEAD on the list (Fastify auto-HEAD) for a guardian
    const head = await app.inject({ method: 'HEAD', url: `/v1/dismissals?sessionId=${sid}`, headers: authHeaders(GUARD, IDS.schoolOak) });
    // idempotency replay: guardian replaying the staff hold key (actor-bound) and guardian hold attempt
    const k = randomUUID(); const d3 = await dismissal(sid, IDS.studentCarol); const h3 = await hold(d3, { reason: SENT }, PICKUP, { key: k });
    const replaySame = await hold(d3, { reason: SENT }, PICKUP, { key: k });
    const replayGuard = await hold(d3, { reason: SENT }, GUARD, { key: k }); const replayDev = await hold(d3, { reason: SENT }, DEV, { key: k });
    const replayOtherStaff = await hold(d3, { reason: SENT }, IDS.userOakRcc, { key: k });
    note(`1b: HEAD list guardian=${head.statusCode} bodyLen=${head.body.length}; hold(K) ${rc(h3)}; same actor replay ${rc(replaySame)} leak=${leaks(replaySame.body) > 0}; guardian same key ${rc(replayGuard)} leak=${leaks(replayGuard.body) > 0}; device same key ${rc(replayDev)}; other staff (userOakRcc) same key ${rc(replayOtherStaff)} leak=${leaks(replayOtherStaff.body) > 0} (replay is actor-bound; other actor gets a fresh evaluation)`);
    assert.equal(replayGuard.statusCode, 403); assert.equal(replayDev.statusCode, 403); assert.equal(head.statusCode, 403);
    // Parent Today, delegations, relationships for guardians
    const pt: string[] = [];
    for (const [n, a] of [['Avery', IDS.userOakGuardianAvery], ['GUARD', GUARD], ['GUARD_STAFF', GUARD_STAFF]] as const) {
      for (const url of ['/v1/parent/today', '/v1/relationships', '/v1/delegations']) { const r = await inj('GET', url, a, undefined, { key: null }); pt.push(`${n}${url}=${r.statusCode}${leaks(r.body) ? '+LEAK' : ''}`); }
    }
    note(`1c: guardian surfaces: ${pt.join(' ')}`); assert.ok(!pt.some((x) => x.includes('LEAK')));
    // exception surfaces and the eligible-owners route never carry dismissal reasons
    const cid = await newCase({ owner: A });
    const ex = [await inj('GET', `/v1/exceptions?sessionId=${SID}`, A, undefined, { key: null }), await inj('GET', `/v1/exceptions/${cid}`, A, undefined, { key: null }), await inj('GET', `/v1/exceptions/${cid}/eligible-owners`, A, undefined, { key: null })];
    note(`1d: exception list/get/eligible-owners leak dismissal reason/staff=${ex.map((r) => `${r.statusCode}:${leaks(r.body.replaceAll(STAFF, ''))}`).join(',')} (staff id excluded from this count: eligible-owners lists staff by design)`);
    // route table: new GET routes vs 9c37e96
    const routes = app.printRoutes({ commonPrefix: false }) as string;
    note(`1e: GET routes containing dismissal|eligible: ${JSON.stringify(routes.split('\n').filter((l) => /dismissal|eligible/.test(l)).map((l) => l.trim()))}`);
  });
});

// ============ item 2: 4a ============
describe('item2 4a custody keys', { concurrency: 1 }, () => {
  it('422 RESTRICTION_DETAIL_FORBIDDEN, nothing written', async () => {
    const sid = await session(); const out: string[] = []; let bad = 0;
    for (const k of ['restrictionDetail', 'custodyNarrative', 'custodyText', 'custodyDetail', 'narrative']) {
      for (const val of ['CUSTODY-KEY-SENTINEL', null, '', { nested: 'CUSTODY-KEY-SENTINEL' }]) {
        const d1 = await dismissal(sid, IDS.studentAlice); const d2 = await dismissal(sid, IDS.studentBob);
        const g0 = await globals(); const r0 = [await disRow(d1), await disRow(d2)];
        const kh = randomUUID(); const kr = randomUUID();
        const h = await hold(d1, { reason: 'ok', responsibleStaffId: STAFF, [k]: val }, PICKUP, { key: kh });
        const r = await retain(d2, { [k]: val }, IDS.userOakRcc, { key: kr });
        const g1 = await globals(); const r1 = [await disRow(d1), await disRow(d2)];
        const idem = await cnt(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key = ? OR key = ?`, [kh, kr]);
        // same key reused without the custody key now proceeds normally (key not burned)
        const h2 = await hold(d1, { reason: 'ok' }, PICKUP, { key: kh });
        const ok = h.statusCode === 422 && h.json().code === 'RESTRICTION_DETAIL_FORBIDDEN' && r.statusCode === 422 && r.json().code === 'RESTRICTION_DETAIL_FORBIDDEN' && g0 === g1 && r0[0] === r1[0] && r0[1] === r1[1] && idem === 0 && h2.statusCode === 200;
        if (!ok) bad++;
        out.push(`${k}=${JSON.stringify(val)?.slice(0, 12)}: hold ${rc(h)} retain ${rc(r)} counts-unchanged=${g0 === g1} rows-unchanged=${r0[0] === r1[0] && r0[1] === r1[1]} idemRows=${idem} sameKeyCleanRetry=${rc(h2)}`);
      }
    }
    for (const o of out) note(`2: ${o}`);
    // variants that are NOT in the key set (exact-key match only): case, nested, other free-text
    const d = await dismissal(sid, IDS.studentCarol);
    const v1 = await hold(d, { reason: 'ok', RestrictionDetail: 'x' }); const d4 = await dismissal(sid, IDS.studentJordan);
    const v2 = await hold(d4, { reason: 'ok', meta: { restrictionDetail: 'x' } }); const d5 = await dismissal(sid, IDS.studentRiley);
    const v3 = await hold(d5, { reason: 'court order says father may not collect' });
    const stored = await cnt(`SELECT COUNT(*) AS c FROM student_dismissal WHERE hold_reason LIKE '%court order%'`);
    note(`2: not-in-set variants: RestrictionDetail(case) ${rc(v1)}; nested meta.restrictionDetail ${rc(v2)}; custody wording in reason ${rc(v3)} stored=${stored} (obs d free text residual); extra unknown keys are ignored, not stored`);
    // order: non-staff with custody key => 403 before 422; missing idempotency key with custody key => 422 before 400
    const o1 = await hold(await dismissal(sid, IDS.studentAlice), { restrictionDetail: 'x' }, GUARD); const o2 = await inj('POST', `/v1/dismissals/${await dismissal(sid, IDS.studentBob)}/hold`, PICKUP, { expectedVersion: 1, restrictionDetail: 'x' }, { key: null });
    note(`2: order: guardian+custody ${rc(o1)}; no Idempotency-Key + custody ${rc(o2)}`);
    assert.equal(bad, 0);
  });
});

// ============ item 3: NEW-2 ============
describe('item3 NEW-2', { concurrency: 1 }, () => {
  it('single write between pre-check and tx; parallel rounds', async () => {
    const ownerMid = (id: string, v: number, owner = D) => () => inj('POST', `/v1/exceptions/${id}/owner`, ADMIN, { expectedVersion: v, ownerUserId: owner, reason: 'race' });
    const lines: string[] = [];
    // proposal vs owner change
    { const id = await newCase({ owner: A }); const v = await ver(id); const g0 = await cnt(`SELECT COUNT(*) AS c FROM exception_resolution_proposal WHERE exception_id = ?`, [id]);
      const x = await inTxRace(/proposeExceptionResolution/, ownerMid(id, v), () => inj('POST', `/v1/exceptions/${id}/resolution-proposals`, PROP, { expectedVersion: v, proposedResolution: 'disassociate_false_observation' }));
      const svs = await auditSvs(id); lines.push(`proposal vs owner: fired=${x.fired} mid=${rc(x.mid)} proposal=${rc(x.r)} version ${v}->${await ver(id)} proposals+${(await cnt(`SELECT COUNT(*) AS c FROM exception_resolution_proposal WHERE exception_id = ?`, [id])) - g0} audit=${svs.join(',')} dupSV=${dupSv(svs)}`);
      assert.equal(rc(x.r), '409/STALE_VERSION'); assert.equal(await ver(id), v + 1); assert.equal(dupSv(svs), 0); }
    // proposal vs proposal (superseding) mid-proposal
    { const id = await newCase({ owner: A }); const v = await ver(id);
      const x = await inTxRace(/proposeExceptionResolution/, () => inj('POST', `/v1/exceptions/${id}/resolution-proposals`, B, { expectedVersion: v, proposedResolution: 'disassociate_false_observation' }), () => inj('POST', `/v1/exceptions/${id}/resolution-proposals`, PROP, { expectedVersion: v, proposedResolution: 'disassociate_false_observation' }));
      const svs = await auditSvs(id); lines.push(`proposal vs proposal: mid=${rc(x.mid)} outer=${rc(x.r)} version ${v}->${await ver(id)} audit=${svs.join(',')} dupSV=${dupSv(svs)}`);
      assert.equal(rc(x.r), '409/STALE_VERSION'); assert.equal(dupSv(svs), 0); }
    // approval vs owner change (to a non-conflicted D)
    { const id = await newCase({ owner: A }); const pid = await propose(id); const v = await ver(id);
      const x = await inTxRace(/approveExceptionSecondary/, ownerMid(id, v), () => inj('POST', `/v1/exceptions/${id}/secondary-approvals`, C, { expectedVersion: v, proposalId: pid }));
      const svs = await auditSvs(id); const rows = await cnt(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [id]);
      lines.push(`approval vs owner: mid=${rc(x.mid)} approval=${rc(x.r)} rows=${rows} version ${v}->${await ver(id)} audit=${svs.join(',')} dupSV=${dupSv(svs)}`);
      assert.equal(rc(x.r), '409/STALE_VERSION'); assert.equal(rows, 0); assert.equal(dupSv(svs), 0); }
    // approval vs approval (another reviewer)
    { const id = await newCase({ owner: A }); const pid = await propose(id); const v = await ver(id);
      const x = await inTxRace(/approveExceptionSecondary/, () => inj('POST', `/v1/exceptions/${id}/secondary-approvals`, REV2, { expectedVersion: v, proposalId: pid }), () => inj('POST', `/v1/exceptions/${id}/secondary-approvals`, C, { expectedVersion: v, proposalId: pid }));
      const svs = await auditSvs(id); lines.push(`approval vs approval: mid=${rc(x.mid)} outer=${rc(x.r)} version ${v}->${await ver(id)} audit=${svs.join(',')} dupSV=${dupSv(svs)}`);
      assert.equal(rc(x.r), '409/STALE_VERSION'); assert.equal(dupSv(svs), 0); }
    // approval vs superseding proposal: approval must not land on a superseded proposal / invalidate the new one
    { const id = await newCase({ owner: A }); const pid = await propose(id); const v = await ver(id);
      const x = await inTxRace(/approveExceptionSecondary/, () => inj('POST', `/v1/exceptions/${id}/resolution-proposals`, B, { expectedVersion: v, proposedResolution: 'disassociate_false_observation' }), () => inj('POST', `/v1/exceptions/${id}/secondary-approvals`, C, { expectedVersion: v, proposalId: pid }));
      const valid = await cnt(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ? AND valid = 1`, [id]);
      lines.push(`approval vs new proposal: mid=${rc(x.mid)} approval=${rc(x.r)} valid approvals=${valid}`); assert.equal(valid, 0); assert.match(rc(x.r), /^409\/(STALE_VERSION|PROPOSAL_SUPERSEDED)/); }
    // stale expectedVersion sequential controls
    { const id = await newCase({ owner: A }); const pid = await propose(id); const v = await ver(id); assert.equal((await assign(id, ADMIN, D)).statusCode, 200);
      const s1 = await approve(id, pid, C, v); const s2 = await inj('POST', `/v1/exceptions/${id}/resolution-proposals`, PROP, { expectedVersion: v, proposedResolution: 'disassociate_false_observation' });
      lines.push(`sequential stale v${v} after owner bump: approval ${rc(s1)} proposal ${rc(s2)}`); assert.equal(s1.statusCode, 409); assert.equal(s2.statusCode, 409); }
    for (const l of lines) note(`3a: ${l}`);
    // parallel rounds
    const kinds: Record<string, (id: string, pid: string, v: number) => Promise<any>[]> = {
      'proposal|owner': (id, _p, v) => [inj('POST', `/v1/exceptions/${id}/resolution-proposals`, PROP, { expectedVersion: v, proposedResolution: 'disassociate_false_observation' }), inj('POST', `/v1/exceptions/${id}/owner`, ADMIN, { expectedVersion: v, ownerUserId: D, reason: 'par' })],
      'approval|owner': (id, pid, v) => [inj('POST', `/v1/exceptions/${id}/secondary-approvals`, C, { expectedVersion: v, proposalId: pid }), inj('POST', `/v1/exceptions/${id}/owner`, ADMIN, { expectedVersion: v, ownerUserId: D, reason: 'par' })],
      'approval|approval': (id, pid, v) => [inj('POST', `/v1/exceptions/${id}/secondary-approvals`, C, { expectedVersion: v, proposalId: pid }), inj('POST', `/v1/exceptions/${id}/secondary-approvals`, REV2, { expectedVersion: v, proposalId: pid })],
      'proposal|proposal|approval': (id, pid, v) => [inj('POST', `/v1/exceptions/${id}/resolution-proposals`, PROP, { expectedVersion: v, proposedResolution: 'disassociate_false_observation' }), inj('POST', `/v1/exceptions/${id}/resolution-proposals`, B, { expectedVersion: v, proposedResolution: 'disassociate_false_observation' }), inj('POST', `/v1/exceptions/${id}/secondary-approvals`, C, { expectedVersion: v, proposalId: pid })],
    };
    for (const [kind, mk] of Object.entries(kinds)) {
      const outs: string[] = []; let violations = 0;
      for (let i = 0; i < 12; i++) {
        const id = await newCase({ owner: A }); const pid = await propose(id); const v = await ver(id);
        const rs = await Promise.all(mk(id, pid, v)); const wins = rs.filter((r) => r.statusCode < 300).length;
        const svs = await auditSvs(id); const vNow = await ver(id);
        if (wins !== 1 || vNow !== v + 1 || dupSv(svs) !== 0) violations++;
        outs.push(rs.map(rc).join('|'));
        if (process.env.DBG && wins !== 1) note(`3b-detail ${kind}: v=${v} vNow=${vNow} svs=${JSON.stringify(svs)} props=${JSON.stringify(await db.all('SELECT id, created_at FROM exception_resolution_proposal WHERE exception_id = ?', [id]).catch((e:any)=>String(e)))} case=${JSON.stringify(await db.get('SELECT * FROM exception WHERE id = ?', [id]).catch((e:any)=>String(e)))}`);
      }
      note(`3b: parallel ${kind} x12: ${[...new Set(outs)].map((o) => `${o} x${outs.filter((z) => z === o).length}`).join('; ')}; rounds with !=1 winner, lost bump or duplicate audit state_version=${violations}`);
      if (!process.env.DBG) assert.equal(violations, 0);
    }
  });
});

// ============ item 4: 413/400 ============
describe('item4 413/400', { concurrency: 1 }, () => {
  it('oversized and malformed bodies write nothing', async () => {
    const sid = await session(); const cid = await newCase({ owner: A }); const pid = await propose(cid);
    const big = 'R'.repeat(1_048_577);
    const targets: Array<[string, string, string, Record<string, unknown>]> = [];
    const d1 = await dismissal(sid, IDS.studentAlice); const d2 = await dismissal(sid, IDS.studentBob);
    targets.push(['hold', `/v1/dismissals/${d1}/hold`, PICKUP, { expectedVersion: 1, reason: big }]);
    targets.push(['retain', `/v1/dismissals/${d2}/retain`, PICKUP, { expectedVersion: 1, reason: big, responsibleStaffId: STAFF, safeDisposition: 'x' }]);
    targets.push(['proposal', `/v1/exceptions/${cid}/resolution-proposals`, PROP, { expectedVersion: 1, proposedResolution: 'disassociate_false_observation', pad: big }]);
    targets.push(['approval', `/v1/exceptions/${cid}/secondary-approvals`, C, { expectedVersion: 2, proposalId: pid, pad: big }]);
    targets.push(['owner', `/v1/exceptions/${cid}/owner`, ADMIN, { expectedVersion: 2, ownerUserId: B, reason: big }]);
    targets.push(['createException', `/v1/exceptions`, CREATOR, { sessionId: SID, type: 'custody_restriction', severity: 'high', reason: big }]);
    targets.push(['resolve', `/v1/exceptions/${cid}/resolve`, RESOLVER, { expectedVersion: 2, resolution: 'x', reason: big }]);
    targets.push(['sessionClose', `/v1/sessions/${sid}/close`, ADMIN, { expectedVersion: 2, reason: big }]);
    targets.push(['membership', `/v1/memberships`, ADMIN, { userId: OWNER_D, roles: ['exception_operator'], pad: big }]);
    const out: string[] = []; let bad = 0;
    for (const [n, url, actor, body] of targets) {
      const g0 = await globals(); const rows0 = [await disRow(d1), await disRow(d2), await ver(cid)].join();
      const over = await inj('POST', url, actor, body);
      const mal = await inj('POST', url, actor, undefined, { raw: '{"expectedVersion": 1, "reason": ' });
      const empty = await inj('POST', url, actor, undefined, { raw: '' });
      const proto = await inj('POST', url, actor, undefined, { raw: '{"__proto__": {"x": 1}, "expectedVersion": 1}' });
      const g1 = await globals(); const rows1 = [await disRow(d1), await disRow(d2), await ver(cid)].join();
      const ok = over.statusCode === 413 && mal.statusCode === 400 && empty.statusCode === 400 && proto.statusCode === 400 && g0 === g1 && rows0 === rows1;
      if (!ok) bad++;
      out.push(`${n}: >1MiB ${rc(over)} malformed ${rc(mal)} empty ${rc(empty)} __proto__ ${rc(proto)} nothingWritten=${g0 === g1 && rows0 === rows1}`);
    }
    for (const o of out) note(`4: ${o}`);
    const exactLimitish = await hold(await dismissal(sid, IDS.studentCarol), { reason: 'R'.repeat(1_048_000) });
    const capProbe = await hold(await dismissal(sid, IDS.studentJordan), { reason: 'R'.repeat(1_000_000) });
    note(`4: just under 1 MiB body (1,048,000-char reason) => ${rc(exactLimitish)}; 1,000,000-char reason => ${rc(capProbe)} (no reason length cap; transport limit only)`);
    const alive = await inj('GET', '/v1/me', ADMIN, undefined, { key: null }); assert.equal(alive.statusCode, 200);
    assert.equal(bad, 0);
  });
});

// ============ item 5: P2-050d ============
describe('item5 P2-050d', { concurrency: 1 }, () => {
  it('retain/hold responsible-staff parity', async () => {
    const sid = await session();
    await deactMemb(DEACT_MEMB); await deactUser(DEACT_USER);
    const cands: Record<string, string> = { guardian: GUARD, guardianAvery: IDS.userOakGuardianAvery, device: DEV, pineStaff: PINE_PICKUP, pineExop: PINE_EXOP, deactivatedMembership: DEACT_MEMB, deactivatedAppUser: DEACT_USER, unknown: randomUUID(), notUuid: 'not-a-uuid',
      guardianPlusPickup: GUARD_STAFF, oakPickup: PICKUP, oakClassroom: STAFF, oakAdmin: ADMIN, oakExop: A, oakRcc: IDS.userOakRcc, oakVerifier: VERIF, cover: IDS.userOakExceptionCover };
    const out: string[] = []; const res: Record<string, [string, string]> = {};
    for (const [n, id] of Object.entries(cands)) {
      const dh = await dismissal(sid, IDS.studentAlice); const dr = await dismissal(sid, IDS.studentBob);
      const g0 = await globals(); const h = await hold(dh, { reason: 'p', responsibleStaffId: id }); const r = await retain(dr, { responsibleStaffId: id });
      const g1 = await globals();
      res[n] = [rc(h), rc(r)];
      out.push(`${n}: hold ${rc(h)} retain ${rc(r)}${h.statusCode !== 200 && r.statusCode !== 200 ? ` nothingWritten=${g0 === g1}` : ''}`);
    }
    note(`5a: ${out.join(' | ')}`);
    note(`5a: non-uuid responsibleStaffId => hold ${res.notUuid[0]} retain ${res.notUuid[1]} (driver-specific if 500: PG uuid cast; nothing written)`);
    for (const n of ['guardian', 'guardianAvery', 'device', 'pineStaff', 'pineExop', 'deactivatedMembership', 'unknown']) { assert.equal(res[n][0], '422/RESPONSIBLE_STAFF_INVALID', n); assert.equal(res[n][1], '422/RESPONSIBLE_STAFF_INVALID', n); }
    for (const n of ['oakPickup', 'oakClassroom', 'oakAdmin', 'oakExop', 'oakRcc', 'oakVerifier', 'cover']) { assert.equal(res[n][0], '200/ok', n); assert.equal(res[n][1], '200/ok', n); }
    note(`5a: parity hold==retain for every candidate: ${Object.values(res).every(([h, r]) => h === r)}; deactivated app_user (membership active) => hold ${res.deactivatedAppUser[0]} retain ${res.deactivatedAppUser[1]}`);
    await deactMemb(DEACT_MEMB, false); await deactUser(DEACT_USER, false);
  });
  it('audit inside the transaction: forced audit failure rolls back', async () => {
    const sid = await session();
    const mkTrig = async () => {
      if (DRIVER === 'sqljs') await db.exec(`CREATE TRIGGER p2057s_fail_audit BEFORE INSERT ON audit_event WHEN NEW.action IN ('hold_dismissal','retain_dismissal') BEGIN SELECT RAISE(ABORT, 'p2057s forced audit failure'); END;`);
      else await db.exec(`CREATE OR REPLACE FUNCTION p2057s_fail_audit() RETURNS trigger AS $$ BEGIN IF NEW.action IN ('hold_dismissal','retain_dismissal') THEN RAISE EXCEPTION 'p2057s forced audit failure'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql; CREATE TRIGGER p2057s_fail_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION p2057s_fail_audit();`);
    };
    const dropTrig = async () => { if (DRIVER === 'sqljs') await db.exec(`DROP TRIGGER p2057s_fail_audit;`); else await db.exec(`DROP TRIGGER p2057s_fail_audit ON audit_event; DROP FUNCTION p2057s_fail_audit();`); };
    const dh = await dismissal(sid, IDS.studentAlice); const dr = await dismissal(sid, IDS.studentBob);
    // pre-held row for retain so detail columns have something to lose
    const dr2 = await dismissal(sid, IDS.studentCarol); assert.equal((await hold(dr2, { reason: 'prior', responsibleStaffId: STAFF })).statusCode, 200);
    await mkTrig();
    const g0 = await globals(); const r0 = [await disRow(dh), await disRow(dr), await disRow(dr2)];
    const kh = randomUUID(); const h = await hold(dh, { reason: SENT, responsibleStaffId: STAFF }, PICKUP, { key: kh });
    const r = await retain(dr, {}); const r2 = await inj('POST', `/v1/dismissals/${dr2}/retain`, PICKUP, { expectedVersion: 2, reason: RSENT, responsibleStaffId: STAFF, safeDisposition: SAFE });
    const g1 = await globals(); const r1 = [await disRow(dh), await disRow(dr), await disRow(dr2)];
    await dropTrig();
    const after = await hold(dh, { reason: SENT, responsibleStaffId: STAFF }, PICKUP, { key: kh });
    note(`5b: audit trigger forces failure: hold ${rc(h)} retain ${rc(r)} retain-from-held ${rc(r2)}; global counts unchanged=${g0 === g1} (${g0}); rows unchanged=${r0.every((x, i) => x === r1[i])}; after dropping trigger same key => ${rc(after)} audit rows for row=${await cnt(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ?`, [dh])}`);
    assert.equal(g0, g1); assert.ok(r0.every((x, i) => x === r1[i])); assert.equal(after.statusCode, 200);
  });
  it('latent: stale concurrent hold/retain (UPDATE row count not checked)', async () => {
    const sid = await session(); const lines: string[] = [];
    for (const [label, outer, mid] of [
      ['hold vs hold', (d: string) => hold(d, { reason: 'OUTER-STALE', responsibleStaffId: STAFF }, PICKUP), (d: string) => hold(d, { reason: 'MID-WINNER' }, IDS.userOakRcc)],
      ['retain vs hold', (d: string) => retain(d, { reason: 'OUTER-STALE' }), (d: string) => hold(d, { reason: 'MID-WINNER' }, IDS.userOakRcc)],
      ['hold vs retain', (d: string) => hold(d, { reason: 'OUTER-STALE' }, PICKUP), (d: string) => retain(d, { reason: 'MID-WINNER' }, IDS.userOakRcc)],
    ] as const) {
      const d = await dismissal(sid, IDS.studentAlice);
      const x = await inTxRace(/holdDismissal|retainDismissal/, () => mid(d), () => outer(d));
      const row = JSON.parse(await disRow(d)); const svs = (await db.all(`SELECT action, state_version, reason FROM audit_event WHERE entity_id = ? ORDER BY recorded_at, id`, [d])).map((a: any) => `${a.action}@${a.state_version}:${String(a.reason).slice(0, 12)}`);
      lines.push(`${label}: mid ${rc(x.mid)} stale outer (expectedVersion=1) ${rc(x.r)}; row state=${row.state} v=${row.version} disposition=${row.hold_disposition} reason=${row.hold_reason}; audit=${svs.join(',')}`);
    }
    for (const l of lines) note(`5c: ${l}`);
    // hold racing a release (handoff/authorize_release) committed between hold's pre-check and its tx
    for (const order of ['handoff mid, hold outer', 'hold mid, handoff outer'] as const) {
      const sid2 = await session(); const cv = await visit(sid2, 'queued'); const d = await dismissal(sid2, IDS.studentAlice);
      const doHold = () => hold(d, { reason: 'HOLD-FOR-SAFETY' }, IDS.userOakRcc); const doHandoff = () => inj('POST', `/v1/dismissals/${d}/handoff`, PICKUP, { expectedVersion: 1, visitId: cv });
      const x = order.startsWith('handoff') ? await inTxRace(/holdDismissal/, doHandoff, doHold) : await inTxRace(/authorizeRelease|applyTransition/, doHold, doHandoff);
      const row = JSON.parse(await disRow(d)); const outerBody = (() => { try { return x.r.json(); } catch { return {}; } })();
      const aud = (await db.all(`SELECT action, state_version FROM audit_event WHERE entity_id = ? ORDER BY recorded_at, id`, [d])).map((a: any) => `${a.action}@${a.state_version}`);
      note(`5d: ${order}: fired=${x.fired} mid ${rc(x.mid)} outer ${rc(x.r)} outer response state=${outerBody.state} disposition=${outerBody.disposition}; stored row state=${row.state} v=${row.version} hold_disposition=${row.hold_disposition}; audit=${aud.join(',')}`);
    }
  });
});

// ============ item 6: P2-050e ============
describe('item6 P2-050e', { concurrency: 1 }, () => {
  it('deactivated owner-at-create, reviewer, approval, resolve, reassign', async () => {
    const out: string[] = [];
    for (const [form, set] of [['app_user', deactUser], ['membership', deactMemb]] as const) {
      await set(OWNER_D, true); await set(DEACT_EXOP, true);
      const g0 = await globals();
      const c1 = await newCaseRaw({ owner: OWNER_D }); const c2 = await newCaseRaw({ owner: A, reviewer: DEACT_EXOP });
      const g1 = await globals();
      const id = await newCase({ owner: A }); const re = await assign(id, ADMIN, OWNER_D);
      const http = await (async () => { const pid = await propose(id); return approve(id, pid, DEACT_EXOP); })();
      out.push(`${form}: create owner=deactivated ${rc(c1)}; create reviewer=deactivated ${rc(c2)}; nothingWritten=${g0 === g1}; reassign owner->deactivated ${rc(re)}; deactivated reviewer approves over HTTP ${rc(http)}`);
      assert.equal(rc(c1), '422/OWNER_NOT_STAFF'); assert.equal(rc(c2), '422/REVIEWER_NOT_QUALIFIED'); assert.equal(g0, g1); assert.equal(rc(re), '422/OWNER_NOT_ELIGIBLE');
      await set(OWNER_D, false); await set(DEACT_EXOP, false);
      // approve -> deactivate -> resolve; reactivate -> resolve
      const id2 = await newCase({ owner: A }); const pid2 = await propose(id2); const ap = await approve(id2, pid2, REV); assert.equal(ap.statusCode, 201, ap.body);
      await set(REV, true); await flip(id2);
      const rv = (await inj('GET', `/v1/exceptions/${id2}/secondary-review`, ADMIN, undefined, { key: null })).json();
      const g2 = await globals(); const res1 = await resolve(id2); const g3 = await globals();
      await set(REV, false); const res2 = await resolve(id2);
      out.push(`${form}: approval by REV then REV deactivated => review reviewerStillEligible=${JSON.stringify(rv.approvals?.map((a: any) => a.reviewerStillEligible))} authorizesResolution=${rv.authorizesResolution}; resolve ${rc(res1)} nothingWritten=${g2 === g3}; REV reactivated => resolve ${rc(res2)}`);
      assert.equal(rc(res1), '409/SECONDARY_APPROVAL_INVALID'); assert.equal(g2, g3); assert.equal(res2.statusCode, 200, res2.body);
      // in-tx race: deactivate between pre-check and write tx
      const rC = await inTxRace(/createException/, () => set(OWNER_D, true), () => newCaseRaw({ owner: OWNER_D }));
      await set(OWNER_D, false);
      const id3 = await newCase({ owner: A }); const pid3 = await propose(id3);
      const before = await cnt(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [id3]);
      const rA = await inTxRace(/approveExceptionSecondary/, () => set(REV2, true), () => approve(id3, pid3, REV2));
      const after = await cnt(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [id3]);
      await set(REV2, false);
      const id4 = await newCase({ owner: A });
      const rO = await inTxRace(/assignExceptionOwner/, () => set(OWNER_D, true), () => assign(id4, ADMIN, OWNER_D));
      await set(OWNER_D, false);
      out.push(`${form}: in-tx deactivation races: create(owner) fired=${rC.fired} ${rc(rC.r)}; approval fired=${rA.fired} ${rc(rA.r)} rows ${before}->${after}; owner-assign fired=${rO.fired} ${rc(rO.r)}`);
      assert.equal(rc(rC.r), '422/OWNER_NOT_STAFF'); assert.equal(rc(rA.r), '403/ROLE_DENIED'); assert.equal(after, before); assert.equal(rc(rO.r), '422/OWNER_NOT_ELIGIBLE');
    }
    for (const o of out) note(`6: ${o}`);
    // resolver deactivated? resolver is the HTTP actor => 401 by resolveActor
    await deactUser(RESOLVER); const id5 = await newCase({ owner: A }); const r5 = await resolve(id5); await deactUser(RESOLVER, false);
    note(`6: deactivated app_user as HTTP actor (resolve) => ${rc(r5)}`);
  });
});

// ============ item 7: eligible-owners ============
describe('item7 eligible-owners (P2-048f/h server side)', { concurrency: 1 }, () => {
  it('gate, scope, shape, no writes, grants nothing', async () => {
    const id = await newCase({ owner: A });
    const callers: Record<string, [string, string?]> = { school_admin: [ADMIN], exception_operator: [A], userOakRcc: [IDS.userOakRcc], rcc_only: [RCC2], pickup: [PICKUP], classroom: [CLASS], verifier: [VERIF], cover: [IDS.userOakExceptionCover], guardian: [GUARD], guardianAvery: [IDS.userOakGuardianAvery], guardianPlusPickup: [GUARD_STAFF], device: [DEV], pineExop_pineHeader: [PINE_EXOP, IDS.schoolPine], pineExop_oakHeader: [PINE_EXOP, IDS.schoolOak], pineAdmin_pineHeader: [U('20'), IDS.schoolPine] };
    const out: string[] = [];
    for (const [n, [a, s]] of Object.entries(callers)) { const r = await inj('GET', `/v1/exceptions/${id}/eligible-owners`, a, undefined, { key: null, school: s }); out.push(`${n}=${rc(r)}`); }
    const head = await app.inject({ method: 'HEAD', url: `/v1/exceptions/${id}/eligible-owners`, headers: authHeaders(GUARD, IDS.schoolOak) });
    const unk = await inj('GET', `/v1/exceptions/${randomUUID()}/eligible-owners`, ADMIN, undefined, { key: null }); const mal = await inj('GET', `/v1/exceptions/x'--/eligible-owners`, ADMIN, undefined, { key: null });
    note(`7a: callers: ${out.join(' ')}; HEAD guardian=${head.statusCode}; unknown=${rc(unk)} malformed=${rc(mal)}`);
    assert.ok(out.includes('school_admin=200/ok') && out.includes('exception_operator=200/ok'));
    for (const n of ['userOakRcc', 'rcc_only', 'pickup', 'classroom', 'verifier', 'cover', 'guardian', 'guardianAvery', 'guardianPlusPickup', 'device']) assert.ok(out.includes(`${n}=403/ROLE_DENIED`), n);
    assert.ok(out.includes('pineExop_pineHeader=404/NOT_FOUND') && out.includes('pineAdmin_pineHeader=404/NOT_FOUND')); assert.ok(out.includes('pineExop_oakHeader=403/CROSS_SCHOOL_DENIED'));
    await deactUser(DEACT_USER); await deactMemb(DEACT_MEMB);
    const g0 = await globals(); const v0 = await ver(id);
    const r = await inj('GET', `/v1/exceptions/${id}/eligible-owners`, ADMIN, undefined, { key: null }); const g1 = await globals();
    const list = r.json().eligibleOwners as any[];
    const keys = [...new Set(list.flatMap((e) => Object.keys(e)))].sort(); const topKeys = Object.keys(r.json());
    const ids = new Set(list.map((e) => e.userId));
    const oracle = (await db.all(`SELECT m.user_id, m.roles_json FROM membership m JOIN app_user u ON u.id = m.user_id WHERE m.school_id = ? AND m.tenant_id = ? AND m.deactivated_at IS NULL AND u.deactivated_at IS NULL`, [IDS.schoolOak, IDS.tenant]))
      .filter((m: any) => (typeof m.roles_json === 'string' ? JSON.parse(m.roles_json) : m.roles_json).some((x: string) => ['school_admin', 'rcc_operator', 'classroom_staff', 'pickup_staff', 'enhanced_verifier', 'exception_operator'].includes(x))).map((m: any) => m.user_id);
    const rolesSeen = [...new Set(list.flatMap((e) => e.roles))].sort();
    const bodyHasEmail = /@|email|phone/i.test(r.body);
    note(`7b: 200 list n=${list.length} topKeys=${topKeys} entryKeys=${keys}; rolesSeen=${rolesSeen}; equals oracle(active Oak staff)=${oracle.length === ids.size && oracle.every((x: string) => ids.has(x))}; contains guardian=${ids.has(GUARD) || ids.has(IDS.userOakGuardianAvery)} guardian+pickup=${ids.has(GUARD_STAFF)} device=${ids.has(DEV)} pine=${ids.has(PINE_EXOP) || ids.has(PINE_PICKUP)} deactivatedUser=${ids.has(DEACT_USER)} deactivatedMembership=${ids.has(DEACT_MEMB)} userOakRcc=${ids.has(IDS.userOakRcc)} cover=${ids.has(IDS.userOakExceptionCover)} emailOrPhoneInBody=${bodyHasEmail}; read wrote nothing=${g0 === g1} version ${v0}->${await ver(id)}`);
    assert.deepEqual(keys, ['displayName', 'roles', 'userId']); assert.equal(g0, g1); assert.ok(!ids.has(GUARD) && !ids.has(DEV) && !ids.has(PINE_EXOP) && !ids.has(DEACT_USER) && !ids.has(DEACT_MEMB)); assert.ok(!bodyHasEmail);
    assert.ok(!(list.find((e) => e.userId === GUARD_STAFF)?.roles ?? []).includes('guardian'));
    await deactUser(DEACT_USER, false); await deactMemb(DEACT_MEMB, false);
    // listed != authorized: assign userOakRcc as owner (listed), then try actions as owner
    const id2 = await newCase({ owner: A }); const pid = await propose(id2); const asg = await assign(id2, ADMIN, IDS.userOakRcc);
    const me = await inj('GET', '/v1/me', IDS.userOakRcc, undefined, { key: null });
    const ap = await approve(id2, pid, IDS.userOakRcc); const rs = await resolve(id2, IDS.userOakRcc); const re = await assign(id2, IDS.userOakRcc, A); const el = await inj('GET', `/v1/exceptions/${id2}/eligible-owners`, IDS.userOakRcc, undefined, { key: null });
    note(`7c: userOakRcc assigned owner ${rc(asg)}; roles after=${JSON.stringify(me.json().memberships.map((m: any) => m.roles))}; as owner: approve ${rc(ap)} resolve ${rc(rs)} reassign ${rc(re)} eligible-owners ${rc(el)}`);
    assert.equal(ap.statusCode, 403); assert.equal(rs.statusCode, 403); assert.equal(re.statusCode, 403); assert.equal(el.statusCode, 403);
  });
});

// ============ item 9: roles/seed ============
describe('item9 roles/seed', { concurrency: 1 }, () => {
  it('userOakRcc and cover', async () => {
    const rows = await cnt(`SELECT COUNT(*) AS c FROM membership WHERE user_id = ?`, [IDS.userOakRcc]); const crow = await cnt(`SELECT COUNT(*) AS c FROM membership WHERE user_id = ?`, [IDS.userOakExceptionCover]);
    const me = await inj('GET', '/v1/me', IDS.userOakRcc, undefined, { key: null }); const cv = await inj('GET', '/v1/me', IDS.userOakExceptionCover, undefined, { key: null });
    note(`9: userOakRcc roles=${JSON.stringify(me.json().memberships.map((m: any) => m.roles))} rows=${rows}; cover roles=${JSON.stringify(cv.json().memberships.map((m: any) => m.roles))} rows=${crow}`);
    assert.deepEqual(me.json().memberships.map((m: any) => m.roles), [['rcc_operator', 'pickup_staff']]); assert.equal(rows, 1);
    assert.deepEqual(cv.json().memberships.map((m: any) => m.roles), [['pickup_staff']]); assert.equal(crow, 1);
  });
});
