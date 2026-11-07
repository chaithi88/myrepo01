/** NF-14 / PF-2 existing recorded-party binding. No new authorized_driver API. */
import {before,after,describe,it} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import type {FastifyInstance} from 'fastify';
import type {DbClient} from '../src/db/client.js';
import {buildApp} from '../src/app.js';
import {IDS} from '../src/db/ids.js';
import {SEED_SCHOOL_DATE} from '../src/db/seed.js';
import {authHeaders} from './helpers/authHeaders.js';
import {TEST_DRIVERS,openTestDb} from './helpers/testDrivers.js';
for(const driver of TEST_DRIVERS) describe(`P2-123c Standard C1 and RF-5 (${driver})`,{concurrency:1},()=>{
 let db:DbClient,app:FastifyInstance;
 before(async()=>{db=await openTestDb(driver);assert.equal(db.driver,driver);app=await buildApp(db);await app.ready();});
 after(async()=>{await app.close();await db.close();});
 const J=IDS.studentJordan,S=IDS.sessionOakEnhanced;
 const post=(url:string,payload:object,key=randomUUID(),actor=IDS.userOakVerifier)=>app.inject({method:'POST',url,headers:authHeaders(actor,IDS.schoolOak,key),payload});
 async function count(sql:string,args:unknown[]=[]){return Number((await db.get<{c:number}>(sql,args as never))?.c);}
 async function snapshot(){return JSON.stringify({verifications:await db.all(`SELECT * FROM driver_verification ORDER BY id`),audit:await db.all(`SELECT * FROM audit_event ORDER BY id`),idem:await db.all(`SELECT * FROM idempotency_record ORDER BY actor_id,route,target,key`),party:await db.all(`SELECT * FROM visit_party ORDER BY id`)});}
 async function fixture(kind:'guardian'|'delegate'|'none'='guardian'){
  await db.run(`DELETE FROM release_reservation WHERE student_id = ?`,[J]);await db.run(`DELETE FROM student_dismissal WHERE student_id = ?`,[J]);
  const visit=randomUUID(),dis=randomUUID(),g=randomUUID();
  await db.run(`INSERT INTO app_user(id,display_name,email) VALUES (?,'P2-123c guardian',?)`,[g,`${g}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership(id,tenant_id,school_id,user_id,${driver==='sqljs'?'roles_json':'roles'}) VALUES (?,?,?,?,?)`,[randomUUID(),IDS.tenant,IDS.schoolOak,g,driver==='sqljs'?JSON.stringify(['guardian']):['guardian']]);
  const col=driver==='sqljs'?'permissions_json':'permissions';
  await db.run(`INSERT INTO guardian_student_relationship(id,tenant_id,school_id,guardian_user_id,student_id,source,${col},effective_from) VALUES (?,?,?,?,?,'school_roster',?,'2026-01-01T00:00:00.000Z')`,[randomUUID(),IDS.tenant,IDS.schoolOak,g,J,driver==='sqljs'?JSON.stringify(['view_today','create_delegation']):['view_today','create_delegation']]);
  await db.run(`INSERT INTO vehicle_visit(id,tenant_id,school_id,session_id,lane_id,state,version) VALUES (?,?,?,?,'L1','queued',1)`,[visit,IDS.tenant,IDS.schoolOak,S]);
  await db.run(`INSERT INTO visit_student(visit_id,student_id) VALUES (?,?)`,[visit,J]);
  await db.run(`INSERT INTO student_dismissal(id,tenant_id,school_id,session_id,student_id,visit_id,state,version) VALUES (?,?,?,?,?,?,'ready_for_pickup',1)`,[dis,IDS.tenant,IDS.schoolOak,S,J,visit]);
  let person=g,delegation:string|null=null,savedToken:string|null=null;
  if(kind==='guardian'){
   const r=await post(`/v1/visits/${visit}/guardian-arrival`,{studentId:J,guardianUserId:g});assert.equal(r.statusCode,200,r.body);
  }else if(kind==='delegate'){
   delegation=randomUUID();person=delegation;const token=`opaque-${randomUUID()}`,now=Date.now();
   await db.run(`INSERT INTO delegation(id,tenant_id,school_id,student_id,delegate_name,delegate_contact,school_date,window_start,window_end,creator_user_id,authorization_revision,state,version) VALUES (?,?,?,?,'Synthetic actual delegate','synthetic.invalid',?,?,?,?,1,'active',1)`,[delegation,IDS.tenant,IDS.schoolOak,J,SEED_SCHOOL_DATE,new Date(now-3600000).toISOString(),new Date(now+3600000).toISOString(),g]);
   await db.run(`INSERT INTO qr_presentation(id,delegation_id,nonce_hash,expires_at,key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`,[randomUUID(),delegation,createHash('sha256').update(token).digest('hex')]);
   savedToken=token;const r=await post('/v1/qr-presentations/validate',{opaqueToken:token,visitId:visit});assert.equal(r.statusCode,200,r.body);assert.equal(r.json().valid,true,r.body);
  }
  return {visit,dis,g,person,delegation,token:kind==='delegate'?savedToken:null};
 }
 type F=Awaited<ReturnType<typeof fixture>>;
 const body=(person:string)=>({driverPersonId:person,approvedMethod:'staff_visual_id_check',authorizationRevision:1,expectedVersion:1});
 const verify=(v:F,person=v.person,key=randomUUID())=>post(`/v1/visits/${v.visit}/driver-verifications`,body(person),key);
 async function commit(v:F){const r=await post(`/v1/visits/${v.visit}/students/${J}/reserve-release`,{sessionId:S,edgeEpoch:1},randomUUID(),IDS.userOakRcc);assert.equal(r.statusCode,200,r.body);const c=await post(`/v1/release-reservations/${r.json().reservationId}/commit-consumption`,{},randomUUID(),IDS.userOakRcc);assert.equal(c.statusCode,200,c.body);return c.json().releaseCommitId;}
 const handoff=(v:F,verificationId?:string)=>post(`/v1/dismissals/${v.dis}/handoff`,{expectedVersion:1,visitId:v.visit,...(verificationId?{verificationId}:{})},randomUUID(),IDS.userOakRcc);
 async function ineligible(v:F,why='restricted'){
  if(why==='unlinked') await db.run(`UPDATE guardian_student_relationship SET effective_to = '2000-01-01T00:00:00.000Z' WHERE guardian_user_id = ?`,[v.g]);
  else await db.run(`UPDATE guardian_student_relationship SET restriction_ref = 'active_hold' WHERE guardian_user_id = ?`,[v.g]);
 }
 async function standard(v:F){await db.run(`UPDATE dismissal_session SET mode='STANDARD' WHERE id = ?`,[S]);}
 async function resetMode(){await db.run(`UPDATE dismissal_session SET mode='ENHANCED_SECURITY' WHERE id = ?`,[S]);}
 async function frozen(){return JSON.stringify({p:await db.all(`SELECT * FROM visit_party ORDER BY id`),r:await db.all(`SELECT * FROM release_reservation ORDER BY id`),d:await db.all(`SELECT * FROM delegation ORDER BY id`),s:await db.all(`SELECT * FROM student_dismissal ORDER BY id`),a:await db.all(`SELECT * FROM audit_event ORDER BY id`),i:await db.all(`SELECT * FROM idempotency_record ORDER BY actor_id,route,target,key`),q:await db.all(`SELECT * FROM qr_presentation ORDER BY id`)});}
 async function noWrite(action:()=>Promise<any>,status:number,code?:string){const b=await frozen(),r=await action();assert.equal(r.statusCode,status,r.body);if(code)assert.equal(r.json().code,code);assert.equal(await frozen(),b);return r;}
 for(const why of ['restricted','unlinked'])it(`E9 Standard ${why} recorded guardian refused, no writes`,async()=>{await resetMode();const v=await fixture();await standard(v);await ineligible(v,why);await noWrite(()=>handoff(v),403,'AUTHORIZATION_INVALID');});
 it('E9 Standard no recorded party refused',async()=>{await resetMode();const v=await fixture('none');await standard(v);await noWrite(()=>handoff(v),403,'AUTHORIZATION_INVALID');});
 it('E9 Standard eligible guardian needs neither ID nor QR',async()=>{await resetMode();const v=await fixture();await standard(v);assert.equal(await count(`SELECT COUNT(*) AS c FROM driver_verification WHERE visit_id = ?`,[v.visit]),0);const h=await handoff(v);assert.equal(h.statusCode,200,h.body);});
 for(const why of ['restricted','unlinked'])it(`E1/E2 ${why}: restricted by-id read and revoke fail closed, history untouched`,async()=>{await resetMode();const v=await fixture('delegate');await ineligible(v,why);await noWrite(()=>app.inject({method:'GET',url:`/v1/delegations/${v.delegation}`,headers:authHeaders(v.g,IDS.schoolOak)}),404,'NOT_FOUND');await noWrite(()=>post(`/v1/delegations/${v.delegation}/revoke`,{expectedVersion:1,reason:'Changed plans'},randomUUID(),v.g),404,'NOT_FOUND');});
 for(const route of ['neutral','delegation'])it(`E5/E6/E10 ${route} reserve replay after ineligibility refused`,async()=>{await resetMode();const v=await fixture('delegate'),key=randomUUID();const path=route==='neutral'?`/v1/visits/${v.visit}/students/${J}/reserve-release`:`/v1/delegations/${v.delegation}/reserve-release`;const payload=route==='neutral'?{sessionId:S,edgeEpoch:1}:{studentId:J,sessionId:S,edgeEpoch:1,authorizationRevision:1,visitId:v.visit};const run=()=>post(path,payload,key,IDS.userOakRcc);assert.equal((await run()).statusCode,200);await ineligible(v);const b=await frozen(),r=await run();assert.equal(r.statusCode,409,r.body);assert.equal(await frozen(),b);});
 for(const route of ['neutral','delegation'])it(`E7/E10 ${route} commit replay after ineligibility refused, commit history preserved`,async()=>{await resetMode();const v=await fixture('delegate'),r=await post(`/v1/visits/${v.visit}/students/${J}/reserve-release`,{sessionId:S,edgeEpoch:1},randomUUID(),IDS.userOakRcc);assert.equal(r.statusCode,200,r.body);const key=randomUUID(),path=route==='neutral'?`/v1/release-reservations/${r.json().reservationId}/commit-consumption`:`/v1/delegations/${v.delegation}/commit-consumption`;const payload=route==='neutral'?{}:{reservationId:r.json().reservationId};const run=()=>post(path,payload,key,IDS.userOakRcc);assert.equal((await run()).statusCode,200);await ineligible(v);await noWrite(run,409);});
 it('E4/E10 QR successful replay after restriction returns neutral invalid, no party write',async()=>{await resetMode();const v=await fixture('delegate'),key=randomUUID(),run=()=>post('/v1/qr-presentations/validate',{opaqueToken:v.token,visitId:v.visit},key);assert.equal((await run()).json().valid,true);await ineligible(v);const r=await noWrite(run,200);assert.equal(r.json().valid,false,r.body);});
 it('E16 verification fresh and replay after restriction fail closed',async()=>{await resetMode();const v=await fixture(),key=randomUUID();assert.equal((await verify(v,v.person,key)).statusCode,201);await ineligible(v);await noWrite(()=>verify(v,v.person,key),403,'AUTHORIZATION_INVALID');await noWrite(()=>verify(v),403,'AUTHORIZATION_INVALID');});
 it('E8/E10 Enhanced handoff replay cannot bypass current eligibility',async()=>{await resetMode();const v=await fixture();await commit(v);await verify(v);const key=randomUUID(),run=()=>post(`/v1/dismissals/${v.dis}/handoff`,{expectedVersion:1,visitId:v.visit},key,IDS.userOakRcc);assert.equal((await run()).statusCode,200);await ineligible(v);await noWrite(run,403,'AUTHORIZATION_INVALID');});
 it('E9/E10 Standard physical confirm after restriction refused without erasing authorized history',async()=>{await resetMode();const v=await fixture();await standard(v);const h=await handoff(v);assert.equal(h.statusCode,200);await ineligible(v);await noWrite(()=>post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`,{expectedVersion:2,releaseCommitId:h.json().releaseCommitId},randomUUID(),IDS.userOakRcc),403,'AUTHORIZATION_INVALID');});
});
