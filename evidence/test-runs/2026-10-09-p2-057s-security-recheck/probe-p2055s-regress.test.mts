// P2-057s: re-pointed at /workspace/rideguard-wt-security-p2057s (f19e4a7). Assertions unchanged.
/** P2-055s independent security re-check probes (NEW-1 fix P2-048d + P2-050b E1) on 9c37e96. Synthetic/local only. Not product code. */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2057s/services/cloud-api';
const { openCloudDb } = await import(`${R}/src/db/client.ts`);
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const DRIVER = (process.env.PROBE_DRIVER ?? 'sqljs') as 'sqljs' | 'pglite';

// test-local synthetic identities (prefix ...55s)
const U = (n: string) => `33333333-3333-4333-8333-3333335500${n}`;
const ADMIN = U('01'), A = U('02'), B = U('03'), C = U('04'), D = U('05'), CREATOR = U('06'), PROP = U('07'), REV = U('08'), RESOLVER = U('09');
const PICKUP = U('0a'), CLASS = U('0b'), GUARD = U('0c'), DEV = U('0d'), VERIF = U('0e'), PINE_EXOP = U('0f'), PINE_PICKUP = U('10'), MULTI = U('11'), STAFF = U('12');
const SENT = 'HOLD-REASON-SENTINEL-55S'; const RSENT = 'RETAIN-REASON-SENTINEL-55S'; const SAFE = 'SAFE-DISP-SENTINEL-55S'; const RESTRICT = 'RESTRICT-SENTINEL-55S';

let db: any; let app: any; let dateSeq = 0;
const inj = (method: string, url: string, actorId: string, body?: unknown, o: { school?: string; key?: string | null } = {}) =>
  app.inject({ method, url, headers: authHeaders(actorId, o.school ?? IDS.schoolOak, o.key === null ? undefined : (o.key ?? randomUUID())), payload: body as object | undefined });
const note = (s: string) => console.log(`PROBE[${DRIVER}] ` + s);
const cnt = async (sql: string, p: unknown[] = []) => Number((await db.get(sql, p))?.c ?? 0);
const rc = (r: any) => `${r.statusCode}/${(() => { try { return r.json()?.code ?? 'ok'; } catch { return 'non-json'; } })()}`;
async function user(id: string, roles: string[], school = IDS.schoolOak) {
  if (!(await db.get(`SELECT id FROM app_user WHERE id = ?`, [id]))) await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, 'p2055s ' + id.slice(-2), `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, school, id, JSON.stringify(roles)]);
}
async function session(school = IDS.schoolOak, admin = ADMIN) {
  dateSeq++; const date = `2027-06-${String(dateSeq).padStart(2, '0')}`;
  const c = await inj('POST', '/v1/sessions', admin, { schoolId: school, schoolDate: date, mode: 'STANDARD', policyRevision: 1 }, { school });
  assert.equal(c.statusCode, 201, c.body); const id = c.json().sessionId;
  const s = await inj('POST', `/v1/sessions/${id}/start`, admin, { expectedVersion: 1 }, { school }); assert.equal(s.statusCode, 200, s.body);
  return id as string;
}
let SID = '';
async function visit(sid: string) {
  const v = randomUUID();
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?, 'needs_resolution', 1)`, [v, IDS.tenant, IDS.schoolOak, sid, IDS.vehicleOak, IDS.familyOak]);
  return v;
}
async function newCase(o: { owner?: string | null; creator?: string; school?: string; sid?: string } = {}) {
  const c = await inj('POST', '/v1/exceptions', o.creator ?? CREATOR, { sessionId: o.sid ?? SID, type: 'custody_restriction', severity: 'high', reason: 'probe', ...(o.owner ? { ownerUserId: o.owner } : {}) }, { school: o.school });
  assert.equal(c.statusCode, 201, c.body); return c.json().exceptionId as string;
}
const ver = async (id: string) => Number((await db.get(`SELECT version FROM exception_case WHERE id = ?`, [id])).version);
async function propose(id: string, actor = PROP, school?: string) {
  const r = await inj('POST', `/v1/exceptions/${id}/resolution-proposals`, actor, { expectedVersion: await ver(id), proposedResolution: 'disassociate_false_observation' }, { school });
  assert.equal(r.statusCode, 201, r.body); return r.json().proposal.proposalId as string;
}
/** Approvals only apply to the two B1 types; if the case was flipped (see flip) restore the B1 type around the call (synthetic harness). */
const approve = async (id: string, pid: string, actor: string, extra: Record<string, unknown> = {}, o: { key?: string; school?: string } = {}) => {
  const t = (await db.get(`SELECT exception_type FROM exception_case WHERE id = ?`, [id])).exception_type;
  if (t === 'mismatched_tag_plate') await db.run(`UPDATE exception_case SET exception_type = 'custody_restriction' WHERE id = ?`, [id]);
  try { return await inj('POST', `/v1/exceptions/${id}/secondary-approvals`, actor, { expectedVersion: await ver(id), proposalId: pid, ...extra }, o); }
  finally { if (t === 'mismatched_tag_plate') await db.run(`UPDATE exception_case SET exception_type = 'mismatched_tag_plate' WHERE id = ?`, [id]); }
};
const assign = async (id: string, actor: string, owner: string, o: { key?: string; school?: string } = {}) =>
  inj('POST', `/v1/exceptions/${id}/owner`, actor, { expectedVersion: await ver(id), ownerUserId: owner, reason: 'probe reassign' }, o);
