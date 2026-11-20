/** P2-125s3 (Security, 2026-11-20 CT): same-key CONCURRENT retry (x2, identical body + key) on the bare completeIdempotent sites (Backend list of 35,
 * recounted with rg) — highest-risk first: parties/grants/relationships/memberships/invitations/sessions/releases/audit. Per round: status pair,
 * domain-effect delta (rows created / state transitions) vs want, idempotency rows, audit rows, 5xx. FINDING (exit 3) on 5xx or duplicate effect;
 * never exit 1 for these (the matrix is always fully reported). Local synthetic only. No product code. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, FIXED, IDS, OAK, J, RCC, VER, ADM, G, SESS, REC, setTag, note, openCtx, closeCtx, db, cm, post, finding, setMode, fixture, count, dver, sleep, openSession, openVisit, freshDate, newGuardian, rolesCol, rolesVal } from '../r2-lib.mts';
setTag('CIS');
const N = Number(process.env.PROBE_R2 ?? 24), JIT = Number(process.env.PROBE_JITTER ?? 6);
const tally: Record<string, Record<string, number>> = {}; const bump = (t: string, k: string) => { (tally[t] ??= {})[k] = (tally[t][k] ?? 0) + 1; };
const SUM: Record<string, any> = {};
const gd: Record<string, Set<string>> = {};
type Ctx = { call: (k: string) => Promise<any>; effects: () => Promise<number>; want: number; audit?: () => Promise<number> };
async function sameKey(site: string, build: () => Promise<Ctx>) {
  const bad: string[] = []; let five = 0, dup = 0, inconsistent = 0, auditDup = 0; let built = 0;
  for (let n = 0; n < N; n++) {
    let c: Ctx; try { c = await build(); built++; } catch (e: any) { bad.push(`#${n} setup ${String(e.message).slice(0, 120)}`); continue; }
    const k = randomUUID(); const e0 = await c.effects(); const a0 = c.audit ? await c.audit() : 0;
    const ga0 = await count(`SELECT COUNT(*) AS c FROM audit_event`), go0 = await count(`SELECT COUNT(*) AS c FROM outbox_event`);
    const rs = await Promise.all([0, 1].map(async () => { await sleep(Math.random() * JIT); return c.call(k); }));
    const e1 = await c.effects(); const a1 = c.audit ? await c.audit() : 0;
    const idem = await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key=?`, [k]);
    const gAud = (await count(`SELECT COUNT(*) AS c FROM audit_event`)) - ga0, gOut = (await count(`SELECT COUNT(*) AS c FROM outbox_event`)) - go0;
    (gd[site] ??= new Set()).add(`${gAud}/${gOut}`);
    bump(site, `${rs.map((r) => cm(r)).sort().join(' + ')} eff=${e1 - e0} idem=${idem} gAud/gOut=${gAud}/${gOut}${c.audit ? ` aud=${a1 - a0}` : ''}`);
    if (rs.some((r) => r.statusCode >= 500)) five++;
    if (e1 - e0 > c.want) dup++;
    if (c.audit && a1 - a0 > c.want) auditDup++;
    if (rs.every((r) => r.statusCode < 300) && rs[0].body !== rs[1].body && JSON.stringify(stripReplay(rs[0])) !== JSON.stringify(stripReplay(rs[1]))) inconsistent++;
  }
  SUM[site] = { globalAuditOutboxDeltas: [...(gd[site] ?? [])], rounds: built, fiveXxRounds: five, duplicateEffectRounds: dup, duplicateAuditRounds: auditDup, inconsistent2xx: inconsistent, setupErrors: bad.length };
  note(`SITE ${site}: ${JSON.stringify(SUM[site])} outcomes=${JSON.stringify(tally[site] ?? {})}`);
  finding('CIS', `${site} same-key x2 (${built} rounds): 5xxRounds=${five} dupEffectRounds=${dup} dupAuditRounds=${auditDup} inconsistent2xx=${inconsistent}`, five === 0 && dup === 0 && auditDup === 0 && bad.length === 0, bad.slice(0, 3).join(' ; '));
}
function stripReplay(r: any) { try { const j = r.json(); delete j.replay; return j; } catch { return r.body; } }
async function mkUser(roles: string[]) { const id = randomUUID(); await db().run(`INSERT INTO app_user (id,display_name,email) VALUES (?,'CIS',?)`, [id, `${id}@synthetic.invalid`]); await db().run(`INSERT INTO membership (id,tenant_id,school_id,user_id,${rolesCol()},version) VALUES (?,?,?,?,?,1)`, [randomUUID(), IDS.tenant, OAK, id, rolesVal(roles)]); return id; }
async function mkInvite(accept = false) {
  const g = await mkUser(['guardian']);
  const c = await post('/v1/invitations', ADM, { guardianUserId: g, studentId: IDS.studentAlice }); if (c.statusCode !== 201) throw new Error(`invite ${cm(c)}`);
  const i = { id: String(c.json().invitationId), g, token: String(c.json().acceptToken) };
  if (accept) { const a = await post('/v1/invitations/accept', g, { token: i.token }); if (a.statusCode !== 200) throw new Error(`accept ${cm(a)}`); }
  return i;
}
async function authorizedRound() {
  const { sid } = await openSession(freshDate(Date.UTC(2043, 0, 1))); const { visit, dis } = await openVisit(sid); const g = await newGuardian();
  await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g });
  const rs = await post(`/v1/visits/${visit}/students/${J}/reserve-release`, RCC, { sessionId: sid, edgeEpoch: 1 }); if (rs.statusCode !== 200) throw new Error(`reserve ${cm(rs)}`);
  const c = await post(`/v1/release-reservations/${rs.json().reservationId}/commit-consumption`, RCC, {}); if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`);
  const vv = Number((await db().get(`SELECT version FROM vehicle_visit WHERE id=?`, [visit])).version);
  const vr = await post(`/v1/visits/${visit}/driver-verifications`, VER, { driverPersonId: g, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: vv }); if (vr.statusCode >= 300) throw new Error(`verify ${cm(vr)}`);
  return { sid, visit, dis, g, commitId: String(c.json().releaseCommitId), verificationId: String(vr.json().verificationId), rid: String(rs.json().reservationId) };
}
const audFor = (id: string) => () => count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id=?`, [id]);

describe(`P2-125s3 completeIdempotent sites same-key x2 (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'}) N=${N}`, { concurrency: 1 }, () => {
  before(openCtx);
  after(async () => { REC.summary = SUM; REC.tally = tally; note(`SUMMARY ${JSON.stringify(SUM)}`); await closeCtx('s3-cisites'); });

  // --- relationships / authority ---
  it('#19 invitations approve (creates guardian_student_relationship)', () => sameKey('invitations-approve', async () => { const i = await mkInvite(true); return { call: (k) => post(`/v1/invitations/${i.id}/approve`, ADM, { expectedVersion: 2 }, k), effects: () => count(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id=?`, [i.g]), want: 1, audit: audFor(i.id) }; }));
  it('#20 invitations deny', () => sameKey('invitations-deny', async () => { const i = await mkInvite(true); return { call: (k) => post(`/v1/invitations/${i.id}/deny`, ADM, { expectedVersion: 2 }, k), effects: () => count(`SELECT COUNT(*) AS c FROM guardian_invitation WHERE id=? AND state='denied'`, [i.id]), want: 1, audit: audFor(i.id) }; }));
  it('#21 invitations accept', () => sameKey('invitations-accept', async () => { const i = await mkInvite(false); return { call: (k) => post('/v1/invitations/accept', i.g, { token: i.token }, k), effects: () => count(`SELECT COUNT(*) AS c FROM guardian_invitation WHERE id=? AND accepted_at IS NOT NULL`, [i.id]), want: 1, audit: audFor(i.id) }; }));
  it('#18 invitations create', () => sameKey('invitations-create', async () => { const g = await mkUser(['guardian']); return { call: (k) => post('/v1/invitations', ADM, { guardianUserId: g, studentId: IDS.studentAlice }, k), effects: () => count(`SELECT COUNT(*) AS c FROM guardian_invitation WHERE guardian_user_id=?`, [g]), want: 1 }; }));
  it('#33 memberships (role grant)', () => sameKey('memberships', async () => { const u = await mkUser(['pickup_staff']); return { call: (k) => post('/v1/memberships', ADM, { userId: u, role: 'exception_operator', reason: 'cis', expectedVersion: 1 }, k), effects: () => count(`SELECT COUNT(*) AS c FROM membership WHERE user_id=?`, [u]) .then(async (m) => m * 100 + Number((await db().get(`SELECT version FROM membership WHERE user_id=?`, [u])).version) - 1), want: 1, audit: () => count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id IN (SELECT CAST(id AS TEXT) FROM membership WHERE user_id=?) OR entity_id=?`, [u, u]) }; }));
  it('#25 delegations revoke', () => sameKey('delegations-revoke', async () => { await setMode('ENHANCED_SECURITY'); const f = await fixture('delegate'); return { call: (k) => post(`/v1/delegations/${f.del}/revoke`, f.g, { expectedVersion: 1, reason: 'cis' }, k), effects: () => count(`SELECT COUNT(*) AS c FROM delegation WHERE id=? AND state='revoked'`, [f.del]).then(async (s) => s + Number((await db().get(`SELECT authorization_revision AS r FROM delegation WHERE id=?`, [f.del])).r) - 1 - s), want: 1, audit: audFor(f.del) }; }));
  it('#22 pickup-plan change-request create', () => sameKey('changereq-create', async () => { await db().run(`DELETE FROM pickup_plan_change_request WHERE student_id=?`, [J]).catch(() => {}); return { call: (k) => post(`/v1/pickup-plans/${J}/change-requests`, G, { schoolDate: freshDate(Date.UTC(2044, 0, 1)), toMethod: 'bus', forceCutoffClass: 'within-cutoff' }, k), effects: () => count(`SELECT COUNT(*) AS c FROM pickup_plan_change_request WHERE student_id=?`, [J]), want: 1 }; }));
  // --- sessions / visits ---
  it('#1 sessions create', () => sameKey('sessions-create', async () => { const d = freshDate(Date.UTC(2045, 0, 1)); return { call: (k) => post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: d, mode: 'ENHANCED_SECURITY', policyRevision: 1 }, k), effects: () => count(`SELECT COUNT(*) AS c FROM dismissal_session WHERE school_date=?`, [d]), want: 1 }; }));
  it('#2 sessions start', () => sameKey('sessions-start', async () => { const d = freshDate(Date.UTC(2046, 0, 1)); const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: d, mode: 'ENHANCED_SECURITY', policyRevision: 1 }); const sid = String(c.json().id ?? c.json().sessionId); return { call: (k) => post(`/v1/sessions/${sid}/start`, ADM, { expectedVersion: 1 }, k), effects: () => count(`SELECT COUNT(*) AS c FROM dismissal_session WHERE id=? AND status='active'`, [sid]).then(async (a) => a * 1000 + await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE session_id=?`, [sid]) * 0), want: 1000, audit: audFor(sid) }; }));
  it('#5 visits create', () => sameKey('visits-create', async () => { const { sid } = await openSession(freshDate(Date.UTC(2047, 0, 1))); return { call: (k) => post('/v1/visits', RCC, { sessionId: sid, laneId: 'L1', vehicleId: null, studentIds: [J] }, k), effects: () => count(`SELECT COUNT(*) AS c FROM vehicle_visit WHERE session_id=?`, [sid]), want: 1 }; }));
  // --- release path (CAS / in-tx) ---
  it('#14 dismissals handoff', () => sameKey('handoff', async () => { const f = await authorizedRound(); const ev = await dver(f.dis); return { call: (k) => post(`/v1/dismissals/${f.dis}/handoff`, RCC, { expectedVersion: ev, visitId: f.visit, verificationId: f.verificationId }, k), effects: () => count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE id=? AND state='release_authorized'`, [f.dis]), want: 1, audit: audFor(f.dis) }; }));
  it('#15 confirm-physical-handoff', () => sameKey('confirm', async () => { const f = await authorizedRound(); const ev0 = await dver(f.dis); const h = await post(`/v1/dismissals/${f.dis}/handoff`, RCC, { expectedVersion: ev0, visitId: f.visit, verificationId: f.verificationId }); if (h.statusCode !== 200) throw new Error(`handoff ${cm(h)}`); const ev = await dver(f.dis); return { call: (k) => post(`/v1/dismissals/${f.dis}/confirm-physical-handoff`, RCC, { expectedVersion: ev, releaseCommitId: f.commitId }, k), effects: () => count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE id=? AND state='handed_over'`, [f.dis]), want: 1, audit: audFor(f.dis) }; }));
  it('#34 return-to-class (in-tx)', () => sameKey('return-to-class', async () => { const f = await authorizedRound(); const ev0 = await dver(f.dis); const h = await post(`/v1/dismissals/${f.dis}/handoff`, RCC, { expectedVersion: ev0, visitId: f.visit, verificationId: f.verificationId }); if (h.statusCode !== 200) throw new Error(`handoff ${cm(h)}`); const ev = await dver(f.dis); return { call: (k) => post(`/v1/dismissals/${f.dis}/return-to-class`, RCC, { expectedVersion: ev, reason: 'cis', responsibleStaffId: IDS.userOakTeacher }, k), effects: () => count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id=? AND action='dismissal_return_to_class'`, [f.dis]), want: 1 }; }));
  it('#17 retain', () => sameKey('retain', async () => { await setMode('ENHANCED_SECURITY'); const f = await fixture('guardian'); const h = await post(`/v1/dismissals/${f.dis}/hold`, RCC, { expectedVersion: await dver(f.dis), reason: 'cis hold', responsibleStaffId: VER }); if (h.statusCode !== 200) throw new Error(`hold ${cm(h)}`); const ev = await dver(f.dis); return { call: (k) => post(`/v1/dismissals/${f.dis}/retain`, RCC, { expectedVersion: ev, reason: 'cis retain', safeDisposition: 'office', responsibleStaffId: VER }, k), effects: () => count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id=? AND action='retain_dismissal'`, [f.dis]), want: 1 }; }));
  it('#35 guardian-takeover (in-tx)', () => sameKey('takeover', async () => { await setMode('ENHANCED_SECURITY'); const f = await fixture('delegate'); const r = await post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 }); await db().run(`UPDATE delegation SET state='revoked' WHERE id=?`, [f.del]); await db().run(`UPDATE release_reservation SET expires_at=? WHERE id=?`, [new Date(Date.now() - 1500).toISOString(), r.json().reservationId]); return { call: (k) => post(`/v1/visits/${f.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: f.g }, k), effects: () => count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id IN (SELECT CAST(id AS TEXT) FROM visit_party WHERE visit_id=?) AND action LIKE '%takeover%'`, [f.visit]), want: 1 }; }));
  // --- exceptions (two-person rule) ---
  it('#28 exceptions create + #30 secondary-approvals', async () => {
    const op1 = await mkUser(['exception_operator']), op2 = await mkUser(['exception_operator']);
    await sameKey('exceptions-create', async () => { const tag = `cis-${randomUUID()}`; return { call: (k) => post('/v1/exceptions', op1, { sessionId: SESS, type: 'custody_restriction', severity: 'critical', reason: tag, ownerUserId: op1 }, k), effects: () => count(`SELECT COUNT(*) AS c FROM exception_case WHERE reason=?`, [tag]).catch(() => -999), want: 1 }; });
    await sameKey('exceptions-secondary-approval', async () => {
      const c = await post('/v1/exceptions', op1, { sessionId: SESS, type: 'custody_restriction', severity: 'critical', reason: 'cis sa', ownerUserId: op1 }); if (c.statusCode !== 201) throw new Error(`exc ${cm(c)}`);
      const id = String(c.json().exceptionId); const p = await post(`/v1/exceptions/${id}/resolution-proposals`, op1, { expectedVersion: 1, proposedResolution: 'retain_missing_student' }); if (p.statusCode !== 201) throw new Error(`proposal ${cm(p)}`);
      return { call: (k) => post(`/v1/exceptions/${id}/secondary-approvals`, op2, { expectedVersion: 2, proposalId: p.json().proposal.proposalId }, k), effects: () => count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id=? AND action LIKE '%secondary%'`, [id]), want: 1 };
    });
  });
});
