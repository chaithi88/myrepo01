/** P2-131s-d07 (RG Security, Sat 2026-12-12 CT): independent recheck of NF-33 / NF-33-STD / NF-30 (idempotency case) on d07af09b.
 * Local synthetic only. No product code. PROBE_DRIVER=sqljs|pglite|pg PROBE_EXPECT=fixed PROBE_ROOT=<wt>/services/cloud-api
 * ENH  INV-TERMINAL-VISIT-NO-AUTH (P2-131a6): reserve (visit + delegation route), commit (both routes), driver-verifications, QR validate,
 *      guardian-arrival, guardian-takeover, handoff, confirm-physical-handoff on 4 terminal contexts (cancelled+absent, cancelled+REVERTED
 *      (the NF-33 exploit state), exited, pickup_resolved): 409 INVALID_TRANSITION "Visit is <state>" and ZERO writes (whole-DB hash).
 * STALE C2W-STALE-PARTY chain + visit_party_on_cancelled_visit revert blocker; test-S chain (revert w/o party) then the stale link never authorizes.
 * STD  NF-33-STD (Standard mode, static lead from Coordinator): can a physical release land against a terminal visit through the
 *      Standard recorded-party handoff (dismissalService authorizeRelease/confirmPhysicalHandoff guards are requireEnhanced:true)?
 *      Contract b6749e9c (Architect, after this target) extends INV-TERMINAL-VISIT-NO-AUTH to Standard handoff/confirm; on d07af09b
 *      a reproduction is reported as FINDING (exit 3), never PASS.
 * RACE pg: revert vs reserve vs verification on a cancelled visit; (mark-absent -> cancel) chain vs reserve on a live visit; cancel vs verification.
 * IDEM NF-30 residual: case-variant path id + same Idempotency-Key on mark-absent / dismiss-other-method / revert (and cancel/discard as fixed
 *      controls): duplicate effects, duplicate audit/outbox, replay mismatch, stored non-canonical idempotency.target. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, ROOT, IDS, J, RILEY, OAK, RCC, ADM, VER, G, REC, setTag, note, openCtx, closeCtx, db, cm, post, check, finding, na, snap, diff, freshDate, no5xx, ctx, H } from '../p2-125s2/r2-lib.mts';
setTag('D07');
/** Final target 7908990b (c4, contract b6749e9c): NF-33-STD / Standard 409 code / NF-30 case-variant are REQUIRED -> check() (BAD). PROBE_TARGET_C4=0 restores the d07af09b-baseline finding() reporting. */
const C4 = process.env.PROBE_TARGET_C4 !== '0'; const gate = C4 ? check : finding;
const TEACH = IDS.userOakTeacher; const ALICE = IDS.studentAlice; const BOB = IDS.studentBob;
const js = (r: any) => { try { return r.json(); } catch { return {}; } };
const must = async (r: any, what: string) => { if (r.statusCode >= 300) throw new Error(what + ' ' + cm(r) + ' ' + String(r.body).slice(0, 200)); return js(r); };
const TERM = new Set(['cancelled', 'exited', 'pickup_resolved']);
const vRow = async (id: string) => db().get('SELECT state, version FROM vehicle_visit WHERE id=?', [id]);
const vVer = async (id: string) => Number((await vRow(id)).version);
const bVer = async (id: string) => Number((await db().get('SELECT version FROM batch WHERE id=?', [id])).version);
async function dis(sid: string, stu = J) { const r = await db().get('SELECT id, version, state, visit_id, release_commit_id FROM student_dismissal WHERE session_id=? AND student_id=?', [sid, stu]); return { id: String(r.id), version: Number(r.version), state: String(r.state), visitId: r.visit_id ? String(r.visit_id) : null, rc: r.release_commit_id ? String(r.release_commit_id) : null }; }
let dk = 0; const nextDate = () => freshDate(Date.UTC(2061, 0, 1) + 86400_000 * 4000 * (process.pid % 7)) ;
async function newSession(mode: 'STANDARD' | 'ENHANCED_SECURITY') { const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: nextDate(), mode, policyRevision: 1 }); if (c.statusCode !== 201) throw new Error('session ' + cm(c)); const sid = String(js(c).sessionId ?? js(c).id); await must(await post('/v1/sessions/' + sid + '/start', ADM, { expectedVersion: 1 }), 'start'); return sid; }
async function visit(sid: string, studentIds: string[], vehicleId: string | null = IDS.vehicleOak) { const v = await must(await post('/v1/visits', RCC, { sessionId: sid, laneId: 'lane-1', vehicleId, studentIds, queueImmediately: true }), 'visit'); return String(v.visitId); }
const arrival = (v: string, stu = J) => post('/v1/visits/' + v + '/guardian-arrival', VER, { studentId: stu, guardianUserId: G });
const markAbsent = async (sid: string, stu = J) => { const d = await dis(sid, stu); return post('/v1/dismissals/' + d.id + '/mark-absent', TEACH, { expectedVersion: d.version }); };
const cancelNonCar = async (v: string) => post('/v1/visits/' + v + '/cancel', RCC, { expectedVersion: await vVer(v), reasonCode: 'all_students_non_car' });
const revert = async (sid: string, stu = J) => { const d = await dis(sid, stu); return post('/v1/dismissals/' + d.id + '/revert', ADM, { expectedVersion: d.version, reasonCode: 'recorded_in_error' }); };
async function batchStage(sid: string, visits: string[], stu: string[]) { const b = await must(await post('/v1/batches', RCC, { sessionId: sid, laneId: 'lane-1', visitIds: visits }), 'batch'); const batch = String(b.batchId);
  await must(await post('/v1/batches/' + batch + '/lock', RCC, { expectedVersion: 1, physicalOrderConfirmed: true }), 'lock');
  const st = await must(await post('/v1/batches/' + batch + '/stage', RCC, { expectedVersion: 2, studentIds: stu }), 'stage'); return { batch, st }; }