const mustAssign = async (id: string, actor: string, owner: string) => { const r = await assign(id, actor, owner); assert.equal(r.statusCode, 200, r.body); };
/** The two B1 types have no executable action this wave, so the gate is unreachable via API; flip the stored type (synthetic) to reach it. Digest does not include type. */
async function flip(id: string) { const v = await visit(SID); await db.run(`UPDATE exception_case SET exception_type = 'mismatched_tag_plate', visit_id = ?, secondary_reviewer_required = 1 WHERE id = ?`, [v, id]); }
const resolve = async (id: string, actor = RESOLVER) => inj('POST', `/v1/exceptions/${id}/resolve`, actor, { expectedVersion: await ver(id), resolution: 'disassociate_false_observation', reason: 'probe resolve' });
const approvalRows = (id: string) => cnt(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [id]);
const globals = async () => JSON.stringify([await cnt(`SELECT COUNT(*) AS c FROM audit_event`), await cnt(`SELECT COUNT(*) AS c FROM outbox_event`), await cnt(`SELECT COUNT(*) AS c FROM idempotency_record`), await cnt(`SELECT COUNT(*) AS c FROM exception_secondary_approval`)]);
const review = async (id: string) => (await inj('GET', `/v1/exceptions/${id}/secondary-review`, ADMIN, undefined, { key: null })).json();

before(async () => {
  db = DRIVER === 'sqljs' ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture }) : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
  await user(ADMIN, ['school_admin']);
  for (const u of [A, B, C, D, CREATOR, PROP, REV, RESOLVER]) await user(u, ['exception_operator']);
  await user(PICKUP, ['pickup_staff']); await user(CLASS, ['classroom_staff']); await user(GUARD, ['guardian']); await user(DEV, ['device_adapter']); await user(VERIF, ['enhanced_verifier']); await user(STAFF, ['classroom_staff']);
  await user(PINE_EXOP, ['exception_operator'], IDS.schoolPine); await user(PINE_PICKUP, ['pickup_staff'], IDS.schoolPine);
  await user(MULTI, ['exception_operator'], IDS.schoolOak); await user(MULTI, ['exception_operator'], IDS.schoolPine);
  await user(U('20'), ['school_admin'], IDS.schoolPine);
  app = await buildApp(db); await app.ready();
  SID = await session();
});
after(async () => { await app.close(); await db.close(); });

