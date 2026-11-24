import {pickupPersonFixture} from './helpers/pickupPersonFixture.js';
/** P2-123d repro-first: sessions/reopen, dispositions and return-to-class. */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}


const J = IDS.studentJordan;
let gSeq = 0x10;
const newUserId = () => `33333333-3333-4333-8333-33333123${(gSeq++).toString(16).padStart(4, '0')}`;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

for (const driver of TEST_DRIVERS) {
 describe(`P2-123d session/release recovery (${driver})`,{concurrency:1},()=>{
 let db:DbClient; let app:FastifyInstance;
    const isSqlite = () => db.driver === 'sqljs';
    const post = (url: string, actor: string, body: unknown, idem = randomUUID()) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, idem), payload: body as object });
    const count = async (sql: string, p: unknown[] = []) => Number((await db.get<{ c: number }>(sql, p as never))?.c ?? 0);
    const snapshot = async () => JSON.stringify({
      reservations: await db.all(`SELECT id, release_commit_id FROM release_reservation ORDER BY id`),
      delegations: await db.all(`SELECT id, state, version, consumption_release_commit_id FROM delegation ORDER BY id`),
      dismissals: await db.all(`SELECT id, state, version, visit_id, release_commit_id FROM student_dismissal ORDER BY id`),
      party: await count(`SELECT COUNT(*) AS c FROM visit_party`),
      audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
      outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
      idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
    });
    const handedOverToday = () => count(
      `SELECT COUNT(*) AS c FROM student_dismissal d JOIN dismissal_session s ON s.id = d.session_id
       WHERE d.student_id = ? AND d.state = 'handed_over' AND s.school_date = ?`, [J, SEED_SCHOOL_DATE]);
    const committedToday = () => count(
      `SELECT COUNT(*) AS c FROM release_reservation r JOIN dismissal_session s ON s.id = r.session_id
       WHERE r.student_id = ? AND r.release_commit_id IS NOT NULL AND s.school_date = ?`, [J, SEED_SCHOOL_DATE]);
    const log: string[] = [];
    const rec = (step: string, r: { statusCode: number; body: string }) => {
      let code: unknown = null;
      try { code = JSON.parse(r.body).code ?? null; } catch { /* non-json */ }
      log.push(`${step} -> ${r.statusCode}${code ? ' ' + code : ''}`);
    };
    /** Exact 409 ALREADY_CONSUMED ErrorBody and zero writes. */
    async function refused(r: { statusCode: number; body: string; json: () => any }, before: string, what: string) {
      assert.equal(r.statusCode, 409, `${what}: ${r.body}`);
      const b = r.json();
      assert.deepEqual(Object.keys(b).sort(), ['code', 'message', 'requestId'], what);
      assert.equal(b.code, 'ALREADY_CONSUMED', what);
      assert.equal(typeof b.message, 'string');
      assert.equal(await snapshot(), before, `${what} wrote something`);
    }

    async function newGuardian() {
      const id = newUserId();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-116b guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${isSqlite() ? 'permissions_json' : 'permissions'}, effective_from, effective_to, restriction_ref)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z' /* KEEP: relationship effective_from, not a session schoolDate */, NULL, NULL)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, id, J, isSqlite() ? JSON.stringify(['view_today', 'create_delegation']) : ['view_today', 'create_delegation']],
      );
      return id;
    }
    async function newSession(mode: 'STANDARD' | 'ENHANCED_SECURITY') {
      const id = randomUUID();
      await db.run(
        `INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, ?, 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, SEED_SCHOOL_DATE, mode],
      );
      return id;
    }
    /** A visit holding Jordan in `session`, plus Jordan's ready_for_pickup dismissal there bound to it. */
    async function visitWithDismissal(session: string) {
      const visit = randomUUID();
      await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [visit, IDS.tenant, IDS.schoolOak, session]);
      await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [visit, J]);
      await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [session, J]);
      const dis = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`,
        [dis, IDS.tenant, IDS.schoolOak, session, J, visit],
      );
      return { session, visit, dis };
    }
    const verify = async (visitId: string) =>
      db.run(`INSERT INTO driver_verification (id, visit_id, verifier_user_id, method, person_ref, authorization_revision) VALUES (?, ?, ?, 'staff_visual_id', ?, 1)`, [randomUUID(), visitId, IDS.userOakVerifier, await pickupPersonFixture(db,visitId)]);
    const arrive = (visit: string, g: string) =>
      post(`/v1/visits/${visit}/guardian-arrival`, IDS.userOakRcc, { studentId: J, guardianUserId: g });
    const vReserve = (v: { visit: string; session: string }, extra: Record<string, unknown> = {}) =>
      post(`/v1/visits/${v.visit}/students/${J}/reserve-release`, IDS.userOakRcc, { sessionId: v.session, edgeEpoch: 1, ...extra });
    const rCommit = (reservationId: string) => post(`/v1/release-reservations/${reservationId}/commit-consumption`, IDS.userOakRcc, {});
    const handoff = (v: { visit: string; dis: string }, extra: Record<string, unknown> = {}) =>
      post(`/v1/dismissals/${v.dis}/handoff`, IDS.userOakRcc, { expectedVersion: 1, visitId: v.visit, ...extra });
    const confirm = (v: { dis: string }, releaseCommitId: string, expectedVersion = 2) =>
      post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`, IDS.userOakRcc, { expectedVersion, releaseCommitId });
    async function newDelegation() {
      const creator = await newGuardian();
      const id = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2116b Delegate', '+15555551150', ?, ?, ?, ?, 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, J, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator],
      );
      return id;
    }
    async function qrValidate(del: string, visit: string) {
      const token = `tok-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z' /* KEEP: far-future QR expiry, not a session schoolDate */, 1)`, [randomUUID(), del, hash(token)]);
      const v = await post('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: visit });
      assert.equal(v.statusCode, 200, v.body);
      assert.equal(v.json().valid, true, v.body);
    }
    /** Remove Jordan's release state from earlier tests so each test starts with no release today. */
    async function resetJordan() {
      await db.run(`DELETE FROM release_reservation WHERE student_id = ?`, [J]);
      await db.run(`DELETE FROM student_dismissal WHERE student_id = ? AND session_id <> ?`, [J, IDS.sessionOakEnhanced]);
      await db.run(`UPDATE student_dismissal SET state = 'expected', release_commit_id = NULL WHERE student_id = ? AND session_id = ?`, [J, IDS.sessionOakEnhanced]);
      await db.run(`UPDATE dismissal_session SET status = 'closed' WHERE school_id = ? AND id <> ? AND status = 'active'`, [IDS.schoolOak, IDS.sessionOakEnhanced]);
    }
    /** Guardian arrived + verified at a fresh visit in `session`. */
    async function guardianAt(session: string, g?: string) {
      const guardian = g ?? (await newGuardian());
      const v = await visitWithDismissal(session);
      const a = await arrive(v.visit, guardian);
      rec(`arrival ${session.slice(0, 4)}`, a);
      assert.ok(a.statusCode === 200 || a.statusCode === 201, a.body);
      await verify(v.visit);
      return { ...v, g: guardian };
    }



 before(async()=>{db=await openTestDb(driver);app=await buildApp(db);await app.ready();});
 after(async()=>{await app.close();await db.close();});
 const start=(id:string)=>post(`/v1/sessions/${id}/start`,IDS.userOakAdmin,{expectedVersion:1});
 async function draft(date = schoolDateOffset(1)) { const id=randomUUID(); await db.run(`INSERT INTO dismissal_session (id,tenant_id,school_id,school_date,mode,policy_revision,status,version) VALUES (?,?,?,?,'STANDARD',1,'draft',1)`,[id,IDS.tenant,IDS.schoolOak,date]);return id; }
 async function releaseGuardian(){await resetJordan();const v=await guardianAt(IDS.sessionOakEnhanced);const r=await vReserve(v);assert.equal(r.statusCode,200,r.body);const ckey=randomUUID();const c=await post(`/v1/release-reservations/${r.json().reservationId}/commit-consumption`,IDS.userOakRcc,{},ckey);assert.equal(c.statusCode,200,c.body);await verify(v.visit);const hkey=randomUUID();const h=await post(`/v1/dismissals/${v.dis}/handoff`,IDS.userOakRcc,{expectedVersion:1,visitId:v.visit},hkey);assert.equal(h.statusCode,200,h.body);return {...v,rid:r.json().reservationId as string,cid:c.json().releaseCommitId as string,ckey,hkey};}
 const rtc=(v:{dis:string},extra:Record<string,unknown>={})=>post(`/v1/dismissals/${v.dis}/return-to-class`,IDS.userOakRcc,{expectedVersion:2,reason:'Synthetic return to classroom',responsibleStaffId:IDS.userOakTeacher,...extra});
 async function unavailable(r:Awaited<ReturnType<typeof post>>){assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,'STUDENT_UNAVAILABLE',r.body);}
 it('seed has no duplicate active school/local-date sessions (preflight only)',async()=>{const duplicates=await db.all(`SELECT school_id,school_date,COUNT(*) AS c FROM dismissal_session WHERE status IN ('active','reopened') GROUP BY school_id,school_date HAVING COUNT(*) > 1`);console.log(`P2-123d seed duplicate preflight ${driver}: ${JSON.stringify(duplicates)}`);assert.equal(duplicates.length,0);});
 it('one active per school/date: second start409 SESSION_DATE_ACTIVE',async()=>{const a=await draft(),b=await draft();assert.equal((await start(a)).statusCode,200);const r=await start(b);assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,'SESSION_DATE_ACTIVE');await db.run(`UPDATE dismissal_session SET status = 'closed' WHERE id = ?`,[a]);});
 it('DB constraint rejects direct duplicate active insert',async()=>{const a=await draft(schoolDateOffset(2)),b=await draft(schoolDateOffset(2));await db.run(`UPDATE dismissal_session SET status = 'active' WHERE id = ?`,[a]);await assert.rejects(()=>db.run(`UPDATE dismissal_session SET status = 'active' WHERE id = ?`,[b]));await db.run(`UPDATE dismissal_session SET status = 'closed' WHERE id = ?`,[a]);});
 it('pg race:12 rounds competing starts; exactly one200 one409, one active row',async()=>{for(let i=0;i<12;i++){const date=schoolDateOffset(7 + i),a=await draft(date),b=await draft(date);const rs=await Promise.all([start(a),start(b)]);assert.deepEqual(rs.map(r=>r.statusCode).sort(),[200,409]);assert.equal(rs.find(r=>r.statusCode===409)?.json().code,'SESSION_DATE_ACTIVE');}});
 it('reopen Other requires trim(explanation)>=10 before writes',async()=>{const id=await draft(schoolDateOffset(3));await db.run(`UPDATE dismissal_session SET status = 'closed' WHERE id = ?`,[id]);const r=await post(`/v1/sessions/${id}/reopen`,IDS.userOakAdmin,{expectedVersion:1,reason:'Other',reasonExplanation:'  '});assert.equal(r.statusCode,422,r.body);assert.equal(r.json().code,'REASON_EXPLANATION_REQUIRED');});
 for(const state of ['absent','dismissed_other_method']){
  it(`${state}: both reserve routes, both commits, handoff and confirm refuse STUDENT_UNAVAILABLE`,async()=>{
    await resetJordan();const v=await guardianAt(IDS.sessionOakEnhanced);const r=await vReserve(v);assert.equal(r.statusCode,200,r.body);
    await db.run(`UPDATE student_dismissal SET state = ? WHERE id = ?`,[state,v.dis]);
    await unavailable(await vReserve(v));await unavailable(await rCommit(r.json().reservationId));await unavailable(await handoff(v));await unavailable(await confirm(v,randomUUID(),1));
    await resetJordan();const dv=await visitWithDismissal(IDS.sessionOakEnhanced);const del=await newDelegation();await qrValidate(del,dv.visit);const body={studentId:J,sessionId:dv.session,visitId:dv.visit,authorizationRevision:1,edgeEpoch:1};const dr=await post(`/v1/delegations/${del}/reserve-release`,IDS.userOakRcc,body);assert.equal(dr.statusCode,200,dr.body);
    await db.run(`UPDATE student_dismissal SET state = ? WHERE id = ?`,[state,dv.dis]);
    await unavailable(await post(`/v1/delegations/${del}/reserve-release`,IDS.userOakRcc,body));await unavailable(await post(`/v1/delegations/${del}/commit-consumption`,IDS.userOakRcc,{reservationId:dr.json().reservationId}));
  });
 }
 it('return-to-class atomically invalidates old commit, preserves history, fresh guardian authorization required',async()=>{const v=await releaseGuardian();const r=await rtc(v);assert.equal(r.statusCode,200,r.body);assert.equal(r.json().state,'expected');assert.equal(r.json().releasePermissionInvalidated,true);const row=await db.get<{release_commit_id:string|null}>(`SELECT release_commit_id FROM student_dismissal WHERE id = ?`,[v.dis]);assert.equal(row?.release_commit_id,null);const old=await rCommit(v.rid);assert.equal(old.statusCode,409,old.body);const physical=await confirm(v,v.cid,3);assert.equal(physical.statusCode,409,physical.body);assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'dismissal_return_to_class' AND entity_id = ?`,[v.dis]),1);});
 it('physical handoff can never be returned or erased',async()=>{const v=await releaseGuardian();assert.equal((await confirm(v,v.cid)).statusCode,200);const before=await snapshot();const r=await rtc(v,{expectedVersion:3});assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,'HANDOFF_ALREADY_CONFIRMED');assert.equal(await snapshot(),before);});
 it('pg race:12 rounds return-to-class versus physical confirm, one winner and no erased handoff',async()=>{for(let i=0;i<12;i++){const v=await releaseGuardian();const rs=await Promise.all([rtc(v),confirm(v,v.cid)]);assert.deepEqual(rs.map(r=>r.statusCode).sort(),[200,409],rs.map(r=>r.body).join('\n'));const row=await db.get<{state:string;release_commit_id:string|null}>(`SELECT state,release_commit_id FROM student_dismissal WHERE id = ?`,[v.dis]);assert.ok(row?.state==='expected'||row?.state==='handed_over');if(row?.state==='handed_over')assert.equal(row.release_commit_id,v.cid);}});

 it('P2-120b padded short explanation is refused before session reads and no idempotency record stored',async()=>{
  for(const explanation of ['   ab      ','123456789','          ']){
    const before=await count(`SELECT COUNT(*) AS c FROM idempotency_record`);const r=await post(`/v1/sessions/${randomUUID()}/reopen`,IDS.userOakAdmin,{expectedVersion:1,reason:'Other',reasonExplanation:explanation});assert.equal(r.statusCode,422,r.body);assert.equal(r.json().code,'REASON_EXPLANATION_REQUIRED');assert.equal(await count(`SELECT COUNT(*) AS c FROM idempotency_record`),before);
  }
 });

 async function closedWithReport(date:string){const id=await draft(date);await db.run(`UPDATE dismissal_session SET status = 'closed' WHERE id = ?`,[id]);const report=randomUUID();await db.run(`INSERT INTO session_closure_report (id,tenant_id,school_id,session_id,closed_by,session_version,report_json) VALUES (?,?,?,?,?,1,?)`,[report,IDS.tenant,IDS.schoolOak,id,IDS.userOakAdmin,JSON.stringify({synthetic:true,preserved:'original'})]);return {id,report};}
 it('audited Other reopen preserves original closure report; reopened session occupies operational slot',async()=>{const v=await closedWithReport(schoolDateOffset(4));const before=JSON.stringify(await db.all(`SELECT * FROM session_closure_report WHERE session_id = ?`,[v.id]));const r=await post(`/v1/sessions/${v.id}/reopen`,IDS.userOakAdmin,{expectedVersion:1,reason:'Other',reasonExplanation:'1234567890'});assert.equal(r.statusCode,200,r.body);assert.equal(JSON.stringify(await db.all(`SELECT * FROM session_closure_report WHERE session_id = ?`,[v.id])),before);const audit=await db.get<{reason:string}>(`SELECT reason FROM audit_event WHERE entity_id = ? AND action = 'session_reopen'`,[v.id]);assert.ok(audit?.reason.includes('1234567890'));const b=await draft(schoolDateOffset(4));const blocked=await start(b);assert.equal(blocked.statusCode,409,blocked.body);assert.equal(blocked.json().code,'SESSION_DATE_ACTIVE');});
 it('pg race: two audited reopens on same date preserve both reports, exactly one operational session',async()=>{const a=await closedWithReport(schoolDateOffset(5)),b=await closedWithReport(schoolDateOffset(5));const rs=await Promise.all([a,b].map(v=>post(`/v1/sessions/${v.id}/reopen`,IDS.userOakAdmin,{expectedVersion:1,reason:'Reconciliation found a late correction'})));assert.deepEqual(rs.map(r=>r.statusCode).sort(),[200,409],rs.map(r=>r.body).join('\n'));assert.equal(await count(`SELECT COUNT(*) AS c FROM session_closure_report WHERE id IN (?,?)`,[a.report,b.report]),2);});
 it('return-to-class refuses cached old permission; same visit can obtain genuinely fresh guardian authorization',async()=>{const v=await releaseGuardian();assert.equal((await rtc(v)).statusCode,200);for(const r of [await post(`/v1/release-reservations/${v.rid}/commit-consumption`,IDS.userOakRcc,{},v.ckey),await post(`/v1/dismissals/${v.dis}/handoff`,IDS.userOakRcc,{expectedVersion:1,visitId:v.visit},v.hkey)]){assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,'RESERVATION_EXPIRED');}const history=await db.get<{invalidated_release_commit_id:string}>(`SELECT invalidated_release_commit_id FROM release_reservation WHERE id = ?`,[v.rid]);assert.equal(history?.invalidated_release_commit_id,v.cid);
 // Synthetic classroom-readiness fixture only; all NEW pickup authorization runs through the real API.
 await db.run(`UPDATE student_dismissal SET state = 'ready_for_pickup' WHERE id = ?`,[v.dis]);const nr=await vReserve(v);assert.equal(nr.statusCode,200,nr.body);assert.notEqual(nr.json().reservationId,v.rid);const nc=await rCommit(nr.json().reservationId);assert.equal(nc.statusCode,200,nc.body);assert.notEqual(nc.json().releaseCommitId,v.cid);const stale=await post(`/v1/dismissals/${v.dis}/handoff`,IDS.userOakRcc,{expectedVersion:3,visitId:v.visit});assert.equal(stale.statusCode,403,stale.body);await verify(v.visit);const h=await post(`/v1/dismissals/${v.dis}/handoff`,IDS.userOakRcc,{expectedVersion:3,visitId:v.visit});assert.equal(h.statusCode,200,h.body);assert.equal((await confirm(v,nc.json().releaseCommitId,4)).statusCode,200);
 });
 it('delegated return-to-class preserves consumed grant history; old presentation/reserve/commit cannot revive it',async()=>{await resetJordan();const v=await visitWithDismissal(IDS.sessionOakEnhanced);const del=await newDelegation();await qrValidate(del,v.visit);const dr=await post(`/v1/delegations/${del}/reserve-release`,IDS.userOakRcc,{studentId:J,sessionId:v.session,visitId:v.visit,authorizationRevision:1,edgeEpoch:1});assert.equal(dr.statusCode,200,dr.body);const c=await post(`/v1/delegations/${del}/commit-consumption`,IDS.userOakRcc,{reservationId:dr.json().reservationId});assert.equal(c.statusCode,200,c.body);await verify(v.visit);const h=await handoff(v,{delegationId:del});assert.equal(h.statusCode,200,h.body);assert.equal((await rtc(v)).statusCode,200);const grant=await db.get<{state:string;consumption_release_commit_id:string}>(`SELECT state,consumption_release_commit_id FROM delegation WHERE id = ?`,[del]);assert.equal(grant?.state,'consumed');assert.equal(grant?.consumption_release_commit_id,c.json().releaseCommitId);
 const token=`tok-${randomUUID()}`;await db.run(`INSERT INTO qr_presentation (id,delegation_id,nonce_hash,expires_at,key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z' /* KEEP: far-future QR expiry, not a session schoolDate */,1)`,[randomUUID(),del,hash(token)]);const q=await post('/v1/qr-presentations/validate',IDS.userOakVerifier,{opaqueToken:token,visitId:v.visit});assert.equal(q.statusCode,200,q.body);assert.equal(q.json().valid,false);assert.equal((await post(`/v1/delegations/${del}/commit-consumption`,IDS.userOakRcc,{reservationId:dr.json().reservationId})).statusCode,409);
 });

 it('closed dated session requires reopen, not a replacement start',async()=>{const old=await closedWithReport(schoolDateOffset(6));const replacement=await draft(schoolDateOffset(6));const r=await start(replacement);assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,'INVALID_STATE');assert.equal((await db.get<{status:string}>(`SELECT status FROM dismissal_session WHERE id = ?`,[old.id]))?.status,'closed');});
 it('reserve revalidates disposition after initial availability read',async()=>{
  await resetJordan();const v=await guardianAt(IDS.sessionOakEnhanced);const original=db.get.bind(db);let armed=true;
  db.get=(async(sql:string,params?:unknown[])=>{const row=await original(sql,params as never);if(armed&&sql.includes('JOIN dismissal_session current_session')){armed=false;await db.run(`UPDATE student_dismissal SET state = 'absent' WHERE id = ?`,[v.dis]);}return row;}) as DbClient['get'];
  try{await unavailable(await vReserve(v));assert.equal(await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE student_id = ?`,[J]),0);}finally{db.get=original;}
 });
 it('return-to-class lost-ack replay is one audited effect and changed body refuses reuse',async()=>{
 const v=await releaseGuardian(),key=randomUUID(),url=`/v1/dismissals/${v.dis}/return-to-class`,body={expectedVersion:2,reason:'Synthetic return to classroom',responsibleStaffId:IDS.userOakTeacher};
 const first=await post(url,IDS.userOakRcc,body,key);assert.equal(first.statusCode,200,first.body);const replay=await post(url,IDS.userOakRcc,body,key);assert.equal(replay.statusCode,200,replay.body);assert.deepEqual(replay.json(),first.json());assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'dismissal_return_to_class' AND entity_id = ?`,[v.dis]),1);const changed=await post(url,IDS.userOakRcc,{...body,reason:'Different return reason'},key);assert.equal(changed.statusCode,409,changed.body);assert.equal(changed.json().code,'IDEMPOTENCY_KEY_REUSE');
 });
 it('return-to-class keeps role/school/named-staff/version checks, no side effects on refusal',async()=>{
 const v=await releaseGuardian(),url=`/v1/dismissals/${v.dis}/return-to-class`,body={expectedVersion:2,reason:'Synthetic security control',responsibleStaffId:IDS.userOakTeacher},before=await snapshot();
 const cases=[await post(url,IDS.userOakGuardianAvery,body),await app.inject({method:'POST',url,headers:authHeaders(IDS.userPineRcc,IDS.schoolPine,randomUUID()),payload:body}),await post(url,IDS.userOakRcc,{...body,responsibleStaffId:IDS.userOakGuardianAvery}),await post(url,IDS.userOakRcc,{...body,expectedVersion:999})];
 assert.deepEqual(cases.map(r=>r.statusCode),[403,404,422,409],cases.map(r=>r.body).join('\n'));assert.equal(cases[0].json().code,'ROLE_DENIED');assert.equal(cases[1].json().code,'DISMISSAL_NOT_FOUND');assert.equal(cases[2].json().code,'RESPONSIBLE_STAFF_INVALID');assert.equal(await snapshot(),before);
 });
 it('return-to-class rejects old verification even with exactly tied clock timestamps',async()=>{
 const v=await releaseGuardian();assert.equal((await rtc(v)).statusCode,200);const party=await db.get<{recorded_at:unknown}>(`SELECT recorded_at FROM visit_party WHERE visit_id = ? AND student_id = ?`,[v.visit,J]);
 // Deterministic synthetic clock tie: old evidence must not become fresh just because millisecond dates tie.
 await db.run(`UPDATE driver_verification SET recorded_at = ? WHERE visit_id = ?`,[party!.recorded_at as string,v.visit]);await db.run(`UPDATE student_dismissal SET state = 'ready_for_pickup' WHERE id = ?`,[v.dis]);const r=await vReserve(v);assert.equal(r.statusCode,200,r.body);assert.equal((await rCommit(r.json().reservationId)).statusCode,200);const h=await post(`/v1/dismissals/${v.dis}/handoff`,IDS.userOakRcc,{expectedVersion:3,visitId:v.visit});assert.equal(h.statusCode,403,h.body);await verify(v.visit);assert.equal((await post(`/v1/dismissals/${v.dis}/handoff`,IDS.userOakRcc,{expectedVersion:3,visitId:v.visit})).statusCode,200);
 });
 });
}