async function ackReady(sid: string, stu: string) { let d = await dis(sid, stu); await must(await post('/v1/dismissals/' + d.id + '/acknowledge-staging', TEACH, { expectedVersion: d.version }), 'ack');
  d = await dis(sid, stu); await must(await post('/v1/dismissals/' + d.id + '/ready', TEACH, { expectedVersion: d.version }), 'ready'); return dis(sid, stu); }
async function fixtureReservation(sid: string, v: string, delegationId: string | null, stu = J) { const id = randomUUID();
  await db().run('INSERT INTO release_reservation (id, tenant_id, school_id, session_id, delegation_id, guardian_user_id, student_id, visit_id, authorization_revision, edge_epoch, idempotency_key, expires_at) VALUES (?,?,?,?,?,?,?,?,1,1,?,?)',
    [id, IDS.tenant, OAK, sid, delegationId, delegationId ? null : G, stu, v, 'd07-fixture-' + id, new Date(Date.now() + 600_000).toISOString()]); return id; }

type Ctx = { label: string; state: string; mode: string; sid: string; visit: string; dis: string; disVer: number; reservationId?: string; releaseCommitId?: string; batch?: string };
/** Enhanced: visit[J] -> (arrival?) -> mark-absent -> cancel(non-car) [-> revert] */
async function enhCancelled(reverted: boolean): Promise<Ctx> { const sid = await newSession('ENHANCED_SECURITY'); const v = await visit(sid, [J]);
  await must(await markAbsent(sid), 'absent'); await must(await cancelNonCar(v), 'cancel'); if (reverted) await must(await revert(sid), 'revert(no party, test S)');
  const d = await dis(sid); return { label: reverted ? 'cancelled+reverted' : 'cancelled+absent', state: 'cancelled', mode: 'ENH', sid, visit: v, dis: d.id, disVer: d.version }; }
/** Enhanced full product flow to pickup_resolved [-> exit] (same steps as Backend resolvedCtx, written independently). */
async function enhResolved(thenExit: boolean): Promise<Ctx> { const sid = await newSession('ENHANCED_SECURITY'); const v = await visit(sid, [J]); const { batch } = await batchStage(sid, [v], [J]); let d = await ackReady(sid, J);
  await must(await arrival(v), 'arrival'); const rsv = await must(await post('/v1/visits/' + v + '/students/' + J + '/reserve-release', RCC, { sessionId: sid, edgeEpoch: 1 }), 'reserve'); const reservationId = String(rsv.reservationId);
  await must(await post('/v1/release-reservations/' + reservationId + '/commit-consumption', RCC, {}), 'commit');
  const ver = await must(await post('/v1/visits/' + v + '/driver-verifications', VER, { driverPersonId: G, approvedMethod: 'visual_match', expectedVersion: await vVer(v) }), 'verification');
  d = await dis(sid); const ho = await must(await post('/v1/dismissals/' + d.id + '/handoff', RCC, { expectedVersion: d.version, visitId: v, verificationId: ver.verificationId }), 'handoff');
  d = await dis(sid); await must(await post('/v1/dismissals/' + d.id + '/confirm-physical-handoff', RCC, { expectedVersion: d.version, releaseCommitId: ho.releaseCommitId }), 'confirm');
  await must(await post('/v1/batches/' + batch + '/authorize-exit', RCC, { expectedVersion: await bVer(batch), staffMovementConfirmation: true }), 'authorize-exit');
  if (thenExit) await must(await post('/v1/visits/' + v + '/exit', RCC, { expectedVersion: await vVer(v), physicalExitConfirmed: true }), 'exit');
  const st = String((await vRow(v)).state); d = await dis(sid);
  return { label: st, state: st, mode: 'ENH', sid, visit: v, dis: d.id, disVer: d.version, reservationId, releaseCommitId: String(ho.releaseCommitId), batch }; }