describe('item1 NEW-1 exact repro', { concurrency: 1 }, () => {
  it('owner A at proposal reassigns away, then approves => 403, nothing written; resolve refused', async () => {
    for (const reassigner of ['self(A)', 'ADMIN']) {
      const id = await newCase({ owner: A }); const pid = await propose(id);
      await mustAssign(id, reassigner === 'ADMIN' ? ADMIN : A, B);
      const g0 = await globals(); const v0 = await ver(id);
      const r = await approve(id, pid, A);
      const g1 = await globals();
      note(`1: reassigner=${reassigner}: A (owner at proposal) approves after reassign => ${rc(r)} msg="${r.json().message}"; approval rows=${await approvalRows(id)}; version ${v0}->${await ver(id)}; audit/outbox/idem/approval counts unchanged=${g0 === g1}`);
      assert.equal(r.statusCode, 403); assert.equal(r.json().code, 'SELF_APPROVAL_FORBIDDEN'); assert.equal(g0, g1); assert.equal(await approvalRows(id), 0);
      await flip(id); const res = await resolve(id);
      note(`1: reassigner=${reassigner}: independent RESOLVER resolve => ${rc(res)} state=${(await db.get(`SELECT state FROM exception_case WHERE id = ?`, [id])).state}`);
      assert.equal(res.statusCode, 409); assert.equal(res.json().code, 'SECONDARY_APPROVAL_REQUIRED');
    }
    // gate independently: forge a stored approval by A (as if written pre-fix) => resolve must not count it
    const id = await newCase({ owner: A }); const pid = await propose(id); await mustAssign(id, A, B);
    const p = await db.get(`SELECT revision, evidence_revision, proposal_digest, proposed_resolution FROM exception_resolution_proposal WHERE id = ?`, [pid]);
    await db.run(`INSERT INTO exception_secondary_approval (id, tenant_id, school_id, exception_id, reviewer_user_id, reviewer_role, proposer_user_id, proposed_resolution, evidence_revision, proposal_digest, valid, approved_at, audit_id, proposal_id, proposal_revision) VALUES (?, ?, ?, ?, ?, 'exception_operator', ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      [randomUUID(), IDS.tenant, IDS.schoolOak, id, A, PROP, p.proposed_resolution, p.evidence_revision, p.proposal_digest, new Date().toISOString(), randomUUID(), pid, Number(p.revision)]);
    await flip(id); const res = await resolve(id); const rv = await review(id);
    note(`1: forged pre-fix-style approval row by past owner A => resolve ${rc(res)}; secondary-review reviewerStillEligible=${JSON.stringify(rv.approvals?.map((x: any) => x.reviewerStillEligible))} authorizesResolution=${rv.authorizesResolution}`);
    assert.equal(res.json().code, 'SECONDARY_APPROVAL_INVALID');
  });
});

describe('item2 Backend edge cases 1-7', { concurrency: 1 }, () => {
  it('EC1-EC7', async () => {
    // EC1: owner at proposal time reassigns before approving
    { const id = await newCase({ owner: A }); const pid = await propose(id); await mustAssign(id, A, C); const r = await approve(id, pid, A); note(`EC1: owner-at-proposal reassigns then approves => ${rc(r)}`); assert.equal(r.json().code, 'SELF_APPROVAL_FORBIDDEN'); }
    // EC2: approve, later become owner, ownership moves away => SECONDARY_APPROVAL_INVALID; fresh approval required
    { const id = await newCase({ owner: A }); const pid = await propose(id); const ap = await approve(id, pid, REV); assert.equal(ap.statusCode, 201, ap.body);
      await mustAssign(id, ADMIN, REV); await mustAssign(id, REV, C);
      const rv = await review(id); await flip(id); const r1 = await resolve(id);
      const again = await approve(id, pid, REV); const d = await approve(id, pid, D); const r2 = await resolve(id);
      note(`EC2: REV approves, becomes owner, moves to C => resolve ${rc(r1)}; review reviewerStillEligible(REV)=${rv.approvals?.find((x: any) => x.reviewerUserId === REV)?.reviewerStillEligible}; REV re-approve => ${rc(again)}; fresh approval by D => ${rc(d)}; resolve => ${rc(r2)}`);
      assert.equal(r1.json().code, 'SECONDARY_APPROVAL_INVALID'); assert.equal(again.json().code, 'SELF_APPROVAL_FORBIDDEN'); assert.equal(d.statusCode, 201); assert.equal(r2.statusCode, 200, r2.body); }
    // EC3 / EC6: owned only before proposal (reassigned before any proposal) => allowed
    { const id = await newCase({ owner: A }); await mustAssign(id, A, B); const pid = await propose(id); const r = await approve(id, pid, A); await flip(id); const res = await resolve(id);
      note(`EC3/EC6: A owned only before proposal => approve ${rc(r)}; resolve ${rc(res)}`); assert.equal(r.statusCode, 201); assert.equal(res.statusCode, 200, res.body); }
    // EC4: new proposal resets window; current owner always forbidden
    { const id = await newCase({ owner: A }); const p1 = await propose(id); await mustAssign(id, A, B);
      const a1 = await approve(id, p1, A); const p2 = await propose(id); const stale = await approve(id, p1, D); const a2 = await approve(id, p2, A); const b2 = await approve(id, p2, B);
      note(`EC4: A on P1 after reassign => ${rc(a1)}; D on superseded P1 => ${rc(stale)}; A on new P2 => ${rc(a2)}; current owner B on P2 => ${rc(b2)}`);
      assert.equal(a1.json().code, 'SELF_APPROVAL_FORBIDDEN'); assert.equal(a2.statusCode, 201); assert.equal(b2.json().code, 'SELF_APPROVAL_FORBIDDEN'); }
    // EC5: legacy create-time owner without assignment audit; and rows without state_version use timestamps (tie counts against)
    { const id = await newCase({ owner: A }); const pid = await propose(id); const r = await approve(id, pid, A);
      note(`EC5a: create-time owner A, no assignment audit => ${rc(r)}`); assert.equal(r.json().code, 'SELF_APPROVAL_FORBIDDEN'); }
    for (const [label, delta, expectRefused] of [['after', +5000, true], ['tie', 0, true], ['before', -60000, false]] as const) {
      const id = await newCase({ owner: A }); const pid = await propose(id); await mustAssign(id, A, B);
      const pc = await db.get(`SELECT created_at FROM exception_resolution_proposal WHERE id = ?`, [pid]);
      const pt = new Date(pc.created_at instanceof Date ? pc.created_at : String(pc.created_at)).getTime();
      await db.run(`UPDATE audit_event SET state_version = NULL, recorded_at = ? WHERE entity_id = ? AND action = 'exception_owner_assign'`, [new Date(pt + delta).toISOString(), id]);
      const r = await approve(id, pid, A);
      note(`EC5b: legacy (state_version NULL) A->B recorded ${label} proposal => A approve ${rc(r)}`);
      assert.equal(r.statusCode === 403, expectRefused);
    }
    // EC7: a past owner acting as resolver is not restricted
    { const id = await newCase({ owner: A }); const pid = await propose(id); await mustAssign(id, A, B); const ap = await approve(id, pid, REV); await flip(id); const res = await resolve(id, A);
      note(`EC7: past owner A resolves with REV approval => ${rc(res)} (approve ${rc(ap)})`); assert.equal(res.statusCode, 200, res.body); }
  });
});

describe('item3 own edge cases', { concurrency: 1 }, () => {
  it('(a) owner leaves before proposal; new proposal after => former owner allowed (policy: at/after proposal only)', async () => {
    const id = await newCase({ owner: A }); const p1 = await propose(id);
    await mustAssign(id, A, B); // A leaves after P1
    const onP1 = await approve(id, p1, A);
    const p2 = await propose(id); // new proposal after A left
    const onP2 = await approve(id, p2, A);
    note(`3a: A left after P1 => A on P1 ${rc(onP1)}; new P2 created after A left => A on P2 ${rc(onP2)}`);
    assert.equal(onP1.statusCode, 403); assert.equal(onP2.statusCode, 201);
  });
  it('(b) bounce A->B->A->B across proposals', async () => {
    const id = await newCase({ owner: A }); const p1 = await propose(id);
    await mustAssign(id, ADMIN, B); await mustAssign(id, ADMIN, A); await mustAssign(id, ADMIN, B);
    const a = await approve(id, p1, A), b = await approve(id, p1, B), c = await approve(id, p1, C);
    const p2 = await propose(id); // B owner at P2
    const a2 = await approve(id, p2, A), b2 = await approve(id, p2, B);
    await mustAssign(id, ADMIN, A); await mustAssign(id, ADMIN, B); // A owns again after P2 (after approving)
    await flip(id); const r1 = await resolve(id);
    const c2 = await approve(id, p2, C); const r2 = await resolve(id);
    note(`3b: P1: A ${rc(a)} B ${rc(b)} C ${rc(c)}; P2 (B owner at creation): A ${rc(a2)} B ${rc(b2)}; then B->A->B; resolve with only A's P2 approval ${rc(r1)}; C approves P2 ${rc(c2)}; resolve ${rc(r2)}`);
    assert.equal(a.statusCode, 403); assert.equal(b.statusCode, 403); assert.equal(c.statusCode, 201); assert.equal(a2.statusCode, 201); assert.equal(b2.statusCode, 403);
    assert.equal(r1.json().code, 'SECONDARY_APPROVAL_INVALID'); assert.equal(r2.statusCode, 200, r2.body);
  });
  it('(c) approval before becoming owner, then gives up ownership => does not count', async () => {
    const id = await newCase({ owner: A }); const pid = await propose(id); const ap = await approve(id, pid, C); assert.equal(ap.statusCode, 201);
    await mustAssign(id, ADMIN, C); await mustAssign(id, C, A); // C becomes owner then gives it up
    await flip(id); const r = await resolve(id); const valid = await cnt(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ? AND valid = 1`, [id]);
    note(`3c: C approved, became owner, gave up => resolve ${rc(r)}; stored valid rows=${valid} (not invalidated; excluded at gate)`);
    assert.equal(r.json().code, 'SECONDARY_APPROVAL_INVALID');
  });
  it('(d) owner history source: client fields, idempotency replays, cross-school', async () => {
    const id = await newCase({ owner: A }); const pid = await propose(id); await mustAssign(id, A, B);
    const spoof = [] as string[];
    for (const extra of [{ ownerHistory: [] }, { pastOwners: [] }, { ownerUserId: C }, { owner: C }, { previousOwnerUserId: null }]) spoof.push(`${Object.keys(extra)[0]}=${rc(await approve(id, pid, A, extra))}`);
    const ownerExtra = await inj('POST', `/v1/exceptions/${id}/owner`, ADMIN, { expectedVersion: await ver(id), ownerUserId: C, reason: 'x', previousOwnerUserId: null }, {});
    note(`3d: approval body spoof keys by past owner A: ${spoof.join(' ')}; owner route extra previousOwnerUserId => ${rc(ownerExtra)}`);
    for (const s of spoof) assert.ok(/=4\d\d\//.test(s), s);
    // replay: C approves with key K (not owner); ADMIN makes C owner; replay K => stored response, no new row; gate excludes C
    const id2 = await newCase({ owner: A }); const p2 = await propose(id2); const K = randomUUID();
    const first = await approve(id2, p2, C, {}, { key: K }); const rows1 = await approvalRows(id2);
    const ownKey = randomUUID(); const own = await inj('POST', `/v1/exceptions/${id2}/owner`, ADMIN, { expectedVersion: await ver(id2), ownerUserId: C, reason: 'x' }, { key: ownKey });
    const ownBody = { expectedVersion: Number(own.json().exception.version) - 1, ownerUserId: C, reason: 'x' };
    const audits0 = await cnt(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ? AND action = 'exception_owner_assign'`, [id2]);
    const ownReplay = await inj('POST', `/v1/exceptions/${id2}/owner`, ADMIN, ownBody, { key: ownKey });
    const audits1 = await cnt(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ? AND action = 'exception_owner_assign'`, [id2]);
    const replay = await inj('POST', `/v1/exceptions/${id2}/secondary-approvals`, C, { expectedVersion: Number(first.json().exception?.version ?? 3) - 1, proposalId: p2 }, { key: K });
    const rows2 = await approvalRows(id2);
    await mustAssign(id2, C, A); await flip(id2); const gate = await resolve(id2);
    const fresh = await approve(id2, p2, C);
    note(`3d: replay: C approve(K) ${rc(first)} rows=${rows1}; owner->C ${rc(own)}; owner-assign same-key replay ${rc(ownReplay)} owner audits ${audits0}->${audits1}; approval K replay ${rc(replay)} rows=${rows2}; after C gives up => resolve ${rc(gate)}; fresh approval by C (new key) ${rc(fresh)}`);
    assert.equal(rows2, rows1); assert.equal(audits1, audits0); assert.equal(gate.json().code, 'SECONDARY_APPROVAL_INVALID'); assert.equal(fresh.statusCode, 403);
    // cross-school: MULTI owns/approves churn on a Pine case; does not affect an Oak case
    const psid = await session(IDS.schoolPine, U('20'));
    const pineCase = await newCase({ owner: MULTI, creator: PINE_EXOP, school: IDS.schoolPine, sid: psid });
    const pa = await inj('POST', `/v1/exceptions/${pineCase}/owner`, U('20'), { expectedVersion: 1, ownerUserId: PINE_EXOP, reason: 'x' }, { school: IDS.schoolPine });
    const pb = await inj('POST', `/v1/exceptions/${pineCase}/owner`, U('20'), { expectedVersion: 2, ownerUserId: MULTI, reason: 'x' }, { school: IDS.schoolPine });
    const oak = await newCase({ owner: A }); const op = await propose(oak);
    // forged audit row in Pine scope pointing at the Oak case id
    await db.run(`INSERT INTO audit_event (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, reason, state_version, outcome, before_state, after_state, recorded_at) VALUES (?, ?, ?, ?, 'exception_owner_assign', 'exception_case', ?, 'forged', 99, 'success', ?, ?, ?)`,
      [randomUUID(), IDS.tenant, IDS.schoolPine, U('20'), oak, A, D, new Date().toISOString()]);
    const m = await approve(oak, op, MULTI); const dd = await approve(oak, op, D);
    const crossAssign = await inj('POST', `/v1/exceptions/${oak}/owner`, PINE_EXOP, { expectedVersion: await ver(oak), ownerUserId: PINE_EXOP, reason: 'x' }, { school: IDS.schoolPine });
    note(`3d: cross-school: Pine case churn MULTI ${rc(pa)}/${rc(pb)}; MULTI approves Oak case => ${rc(m)}; forged Pine-scoped owner audit naming D on Oak case => D approves ${rc(dd)}; Pine exop owner-assign on Oak case => ${rc(crossAssign)}`);
    assert.equal(m.statusCode, 201); assert.equal(dd.statusCode, 201); assert.equal(crossAssign.statusCode, 404);
  });
  it('(e) concurrency: owner change vs approval', async () => {
    // in-tx race: ADMIN makes C owner between C's pre-check and the approval write transaction
    const race = async (newOwner: string) => {
      const id = await newCase({ owner: A }); const pid = await propose(id); const v = await ver(id);
      const orig = db.transaction.bind(db); let fired = false; let ownerRes: any = null;
      db.transaction = async (fn: any) => {
        if (!fired && /approveExceptionSecondary/.test(new Error().stack ?? '')) { fired = true; db.transaction = orig; ownerRes = await inj('POST', `/v1/exceptions/${id}/owner`, ADMIN, { expectedVersion: v, ownerUserId: newOwner, reason: 'race' }); }
        return orig(fn);
      };
      let r: any; try { r = await inj('POST', `/v1/exceptions/${id}/secondary-approvals`, C, { expectedVersion: v, proposalId: pid }); } finally { db.transaction = orig; }
      return { fired, owner: rc(ownerRes), r: rc(r), rows: await approvalRows(id), ownerNow: (await db.get(`SELECT owner_user_id FROM exception_case WHERE id = ?`, [id])).owner_user_id };
    };
    const x = await race(C); const y = await race(D);
    note(`3e: in-tx race C made owner mid-approval: fired=${x.fired} owner=${x.owner} approval=${x.r} rows=${x.rows}; D made owner mid-approval: owner=${y.owner} approval=${y.r} rows=${y.rows}`);
    assert.ok(x.fired); assert.equal(x.r, '403/SELF_APPROVAL_FORBIDDEN'); assert.equal(x.rows, 0);
    // NEW-2 detail: stale expectedVersion accepted when exactly one other write bumped the version (post-state compare only)
    {
      const id = await newCase({ owner: A }); const pid = await propose(id); const v = await ver(id);
      await mustAssign(id, ADMIN, D); // version v -> v+1 by someone else
      const stale = await inj('POST', `/v1/exceptions/${id}/secondary-approvals`, C, { expectedVersion: v, proposalId: pid });
      const stale2 = await inj('POST', `/v1/exceptions/${id}/secondary-approvals`, REV, { expectedVersion: v, proposalId: pid });
      const svs = (await db.all(`SELECT action, state_version FROM audit_event WHERE entity_id = ? ORDER BY recorded_at, id`, [id])).map((r: any) => `${r.action}@${r.state_version}`);
      note(`3e: control (sequential, no race) stale write: owner->D bumps v${v}->v${v + 1}; approval by C with expectedVersion=v${v} => ${rc(stale)}; second approval by REV with same stale v${v} => ${rc(stale2)}; case version now ${await ver(id)}; audit state_versions=${svs.join(',')}`);
      const id2 = await newCase({ owner: A }); const v2 = await ver(id2); await mustAssign(id2, ADMIN, D);
      const sp = await inj('POST', `/v1/exceptions/${id2}/resolution-proposals`, PROP, { expectedVersion: v2, proposedResolution: 'disassociate_false_observation' });
      const sv2 = (await db.all(`SELECT action, state_version FROM audit_event WHERE entity_id = ? ORDER BY recorded_at, id`, [id2])).map((r: any) => `${r.action}@${r.state_version}`);
      const p2 = sp.statusCode === 201 ? sp.json().proposal.proposalId : null;
      const dApprove = p2 ? await approve(id2, p2, D) : null; const aApprove = p2 ? await approve(id2, p2, A) : null;
      note(`3e: control (sequential) proposal with stale expectedVersion after owner A->D => ${rc(sp)}; audit state_versions=${sv2.join(',')} ; separation: D (owner at tie) approve ${dApprove ? rc(dApprove) : 'n/a'}, A (prior owner) approve ${aApprove ? rc(aApprove) : 'n/a'}`);
      if (dApprove) assert.equal(dApprove.statusCode, 403);
    }
    // NEW-2: TOCTOU window between the pre-check and the write transaction (approval and proposal)
    const raceGeneric = async (fnRe: RegExp, during: (id: string, v: number) => Promise<any>, run: (id: string, v: number) => Promise<any>, setup: () => Promise<string>) => {
      const id = await setup(); const v = await ver(id);
      const orig = db.transaction.bind(db); let fired = false; let mid: any = null;
      db.transaction = async (fn: any) => { if (!fired && fnRe.test(new Error().stack ?? '')) { fired = true; db.transaction = orig; mid = await during(id, v); } return orig(fn); };
      let r: any; try { r = await run(id, v); } finally { db.transaction = orig; }
      const svs = (await db.all(`SELECT action, state_version FROM audit_event WHERE entity_id = ? ORDER BY state_version, recorded_at, id`, [id])).map((x: any) => `${x.action.replace('exception_', '')}@${x.state_version}`);
      return { id, v, fired, mid: rc(mid), r: rc(r), version: await ver(id), svs };
    };
    const ownerMid = (owner: string) => (id: string, v: number) => inj('POST', `/v1/exceptions/${id}/owner`, ADMIN, { expectedVersion: v, ownerUserId: owner, reason: 'race' });
    const ap = await raceGeneric(/approveExceptionSecondary/, ownerMid(D), async (id, v) => inj('POST', `/v1/exceptions/${id}/secondary-approvals`, C, { expectedVersion: v, proposalId: (await db.get(`SELECT id FROM exception_resolution_proposal WHERE exception_id = ? AND superseded_at IS NULL`, [id])).id }), async () => { const id = await newCase({ owner: A }); await propose(id); return id; });
    note(`3e: NEW-2 approval TOCTOU: pre-check at v${ap.v} passes, owner A->D commits (v${ap.v}->v${ap.v + 1}) => ${ap.mid}; approval with expectedVersion=v${ap.v} => ${ap.r}; case version after=${ap.version} (approval bump lost); audit state_versions=${ap.svs.join(',')}`);
    const pr = await raceGeneric(/proposeExceptionResolution/, ownerMid(D), (id, v) => inj('POST', `/v1/exceptions/${id}/resolution-proposals`, PROP, { expectedVersion: v, proposedResolution: 'disassociate_false_observation' }), () => newCase({ owner: A }));
    const prPid = (await db.get(`SELECT id FROM exception_resolution_proposal WHERE exception_id = ? AND superseded_at IS NULL`, [pr.id]))?.id;
    const aOnTie = prPid ? await approve(pr.id, prPid, A) : null; const dOnTie = prPid ? await approve(pr.id, prPid, D) : null;
    note(`3e: NEW-2 proposal TOCTOU: owner A->D commits mid-proposal => ${pr.mid}; proposal with expectedVersion=v${pr.v} => ${pr.r}; case version after=${pr.version}; audit state_versions=${pr.svs.join(',')}; separation on the tie is conservative: A (owner before, assign really preceded proposal) approve ${aOnTie ? rc(aOnTie) : 'n/a'}, D approve ${dOnTie ? rc(dOnTie) : 'n/a'}`);
    const rs = await raceGeneric(/resolveException/, ownerMid(D), (id, v) => inj('POST', `/v1/exceptions/${id}/resolve`, RESOLVER, { expectedVersion: v, resolution: 'disassociate_false_observation', reason: 'x' }), async () => { const id = await newCase({ owner: A }); const pid = await propose(id); await approve(id, pid, REV); await flip(id); return id; });
    const asg = await raceGeneric(/assignExceptionOwner/, (id, v) => inj('POST', `/v1/exceptions/${id}/resolution-proposals`, PROP, { expectedVersion: v, proposedResolution: 'disassociate_false_observation' }), (id, v) => inj('POST', `/v1/exceptions/${id}/owner`, ADMIN, { expectedVersion: v, ownerUserId: B, reason: 'x' }), () => newCase({ owner: A }));
    note(`3e: NEW-2 controls with in-tx version re-check: resolve vs owner change => mid ${rs.mid}, resolve ${rs.r}; owner-assign vs proposal => mid ${asg.mid}, assign ${asg.r}`);
    if (aOnTie) assert.equal(aOnTie.statusCode, 403); if (dOnTie) assert.equal(dOnTie.statusCode, 403);
    // parallel: approval by C and owner->C at the same expectedVersion, 10 rounds; invariant: never (C approval counted) while C owned at/after proposal
    const outs: string[] = []; let violations = 0;
    for (let i = 0; i < 10; i++) {
      const id = await newCase({ owner: A }); const pid = await propose(id); const v = await ver(id);
      const [ap, ow] = await Promise.all([
        inj('POST', `/v1/exceptions/${id}/secondary-approvals`, C, { expectedVersion: v, proposalId: pid }),
        inj('POST', `/v1/exceptions/${id}/owner`, ADMIN, { expectedVersion: v, ownerUserId: C, reason: 'par' }),
      ]);
      outs.push(`${rc(ap)}|${rc(ow)}`);
      await flip(id); const res = await resolve(id);
      const owned = await cnt(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ? AND action = 'exception_owner_assign' AND after_state = ?`, [id, C]);
      if (owned > 0 && res.statusCode === 200) violations++;
    }
    note(`3e: parallel approve(C)|owner->C x10: ${[...new Set(outs)].map((o) => `${o}x${outs.filter((z) => z === o).length}`).join(' ')}; resolves counting a C approval while C owned=${violations}`);
    assert.equal(violations, 0);
  });
  it('(f) original separation rules', async () => {
    const id = await newCase({ owner: A }); const pid = await propose(id);
    const prop = await approve(id, pid, PROP), cre = await approve(id, pid, CREATOR), own = await approve(id, pid, A);
    const bg1 = await approve(id, pid, D, { breakGlass: true }), bg2 = await approve(id, pid, D, { emergencyOverride: true });
    const srv = await approve(id, pid, D, { evidenceRevision: 'r1:x' }), srv2 = await approve(id, pid, D, { proposedResolution: 'x' });
    const ok = await approve(id, pid, REV); await flip(id);
    const selfRes = await resolve(id, REV);
    const bgr = await inj('POST', `/v1/exceptions/${id}/resolve`, RESOLVER, { expectedVersion: await ver(id), resolution: 'disassociate_false_observation', reason: 'x', breakGlass: true });
    // invalidation on proposal change
    const id2 = await newCase({ owner: A }); const p1 = await propose(id2); const a1 = await approve(id2, p1, REV); const p2 = await propose(id2);
    const inv = await cnt(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ? AND valid = 1`, [id2]);
    await flip(id2); const stale = await resolve(id2);
    note(`3f: proposer ${rc(prop)} creator ${rc(cre)} owner ${rc(own)} breakGlass ${rc(bg1)} emergencyOverride ${rc(bg2)} evidenceRevision ${rc(srv)} proposedResolution ${rc(srv2)} independent ${rc(ok)}; approver-as-resolver ${rc(selfRes)}; resolve+breakGlass ${rc(bgr)}; approval ${rc(a1)} then new proposal => valid rows ${inv}, resolve ${rc(stale)}`);
    for (const r of [prop, cre, own]) assert.equal(r.json().code, 'SELF_APPROVAL_FORBIDDEN');
    assert.equal(bg1.json().code, 'BREAK_GLASS_FORBIDDEN'); assert.equal(selfRes.json().code, 'RESOLVER_IS_APPROVER'); assert.equal(inv, 0); assert.match(stale.json().code, /SECONDARY_APPROVAL_(STALE|REQUIRED)/);
  });
});

// ================== item 4: P2-050b E1 ==================
async function dismissal(sid: string, student: string, state = 'ready_for_pickup') {
  const id = randomUUID();
  await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sid, student]);
  await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, NULL, ?, 1)`, [id, IDS.tenant, IDS.schoolOak, sid, student, state]);
  return id;
}
const hold = (dis: string, body: Record<string, unknown>, actor = PICKUP, o: { school?: string } = {}) => inj('POST', `/v1/dismissals/${dis}/hold`, actor, { expectedVersion: 1, ...body }, o);
const retain = (dis: string, body: Record<string, unknown>, actor = PICKUP) => inj('POST', `/v1/dismissals/${dis}/retain`, actor, { expectedVersion: 1, reason: RSENT, responsibleStaffId: STAFF, safeDisposition: SAFE, ...body });
const readAll = async (sid: string, actor: string, school = IDS.schoolOak) => {
  const list = await inj('GET', `/v1/dismissals?sessionId=${sid}`, actor, undefined, { key: null, school });
  const snap = await inj('GET', `/v1/sessions/${sid}/snapshot`, actor, undefined, { key: null, school });
  const sse = await inj('GET', `/v1/sessions/${sid}/events?maxDurationMs=100&pollMs=50`, actor, undefined, { key: null, school });
  const s = (r: any) => `${r.statusCode}${r.statusCode === 200 ? (r.body.includes(SENT) || r.body.includes(RSENT) ? '+REASON' : '-noReason') + (r.body.includes(RESTRICT) ? '+RESTRICT' : '') : '/' + (() => { try { return r.json().code; } catch { return '?'; } })()}`;
  return `list=${s(list)} snap=${s(snap)} sse=${s(sse)}`;
};

describe('item4 E1 P2-050b', { concurrency: 1 }, () => {
  it('custody keys on hold and retain', async () => {
    const sid = await session(); const out: string[] = [];
    for (const k of ['restrictionDetail', 'custodyNarrative', 'custodyText', 'custodyDetail', 'narrative']) {
      const d1 = await dismissal(sid, IDS.studentAlice); const g0 = await globals();
      const h = await hold(d1, { reason: 'ok', [k]: 'CUSTODY-KEY-SENTINEL' });
      const d2 = await dismissal(sid, IDS.studentBob);
      const r = await retain(d2, { [k]: 'CUSTODY-KEY-SENTINEL' });
      const like = '%CUSTODY-KEY-SENTINEL%';
      const stored = [(await db.all(`SELECT response_body FROM idempotency_record`)).filter((x: any) => JSON.stringify(x.response_body ?? '').includes('CUSTODY-KEY-SENTINEL')).length, await cnt(`SELECT COUNT(*) AS c FROM audit_event WHERE reason LIKE ?`, [like]),
        (await db.all(`SELECT * FROM outbox_event`)).filter((x: any) => JSON.stringify(x).includes('CUSTODY-KEY-SENTINEL')).length, await cnt(`SELECT COUNT(*) AS c FROM student_dismissal WHERE hold_reason LIKE ? OR retain_safe_disposition LIKE ?`, [like, like])];
      const echoed = h.body.includes('CUSTODY-KEY-SENTINEL') || r.body.includes('CUSTODY-KEY-SENTINEL');
      out.push(`${k}: hold=${rc(h)} retain=${rc(r)} stored(idem,audit,outbox,row)=${stored.join(',')} echoed=${echoed}`);
    }
    note(`4a: custody keys: ${out.join(' | ')}`);
  });
  it('who can read reasons on list / snapshot / SSE; restriction_detail; cross-school', async () => {
    const sid = await session();
    const dh = await dismissal(sid, IDS.studentAlice); const h = await hold(dh, { reason: SENT, responsibleStaffId: STAFF }); assert.equal(h.statusCode, 200, h.body);
    const dr = await dismissal(sid, IDS.studentBob); const r = await retain(dr, {}); assert.equal(r.statusCode, 200, r.body);
    // restriction sentinel on a custody case for the same session/student
    const cid = await newCase({ owner: A, sid }); await db.run(`UPDATE exception_case SET restriction_detail = ?, student_id = ?, dismissal_id = ? WHERE id = ?`, [RESTRICT, IDS.studentAlice, dh, cid]);
    const readers: Record<string, [string, string?]> = {
      school_admin: [ADMIN], userOakRcc: [IDS.userOakRcc], pickup_staff: [PICKUP], classroom_staff_unassigned: [CLASS], enhanced_verifier: [VERIF], exception_operator: [A],
      guardian_synthetic: [GUARD], guardian_seed_Avery: [IDS.userOakGuardianAvery], device_adapter: [DEV], cover_pickup_only: [IDS.userOakExceptionCover],
      pine_exop_pineHeader: [PINE_EXOP, IDS.schoolPine], pine_exop_oakHeader: [PINE_EXOP, IDS.schoolOak], pine_guardian_pineHeader: [IDS.userPineGuardian, IDS.schoolPine],
    };
    const out: string[] = [];
    for (const [n, [a, s]] of Object.entries(readers)) out.push(`${n}: ${await readAll(sid, a, s)}`);
    for (const o of out) note(`4b: ${o}`);
    // compare with the pre-P2-050b read path for the same reason text: audit events
    const ae: string[] = [];
    for (const [n, a] of Object.entries({ school_admin: ADMIN, userOakRcc: IDS.userOakRcc, exception_operator: A, pickup_staff: PICKUP, classroom_staff: CLASS, guardian: GUARD, device_adapter: DEV })) {
      const x = await inj('GET', `/v1/audit-events?entityType=student_dismissal&entityId=${dh}`, a, undefined, { key: null });
      ae.push(`${n}=${x.statusCode}${x.statusCode === 200 ? (x.body.includes(SENT) ? '+REASON' : '-noReason') : ''}`);
    }
    note(`4b: pre-existing reader of the same reason text (GET /v1/audit-events, entity=dismissal): ${ae.join(' ')}`);
    const parent = await inj('GET', '/v1/parent/today', IDS.userOakGuardianAvery, undefined, { key: null });
    note(`4b: guardian Parent Today => ${parent.statusCode} containsReason=${parent.body.includes(SENT) || parent.body.includes(RSENT)} containsRestrict=${parent.body.includes(RESTRICT)}`);
    const g = out.find((o) => o.startsWith('guardian_synthetic'))!;
    note(`4b: VERDICT guardian list exposes reason=${/list=200\+REASON/.test(g)}; any surface leaks restriction_detail=${out.some((o) => o.includes('+RESTRICT'))}`);
    assert.ok(!out.some((o) => o.includes('+RESTRICT')));
    assert.ok(out.find((o) => o.startsWith('pine_exop_pineHeader'))!.includes('list=404'));
  });
  it('no length cap: ~1 MB reason; storage, response, SSE', async () => {
    const sid = await session(); const big = 'R'.repeat(1_000_000);
    const dis = await dismissal(sid, IDS.studentAlice);
    const t0 = Date.now(); const h = await hold(dis, { reason: big }); const tHold = Date.now() - t0;
    const len = async (sql: string, p: unknown[]) => Number((await db.get(sql, p))?.n ?? 0);
    const rowLen = await len(`SELECT LENGTH(hold_reason) AS n FROM student_dismissal WHERE id = ?`, [dis]);
    const auditLen = await len(`SELECT LENGTH(reason) AS n FROM audit_event WHERE entity_id = ? AND action = 'hold_dismissal'`, [dis]);
    const idemLen = Math.max(0, ...(await db.all(`SELECT response_body FROM idempotency_record WHERE target = ?`, [dis])).map((x: any) => (typeof x.response_body === 'string' ? x.response_body : JSON.stringify(x.response_body)).length));
    const outboxLen = Math.max(0, ...(await db.all(`SELECT * FROM outbox_event WHERE aggregate_id = ?`, [dis])).map((x: any) => JSON.stringify(x).length));
    const t1 = Date.now(); const list = await inj('GET', `/v1/dismissals?sessionId=${sid}`, ADMIN, undefined, { key: null }); const tList = Date.now() - t1;
    const t2 = Date.now(); const snap = await inj('GET', `/v1/sessions/${sid}/snapshot`, ADMIN, undefined, { key: null }); const tSnap = Date.now() - t2;
    const t3 = Date.now(); const sse = await inj('GET', `/v1/sessions/${sid}/events?maxDurationMs=600&pollMs=50&heartbeatMs=100`, ADMIN, undefined, { key: null }); const tSse = Date.now() - t3;
    const snapEvents = (sse.body.match(/event: snapshot/g) ?? []).length;
    note(`4c: 1,000,000-char hold reason => ${rc(h)} in ${tHold}ms; response ${h.body.length}B; stored hold_reason=${rowLen} audit.reason=${auditLen} idempotency response_body=${idemLen} outbox row JSON (max for this dismissal)=${outboxLen}`);
    note(`4c: GET /v1/dismissals ${list.statusCode} ${list.body.length}B ${tList}ms; snapshot ${snap.statusCode} ${snap.body.length}B ${tSnap}ms; SSE 600ms window ${sse.statusCode} ${sse.body.length}B ${tSse}ms snapshotEvents=${snapEvents} (no state change: re-sent only on etag change)`);
    // 5 held rows ~1 MB each in one session: snapshot fan-out
    for (const st of [IDS.studentBob, IDS.studentCarol, IDS.studentJordan, IDS.studentRiley]) { const d = await dismissal(sid, st); const x = await hold(d, { reason: big }); assert.equal(x.statusCode, 200); }
    const t4 = Date.now(); const snap5 = await inj('GET', `/v1/sessions/${sid}/snapshot`, PICKUP, undefined, { key: null }); const t5 = Date.now() - t4;
    const t6 = Date.now(); const sse5 = await inj('GET', `/v1/sessions/${sid}/events?maxDurationMs=300&pollMs=50`, PICKUP, undefined, { key: null }); const t7 = Date.now() - t6;
    note(`4c: 5 held rows x 1,000,000 chars: snapshot ${snap5.statusCode} ${snap5.body.length}B ${t5}ms; SSE ${sse5.statusCode} ${sse5.body.length}B ${t7}ms (per connected client, per change)`);
    // just over the transport limit
    const over = await hold(await dismissal(sid, IDS.studentAlice), { reason: 'R'.repeat(1_048_576) });
    const retBig = await retain(await dismissal(sid, IDS.studentBob), { reason: 'x', safeDisposition: big });
    note(`4c: 1,048,576-char reason (body > Fastify 1 MiB default) => ${rc(over)}; retain with 1,000,000-char safeDisposition => ${rc(retBig)}`);
    const alive = await inj('GET', `/v1/me`, ADMIN, undefined, { key: null });
    note(`4c: server still responsive after large writes: /v1/me ${alive.statusCode}`);
    assert.equal(alive.statusCode, 200);
  });
});

describe('item5 migration 0015', () => {
  it('static scan and apply twice on populated PGlite', async () => {
    const sql = fs.readFileSync(`${R}/../../database/migrations/0015_p2_050b_dismissal_hold_detail.sql`, 'utf8');
    const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    const bad = code.match(/\b(DROP|DELETE|UPDATE|TRUNCATE|RENAME|ALTER\s+COLUMN|NOT\s+NULL|DEFAULT|SET\s+DATA\s+TYPE)\b/gi) ?? [];
    note(`mig: 0015 statements=${(code.match(/ALTER TABLE/g) ?? []).length} ADD COLUMN IF NOT EXISTS=${(code.match(/ADD COLUMN IF NOT EXISTS/g) ?? []).length} forbidden keywords=${JSON.stringify(bad)}`);
    assert.deepEqual(bad, []);
    if (DRIVER !== 'pglite') { note('mig: sqljs uses schema.sqlite.sql + sqlite-additive-columns (no migration runner); apply-twice covered on PGlite'); return; }
    const sid = await session(); const d = await dismissal(sid, IDS.studentAlice); await hold(d, { reason: 'mig-check', responsibleStaffId: STAFF });
    const snapRows = async () => JSON.stringify(await db.all(`SELECT id, state, version, hold_disposition, hold_reason, held_responsible_staff_id, retain_safe_disposition, retain_responsible_staff_id FROM student_dismissal ORDER BY id`));
    const counts = async () => JSON.stringify(await Promise.all(['student_dismissal', 'exception_case', 'audit_event', 'membership'].map((t) => cnt(`SELECT COUNT(*) AS c FROM ${t}`))));
    const b = [await snapRows(), await counts()];
    await db.exec(sql); await db.exec(sql);
    const a = [await snapRows(), await counts()];
    note(`mig: 0015 applied 2 more times on populated PGlite: rows unchanged=${a[0] === b[0]} counts ${b[1]} -> ${a[1]}`);
    assert.deepEqual(a, b);
  });
});

describe('item7 roles/seed', { concurrency: 1 }, () => {
  it('userOakRcc and cover user', async () => {
    const me = await inj('GET', '/v1/me', IDS.userOakRcc, undefined, { key: null }); const cv = await inj('GET', '/v1/me', IDS.userOakExceptionCover, undefined, { key: null });
    note(`7: userOakRcc roles=${JSON.stringify(me.json().memberships.map((m: any) => m.roles))}; cover roles=${JSON.stringify(cv.json().memberships.map((m: any) => m.roles))}`);
    assert.deepEqual(me.json().memberships.map((m: any) => m.roles), [['rcc_operator', 'pickup_staff']]); assert.deepEqual(cv.json().memberships.map((m: any) => m.roles), [['pickup_staff']]);
    const id = await newCase({ owner: A }); const pid = await propose(id);
    const rccApprove = await approve(id, pid, IDS.userOakRcc); const rccAssign = await assign(id, IDS.userOakRcc, IDS.userOakRcc);
    note(`7: userOakRcc approve ${rc(rccApprove)} owner-assign ${rc(rccAssign)}`); assert.equal(rccApprove.statusCode, 403); assert.equal(rccAssign.statusCode, 403);
  });
});