const OPS = ['reserveVisit', 'commitVisit', 'reserveDelegation', 'commitDelegation', 'driverVerification', 'qrValidate', 'guardianArrival', 'guardianTakeover', 'handoff', 'confirmPhysical'] as const;
async function fire(op: string, c: Ctx): Promise<{ r: any; pre?: () => Promise<void> } | null> {
  switch (op) {
    case 'reserveVisit': return { r: () => post('/v1/visits/' + c.visit + '/students/' + J + '/reserve-release', RCC, { sessionId: c.sid, edgeEpoch: 1 }) } as any;
    case 'commitVisit': { const rid = c.state === 'cancelled' ? await fixtureReservation(c.sid, c.visit, null) : c.reservationId!; return { r: () => post('/v1/release-reservations/' + rid + '/commit-consumption', RCC, {}) } as any; }
    case 'reserveDelegation': return { r: () => post('/v1/delegations/' + IDS.delegationJordanActive + '/reserve-release', RCC, { sessionId: c.sid, studentId: J, visitId: c.visit, authorizationRevision: 1, edgeEpoch: 1 }) } as any;
    case 'commitDelegation': { const rid = await fixtureReservation(c.sid, c.visit, IDS.delegationJordanActive); return { r: () => post('/v1/delegations/' + IDS.delegationJordanActive + '/commit-consumption', RCC, { reservationId: rid }) } as any; }
    case 'driverVerification': return { r: async () => post('/v1/visits/' + c.visit + '/driver-verifications', VER, { driverPersonId: G, approvedMethod: 'visual_match', expectedVersion: await vVer(c.visit) }) } as any;
    case 'qrValidate': { // a VALID delegate pass bound to this student (stronger than a random token: the visit state must be the only reason to refuse)
      const del = randomUUID(); const tok = 'd07tok-' + randomUUID(); const now = Date.now(); const sd = String((await db().get('SELECT school_date FROM dismissal_session WHERE id=?', [c.sid])).school_date); const date = (sd.length > 10 ? new Date(sd).toISOString() : sd).slice(0, 10);
      await db().run("INSERT INTO delegation (id,tenant_id,school_id,student_id,delegate_name,delegate_contact,school_date,window_start,window_end,creator_user_id,authorization_revision,state,version) VALUES (?,?,?,?,'D07','x',?,?,?,?,1,'active',1)", [del, IDS.tenant, OAK, J, date, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), G]);
      await db().run("INSERT INTO qr_presentation (id,delegation_id,nonce_hash,expires_at,key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)", [randomUUID(), del, H(tok)]);
      return { r: () => post('/v1/qr-presentations/validate', VER, { opaqueToken: tok, visitId: c.visit }) } as any; }
    case 'guardianArrival': return { r: () => arrival(c.visit) } as any;
    case 'guardianTakeover': return { r: () => post('/v1/visits/' + c.visit + '/guardian-takeover', RCC, { studentId: J, guardianUserId: G }) } as any;
    case 'handoff': return { r: async () => { const d = await dis(c.sid); return post('/v1/dismissals/' + d.id + '/handoff', RCC, { expectedVersion: d.version, visitId: c.visit }); } } as any;
    case 'confirmPhysical': { // cancelled: no product path to a commit; fixture dismissal (release_authorized, commit id, bound to the cancelled visit)
      if (c.state === 'cancelled') { const rc = randomUUID(); await db().run("UPDATE student_dismissal SET state='release_authorized', release_commit_id=?, visit_id=? WHERE id=?", [rc, c.visit, c.dis]); return { r: async () => post('/v1/dismissals/' + c.dis + '/confirm-physical-handoff', RCC, { expectedVersion: (await dis(c.sid)).version, releaseCommitId: rc }) } as any; }
      return { r: async () => post('/v1/dismissals/' + c.dis + '/confirm-physical-handoff', RCC, { expectedVersion: (await dis(c.sid)).version, releaseCommitId: c.releaseCommitId }) } as any; }
  }
  return null;
}

describe('P2-131s-d07 NF-33 / NF-33-STD / NF-30-idem [' + DRIVER + ']', { concurrency: 1 }, () => {
  before(async () => { await openCtx(); });
  after(async () => { await closeCtx('p2-131s-d07-nf33'); });

  it('ENH INV-TERMINAL-VISIT-NO-AUTH: 10 ops x 4 terminal contexts -> 409 INVALID_TRANSITION, message, zero writes', async () => {
    const bad: string[] = []; const seen: string[] = [];
    for (const mk of [() => enhCancelled(false), () => enhCancelled(true), () => enhResolved(true), () => enhResolved(false)]) {
      for (const op of OPS) {
        const c = await mk(); // fresh context per op: an earlier refusal can never mask a later write
        const f: any = await fire(op, c); const b = await snap(); const r = await f.r(); const a = await snap(); const ch = diff(b, a);
        let j: any = {}; try { j = r.json(); } catch {}
        seen.push(c.label + '/' + op + '=' + cm(r) + (ch.length ? ' WROTE:' + ch.join(',') : ''));
        if (!(r.statusCode === 409 && j.code === 'INVALID_TRANSITION' && j.message === 'Visit is ' + c.state)) bad.push(c.label + '/' + op + ' ' + cm(r) + ' msg=' + j.message);
        if (ch.length) bad.push(c.label + '/' + op + ' wrote ' + ch.join(','));
      }
    }
    REC.dataENH = seen; note('ENH ' + JSON.stringify(seen));
    check('ENH', 'every Enhanced authorization write on cancelled(+absent), cancelled(+reverted), exited, pickup_resolved visits = 409 INVALID_TRANSITION, zero writes (' + seen.length + ' cells, ' + bad.length + ' bad)', bad.length === 0, bad.slice(0, 8).join(' | '));
  });

  it('STALE C2W-STALE-PARTY chain, visit_party_on_cancelled_visit blocker, test-S chain', async () => {
    const bad: string[] = [];
    { const sid = await newSession('ENHANCED_SECURITY'); const v = await visit(sid, [J]); await must(await arrival(v), 'arrival'); await must(await markAbsent(sid), 'absent'); await must(await cancelNonCar(v), 'cancel');
      const b = await snap(); const r = await revert(sid); const a = await snap(); const bl = (js(r).details?.blockers ?? []).map((x: any) => x.code);
      note('STALE revert after arrival+absent+cancel: ' + cm(r) + ' blockers=' + JSON.stringify(bl));
      if (!(r.statusCode === 409 && js(r).code === 'INVALID_STATE' && bl.includes('visit_party_on_cancelled_visit'))) bad.push('revert not blocked by visit_party_on_cancelled_visit: ' + cm(r) + ' ' + JSON.stringify(bl));
      if (diff(b, a).length) bad.push('blocked revert wrote ' + diff(b, a));
      const b2 = await snap(); const rr = await post('/v1/visits/' + v + '/students/' + J + '/reserve-release', RCC, { sessionId: sid, edgeEpoch: 1 }); const a2 = await snap(); if (rr.statusCode < 400 || diff(b2, a2).length) bad.push('reserve on cancelled after blocked revert ' + cm(rr) + ' ' + diff(b2, a2)); }
    { const sid = await newSession('ENHANCED_SECURITY'); const v = await visit(sid, [J]); await must(await markAbsent(sid), 'absent'); await must(await cancelNonCar(v), 'cancel');
      const r = await revert(sid); const d = await dis(sid); note('test-S revert (no party) ' + cm(r) + ' state=' + d.state + ' visit_id=' + d.visitId);
      if (r.statusCode !== 200 || d.state !== 'expected' || d.visitId !== null) bad.push('test-S revert ' + cm(r) + ' ' + d.state + ' ' + d.visitId);
      for (const [n, fn] of [['reserve', () => post('/v1/visits/' + v + '/students/' + J + '/reserve-release', RCC, { sessionId: sid, edgeEpoch: 1 })], ['verify', async () => post('/v1/visits/' + v + '/driver-verifications', VER, { driverPersonId: G, approvedMethod: 'visual_match', expectedVersion: await vVer(v) })], ['arrival', () => arrival(v)], ['takeover', () => post('/v1/visits/' + v + '/guardian-takeover', RCC, { studentId: J, guardianUserId: G })]] as [string, () => Promise<any>][]) {
        const b = await snap(); const x = await fn(); const a = await snap(); if (!(x.statusCode === 409 && js(x).code === 'INVALID_TRANSITION') || diff(b, a).length) bad.push('test-S ' + n + ' ' + cm(x) + ' ' + diff(b, a)); } }
    check('STALE', 'C2W-STALE-PARTY: revert blocked (visit_party_on_cancelled_visit, 0 writes); test-S revert clears visit_id and the stale link never authorizes (' + bad.length + ')', bad.length === 0, bad.join(' | '));
  });

  it('STD NF-33-STD: Standard recorded-party release against a terminal visit', async () => {
    const out: string[] = []; const log = (s: string) => { out.push(s); note('STD ' + s); };
    // (1) Coordinator path: arrival -> absent -> cancel(non-car) -> revert -> stage/ack/ready -> handoff(cancelled visit) -> confirm
    { const sid = await newSession('STANDARD'); const v = await visit(sid, [J]); const ar = await arrival(v); log('cancelled/arrival=' + cm(ar));
      await must(await markAbsent(sid), 'absent'); await must(await cancelNonCar(v), 'cancel'); const b = await snap(); const rv = await revert(sid); const a = await snap();
      log('cancelled/revert=' + cm(rv) + ' blockers=' + JSON.stringify((js(rv).details?.blockers ?? []).map((x: any) => x.code)) + ' wrote=' + diff(b, a).join(','));
      if (rv.statusCode === 200) { const v2 = await visit(sid, [ALICE], null); await batchStage(sid, [v2], [J]); const d = await ackReady(sid, J); const h = await post('/v1/dismissals/' + d.id + '/handoff', RCC, { expectedVersion: d.version, visitId: v }); log('cancelled/handoff=' + cm(h));
        if (h.statusCode === 200) { const c = await post('/v1/dismissals/' + d.id + '/confirm-physical-handoff', RCC, { expectedVersion: (await dis(sid)).version, releaseCommitId: js(h).releaseCommitId }); log('cancelled/confirm=' + cm(c) + ' final=' + (await dis(sid)).state); } }
      REC.dataSTD_C1 = rv.statusCode;
      check('STD-CANCELLED', 'Standard cancelled path: revert refused 409 INVALID_STATE visit_party_on_cancelled_visit with 0 writes (so no release on the cancelled visit)', rv.statusCode === 409 && (js(rv).details?.blockers ?? []).some((x: any) => x.code === 'visit_party_on_cancelled_visit') && diff(b, a).length === 0, cm(rv)); }
    // (1b) cancelled, NO party before cancel: revert 200 -> arrival/takeover/QR on the cancelled visit must refuse -> handoff has no recorded party
    { const sid = await newSession('STANDARD'); const v = await visit(sid, [J]); await must(await markAbsent(sid), 'absent'); await must(await cancelNonCar(v), 'cancel'); const rv = await revert(sid); log('cancelled-noparty/revert=' + cm(rv));
      const ar = await arrival(v); const tk = await post('/v1/visits/' + v + '/guardian-takeover', RCC, { studentId: J, guardianUserId: G }); log('cancelled-noparty/arrival=' + cm(ar) + ' takeover=' + cm(tk));
      const v2 = await visit(sid, [ALICE], null); await batchStage(sid, [v2], [J]); const d = await ackReady(sid, J); const b = await snap(); const h = await post('/v1/dismissals/' + d.id + '/handoff', RCC, { expectedVersion: d.version, visitId: v }); const a = await snap(); log('cancelled-noparty/handoff(cancelled visit)=' + cm(h) + ' wrote=' + diff(b, a).join(','));
      check('STD-CANCELLED-NOPARTY', 'Standard cancelled visit, no party: arrival/takeover refused 409 INVALID_TRANSITION; handoff on the cancelled visit refused with 0 writes', [ar, tk].every((x) => x.statusCode === 409 && js(x).code === 'INVALID_TRANSITION') && h.statusCode >= 400 && h.statusCode < 500 && diff(b, a).length === 0, cm(ar) + ' ' + cm(tk) + ' ' + cm(h));
      gate('STD-CANCELLED-NOPARTY-CODE', 'Standard handoff on a cancelled visit answers 409 INVALID_TRANSITION (contract b6749e9c; NOT in d07af09b)', js(h).code === 'INVALID_TRANSITION', cm(h)); }
    // (2) EXITED sibling path: visit[J,RILEY]; arrival both; Riley absent; J released; authorize-exit; exit; revert Riley; stage Riley via another batch; handoff Riley on the EXITED visit; confirm
    for (const variant of ['exited', 'pickup_resolved']) {
      const sid = await newSession('STANDARD'); const v = await visit(sid, [J, RILEY]); const a1 = await arrival(v, J); const a2 = await arrival(v, RILEY); log(variant + '/arrival J=' + cm(a1) + ' Riley=' + cm(a2));
      const ab = await markAbsent(sid, RILEY); log(variant + '/absent Riley=' + cm(ab));
      const { batch } = await batchStage(sid, [v], [J]); let d = await ackReady(sid, J); const h = await must(await post('/v1/dismissals/' + d.id + '/handoff', RCC, { expectedVersion: d.version, visitId: v }), 'handoff J');
      d = await dis(sid); await must(await post('/v1/dismissals/' + d.id + '/confirm-physical-handoff', RCC, { expectedVersion: d.version, releaseCommitId: h.releaseCommitId }), 'confirm J');
      const ae = await post('/v1/batches/' + batch + '/authorize-exit', RCC, { expectedVersion: await bVer(batch), staffMovementConfirmation: true }); log(variant + '/authorize-exit=' + cm(ae) + ' visit=' + (await vRow(v)).state);
      if (variant === 'exited') { const ex = await post('/v1/visits/' + v + '/exit', RCC, { expectedVersion: await vVer(v), physicalExitConfirmed: true }); log(variant + '/exit=' + cm(ex)); }
      const vstate = String((await vRow(v)).state); const rv = await revert(sid, RILEY); log(variant + '/visit=' + vstate + ' revert Riley=' + cm(rv) + ' blockers=' + JSON.stringify((js(rv).details?.blockers ?? []).map((x: any) => x.code)));
      let released = false; let chain = '';
      if (rv.statusCode === 200 && TERM.has(vstate)) {
        const v2 = await visit(sid, [ALICE], null); const st = await batchStage(sid, [v2], [RILEY]); const dr = await ackReady(sid, RILEY); chain += 'staged/ready Riley (unbound=' + (dr.visitId === null) + ') ';
        const b = await snap(); const hr = await post('/v1/dismissals/' + dr.id + '/handoff', RCC, { expectedVersion: dr.version, visitId: v }); const a = await snap(); chain += 'handoff(Riley, ' + vstate + ' visit)=' + cm(hr) + ' wrote=' + diff(b, a).join(',') + ' ';
        if (hr.statusCode === 200) { const d2 = await dis(sid, RILEY); const cf = await post('/v1/dismissals/' + d2.id + '/confirm-physical-handoff', RCC, { expectedVersion: d2.version, releaseCommitId: js(hr).releaseCommitId }); const fin = await dis(sid, RILEY);
          chain += 'confirm=' + cm(cf) + ' final=' + fin.state + ' visit_id=' + (fin.visitId === v ? 'TERMINAL-VISIT' : fin.visitId); released = fin.state === 'handed_over';
          const aud = await db().all("SELECT action FROM audit_event WHERE entity_id=? ORDER BY recorded_at", [d2.id]); chain += ' audits=' + aud.map((x: any) => x.action).join('>'); }
      }
      log(variant + '/chain: ' + chain); (REC.dataSTD ??= {})[variant] = { revert: cm(rv), chain, released };
      gate('NF-33-STD-' + variant.toUpperCase(), 'Standard: no physical release (handed_over) of a student against a ' + vstate + ' visit via the stale visit_student + checkpoint_confirm visit_party (' + (released ? 'REPRODUCED' : 'not reproduced') + ')', !released, chain || ('revert=' + cm(rv)));
    }
    REC.dataSTDlog = out;
  });

  it('STD terminal matrix: Standard arrival / takeover / QR validate / handoff / confirm on cancelled, exited, pickup_resolved', async () => {
    const seen: string[] = []; const bad: string[] = []; const fnd: string[] = [];
    async function stdCtx(kind: string): Promise<Ctx> { const sid = await newSession('STANDARD');
      if (kind === 'cancelled') { const v = await visit(sid, [J]); await must(await markAbsent(sid), 'absent'); await must(await cancelNonCar(v), 'cancel'); await must(await revert(sid), 'revert'); const v2 = await visit(sid, [ALICE], null); await batchStage(sid, [v2], [J]); const d = await ackReady(sid, J); return { label: 'std-cancelled', state: 'cancelled', mode: 'STD', sid, visit: v, dis: d.id, disVer: d.version }; }
      const v = await visit(sid, [J]); const { batch } = await batchStage(sid, [v], [J]); let d = await ackReady(sid, J); const { standardPartyFixture } = await import(ROOT + '/test/helpers/standardPartyFixture.ts'); await standardPartyFixture(ctx.db, v, J);
      const h = await must(await post('/v1/dismissals/' + d.id + '/handoff', RCC, { expectedVersion: d.version, visitId: v }), 'handoff'); d = await dis(sid); await must(await post('/v1/dismissals/' + d.id + '/confirm-physical-handoff', RCC, { expectedVersion: d.version, releaseCommitId: h.releaseCommitId }), 'confirm');
      await must(await post('/v1/batches/' + batch + '/authorize-exit', RCC, { expectedVersion: await bVer(batch), staffMovementConfirmation: true }), 'ae'); if (kind === 'exited') await must(await post('/v1/visits/' + v + '/exit', RCC, { expectedVersion: await vVer(v), physicalExitConfirmed: true }), 'exit');
      d = await dis(sid); return { label: 'std-' + kind, state: String((await vRow(v)).state), mode: 'STD', sid, visit: v, dis: d.id, disVer: d.version, releaseCommitId: String(h.releaseCommitId), batch }; }
    for (const kind of ['cancelled', 'exited', 'pickup_resolved']) for (const op of ['guardianArrival', 'guardianTakeover', 'qrValidate', 'handoff', 'confirmPhysical']) {
      const c = await stdCtx(kind); const f: any = await fire(op, c); const b = await snap(); const r = await f.r(); const a = await snap(); const ch = diff(b, a); const j = js(r);
      seen.push(c.label + '/' + op + '=' + cm(r) + (ch.length ? ' WROTE:' + ch.join(',') : ''));
      if (r.statusCode < 400 || r.statusCode >= 500 || ch.length) bad.push(c.label + '/' + op + ' ' + cm(r) + ' wrote=' + ch.join(','));
      const it = r.statusCode === 409 && j.code === 'INVALID_TRANSITION';
      if (!it) (['handoff', 'confirmPhysical'].includes(op) ? fnd : bad).push(c.label + '/' + op + ' ' + cm(r) + ' (want 409 INVALID_TRANSITION)');
    }
    REC.dataSTDM = seen; note('STDM ' + JSON.stringify(seen));
    check('STD-MATRIX', 'Standard terminal-visit ops refused with zero writes; arrival/takeover/QR are 409 INVALID_TRANSITION in Standard too (' + seen.length + ' cells, ' + bad.length + ' bad)', bad.length === 0, bad.join(' | '));
    gate('STD-MATRIX-CODE', 'Standard handoff/confirm on a terminal visit answer 409 INVALID_TRANSITION (b6749e9c contract; not in d07af09b) (' + fnd.length + ')', fnd.length === 0, fnd.join(' | '));
  });

  it('RACE terminal visit: revert vs reserve vs verification; (absent->cancel) vs reserve; cancel vs verification', async () => {
    const R = DRIVER === 'pg' ? 24 : 3; const bad: string[] = []; const hist: Record<string, Record<string, number>> = {}; const h = (k: string, v: string) => { (hist[k] ??= {})[v] = (hist[k][v] ?? 0) + 1; };
    for (let i = 0; i < R; i++) { // R1
      const sid = await newSession('ENHANCED_SECURITY'); const v = await visit(sid, [J]); await must(await markAbsent(sid), 'absent'); await must(await cancelNonCar(v), 'cancel'); const d = await dis(sid); const vv = await vVer(v);
      const rs = await Promise.all([post('/v1/dismissals/' + d.id + '/revert', ADM, { expectedVersion: d.version, reasonCode: 'recorded_in_error' }), post('/v1/visits/' + v + '/students/' + J + '/reserve-release', RCC, { sessionId: sid, edgeEpoch: 1 }), post('/v1/visits/' + v + '/driver-verifications', VER, { driverPersonId: G, approvedMethod: 'visual_match', expectedVersion: vv })]);
      no5xx(rs, 'R1'); const nr = (await db().all('SELECT id FROM release_reservation WHERE visit_id=?', [v])).length, nv = (await db().all('SELECT id FROM driver_verification WHERE visit_id=?', [v])).length;
      h('R1 revert|reserve|verify', rs.map(cm).join(' | ') + ' rsv=' + nr + ' ver=' + nv); if (nr || nv || rs[1].statusCode < 400 || rs[2].statusCode < 400) bad.push('R1#' + i + ' ' + rs.map(cm) + ' rsv=' + nr + ' ver=' + nv); }
    for (let i = 0; i < R; i++) { // R2
      const sid = await newSession('ENHANCED_SECURITY'); const v = await visit(sid, [J]); await must(await arrival(v), 'arrival');
      const chain = (async () => { const a = await markAbsent(sid); const c = a.statusCode === 200 ? await cancelNonCar(v) : null; return [a, c]; })();
      const [ac, rr] = await Promise.all([chain, post('/v1/visits/' + v + '/students/' + J + '/reserve-release', RCC, { sessionId: sid, edgeEpoch: 1 })]);
      no5xx([ac[0], ac[1], rr].filter(Boolean), 'R2'); const vs = String((await vRow(v)).state); const live = (await db().all('SELECT id FROM release_reservation WHERE visit_id=? AND invalidated_at IS NULL', [v])).length; const ds = (await dis(sid)).state;
      h('R2 (absent->cancel)|reserve', cm(ac[0]) + '->' + cm(ac[1]) + ' | ' + cm(rr) + ' visit=' + vs + ' dis=' + ds + ' liveRsv=' + live);
      if ((vs === 'cancelled' && live) || (ds === 'absent' && rr.statusCode === 200 && live && vs === 'cancelled')) bad.push('R2#' + i + ' cancelled visit with live reservation'); }
    for (let i = 0; i < R; i++) { // R3
      const sid = await newSession('ENHANCED_SECURITY'); const v = await visit(sid, [J]); await must(await arrival(v), 'arrival'); await must(await markAbsent(sid), 'absent'); const vv = await vVer(v);
      const rs = await Promise.all([post('/v1/visits/' + v + '/cancel', RCC, { expectedVersion: vv, reasonCode: 'all_students_non_car' }), post('/v1/visits/' + v + '/driver-verifications', VER, { driverPersonId: G, approvedMethod: 'visual_match', expectedVersion: vv })]);
      no5xx(rs, 'R3'); const vs = String((await vRow(v)).state); const nv = (await db().all('SELECT id FROM driver_verification WHERE visit_id=?', [v])).length;
      h('R3 cancel|verify', rs.map(cm).join(' | ') + ' visit=' + vs + ' ver=' + nv); if (vs === 'cancelled' && nv) bad.push('R3#' + i + ' cancelled visit with a driver_verification ' + rs.map(cm)); }
    REC.dataRACE = hist; note('RACE ' + JSON.stringify(hist));
    check('RACE', 'no reservation / verification / live reservation ever lands on a cancelled visit, 0 5xx, 0 40P01 (' + R + ' rounds x 3)', bad.length === 0, bad.slice(0, 5).join(' | '));
  });

  it('IDEM NF-30 residual: case-variant path id + same Idempotency-Key', async () => {
    const res: string[] = []; const fnd: string[] = []; const bad: string[] = [];
    const putPlan = async (sid: string, stu: string, method: string) => { const s = await db().get('SELECT school_date FROM dismissal_session WHERE id=?', [sid]); const d = String(s.school_date instanceof Date ? s.school_date.toISOString() : s.school_date).slice(0, 10);
      const ex = await db().get('SELECT id FROM pickup_plan WHERE school_id=? AND student_id=? AND plan_date=?', [OAK, stu, d]); if (ex) await db().run('UPDATE pickup_plan SET method=? WHERE id=?', [method, ex.id]); else await db().run('INSERT INTO pickup_plan (id,tenant_id,school_id,student_id,plan_date,method,version) VALUES (?,?,?,?,?,?,1)', [randomUUID(), IDS.tenant, OAK, stu, d, method]); };
    type S = { name: string; action: string; setup: () => Promise<any>; url: (s: any, up: boolean) => string; body: (s: any, alt?: boolean) => any; actor: string; entity: (s: any) => string; effect: (s: any) => Promise<string> };
    const SC: S[] = [
      { name: 'mark-absent', action: 'dismissal.marked_absent', actor: TEACH, setup: async () => { const sid = await newSession('STANDARD'); return { sid, d: await dis(sid, ALICE) }; }, url: (s, up) => '/v1/dismissals/' + (up ? s.d.id.toUpperCase() : s.d.id) + '/mark-absent', body: (s, alt) => alt ? { expectedVersion: s.d.version + 7 } : { expectedVersion: s.d.version }, entity: (s) => s.d.id, effect: async (s) => { const r = await db().get('SELECT state, version FROM student_dismissal WHERE id=?', [s.d.id]); return r.state + '/v' + r.version; } },
      { name: 'dismiss-other', action: 'dismissal.dismissed_other_method', actor: TEACH, setup: async () => { const sid = await newSession('STANDARD'); await putPlan(sid, BOB, 'bus'); return { sid, d: await dis(sid, BOB) }; }, url: (s, up) => '/v1/dismissals/' + (up ? s.d.id.toUpperCase() : s.d.id) + '/dismiss-other-method', body: (s, alt) => ({ expectedVersion: s.d.version, method: alt ? 'walker' : 'bus' }), entity: (s) => s.d.id, effect: async (s) => { const r = await db().get('SELECT state, version, other_method FROM student_dismissal WHERE id=?', [s.d.id]); return r.state + '/v' + r.version + '/' + r.other_method; } },
      { name: 'revert', action: 'dismissal.disposition_reverted', actor: ADM, setup: async () => { const sid = await newSession('STANDARD'); await must(await markAbsent(sid, ALICE), 'absent'); return { sid, d: await dis(sid, ALICE) }; }, url: (s, up) => '/v1/dismissals/' + (up ? s.d.id.toUpperCase() : s.d.id) + '/revert', body: (s, alt) => ({ expectedVersion: s.d.version, reasonCode: alt ? 'plan_changed' : 'recorded_in_error' }), entity: (s) => s.d.id, effect: async (s) => { const r = await db().get('SELECT state, version FROM student_dismissal WHERE id=?', [s.d.id]); return r.state + '/v' + r.version; } },
      { name: 'cancel(control,fixed)', action: 'visit.cancelled', actor: RCC, setup: async () => { const sid = await newSession('STANDARD'); const v = await visit(sid, [J]); await must(await markAbsent(sid), 'absent'); return { sid, v, ver: await vVer(v) }; }, url: (s, up) => '/v1/visits/' + (up ? s.v.toUpperCase() : s.v) + '/cancel', body: (s, alt) => ({ expectedVersion: s.ver, reasonCode: alt ? 'false_detection' : 'all_students_non_car' }), entity: (s) => s.v, effect: async (s) => { const r = await vRow(s.v); return r.state + '/v' + r.version; } },
    ];
    const cnt = async (action: string, ent: string) => [(await db().all('SELECT id FROM audit_event WHERE action=? AND lower(entity_id)=?', [action, ent.toLowerCase()])).length, (await db().all('SELECT event_id FROM outbox_event WHERE event_type=? AND lower(aggregate_id)=?', [action, ent.toLowerCase()])).length];
    const idemT = async (ent: string) => (await db().all('SELECT target FROM idempotency_record WHERE lower(target)=?', [ent.toLowerCase()])).map((x: any) => String(x.target));
    const rounds = DRIVER === 'pg' ? 12 : 2;
    for (const sc of SC) {
      { const s = await sc.setup(); const k = randomUUID(); const r1 = await post(sc.url(s, true), sc.actor, sc.body(s), k); const r2 = await post(sc.url(s, false), sc.actor, sc.body(s), k); const [na_, no_] = await cnt(sc.action, sc.entity(s)); const t = await idemT(sc.entity(s));
        res.push(sc.name + ' seq UPPER->lower same key same body: ' + cm(r1) + ' then ' + cm(r2) + (js(r2).replay ? '(replay)' : '') + ' audit=' + na_ + ' outbox=' + no_ + ' effect=' + await sc.effect(s) + ' targets=' + JSON.stringify(t));
        if (r1.statusCode === 200 && (na_ !== 1 || no_ !== 1)) bad.push(sc.name + ' seq duplicate effect a=' + na_ + ' o=' + no_);
        if (r1.statusCode !== 200) fnd.push(sc.name + ': UPPER-case path id not accepted/canonicalized on ' + DRIVER + ' (' + cm(r1) + '); Coordinator ruling 1:26 AM CT: canonical ids on EVERY driver incl. sql.js');
        if (r1.statusCode === 200 && !(r2.statusCode === 200 && na_ === 1 && no_ === 1)) fnd.push(sc.name + ': case-variant retry of the same key is not answered as a replay (' + cm(r2) + ', audit=' + na_ + ')');
        if (t.some((x) => /[A-F]/.test(x))) fnd.push(sc.name + ': non-canonical idempotency.target stored'); }
      { const s = await sc.setup(); const k = randomUUID(); const r1 = await post(sc.url(s, true), sc.actor, sc.body(s), k); const r2 = await post(sc.url(s, false), sc.actor, sc.body(s, true), k); const [na_, no_] = await cnt(sc.action, sc.entity(s));
        res.push(sc.name + ' seq UPPER->lower same key DIFFERENT body: ' + cm(r1) + ' then ' + cm(r2) + ' audit=' + na_ + ' outbox=' + no_ + ' effect=' + await sc.effect(s));
        if (na_ > 1 || no_ > 1) bad.push(sc.name + ' diff-body duplicate a=' + na_ + ' o=' + no_);
        if (r1.statusCode === 200 && js(r2).code !== 'IDEMPOTENCY_KEY_REUSE') fnd.push(sc.name + ': same key + different body across case is not IDEMPOTENCY_KEY_REUSE (' + cm(r2) + ')'); }
      const hh: Record<string, number> = {};
      for (let i = 0; i < rounds; i++) { const s = await sc.setup(); const k = randomUUID(); const rs = await Promise.all([post(sc.url(s, true), sc.actor, sc.body(s), k), post(sc.url(s, false), sc.actor, sc.body(s), k)]); no5xx(rs, 'IDEM ' + sc.name);
        const [na_, no_] = await cnt(sc.action, sc.entity(s)); const wins = rs.filter((r) => r.statusCode === 200).length; const key = rs.map(cm).sort().join('+') + ' a=' + na_ + ' o=' + no_; hh[key] = (hh[key] ?? 0) + 1;
        if (na_ > 1 || no_ > 1 || rs.some((r) => r.statusCode >= 500)) bad.push(sc.name + ' concurrent duplicate/5xx ' + key); if (wins === 1 && rs.some((r) => r.statusCode === 409)) fnd.push(sc.name + ': concurrent UPPER||lower same key: loser gets a domain 409 instead of the replay (' + key + ')'); }
      res.push(sc.name + ' concurrent UPPER||lower same key x' + rounds + ': ' + JSON.stringify(hh));
    }
    REC.dataIDEM = res; note('IDEM ' + JSON.stringify(res));
    check('IDEM-EFFECT', 'case-variant same-key requests never produce a second effect / second audit / second outbox row, 0 5xx (' + bad.length + ')', bad.length === 0, bad.join(' | '));
    gate('NF-30-IDEM', 'case-variant path id: canonical idempotency.target, replay and IDEMPOTENCY_KEY_REUSE semantics hold (' + [...new Set(fnd)].length + ')', fnd.length === 0, [...new Set(fnd)].join(' | '));
  });
});
