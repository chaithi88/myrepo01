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
for(const driver of TEST_DRIVERS) describe(`P2-123b pickup-person binding (${driver})`,{concurrency:1},()=>{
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
  await db.run(`INSERT INTO app_user(id,display_name,email) VALUES (?,'P2-123b guardian',?)`,[g,`${g}@synthetic.invalid`]);
  const col=driver==='sqljs'?'permissions_json':'permissions';
  await db.run(`INSERT INTO guardian_student_relationship(id,tenant_id,school_id,guardian_user_id,student_id,source,${col},effective_from) VALUES (?,?,?,?,?,'school_roster',?,'2026-01-01T00:00:00.000Z')`,[randomUUID(),IDS.tenant,IDS.schoolOak,g,J,driver==='sqljs'?JSON.stringify(['view_today','create_delegation']):['view_today','create_delegation']]);
  await db.run(`INSERT INTO vehicle_visit(id,tenant_id,school_id,session_id,lane_id,state,version) VALUES (?,?,?,?,'L1','queued',1)`,[visit,IDS.tenant,IDS.schoolOak,S]);
  await db.run(`INSERT INTO visit_student(visit_id,student_id) VALUES (?,?)`,[visit,J]);
  await db.run(`INSERT INTO student_dismissal(id,tenant_id,school_id,session_id,student_id,visit_id,state,version) VALUES (?,?,?,?,?,?,'ready_for_pickup',1)`,[dis,IDS.tenant,IDS.schoolOak,S,J,visit]);
  let person=g,delegation:string|null=null;
  if(kind==='guardian'){
   const r=await post(`/v1/visits/${visit}/guardian-arrival`,{studentId:J,guardianUserId:g});assert.equal(r.statusCode,200,r.body);
  }else if(kind==='delegate'){
   delegation=randomUUID();person=delegation;const token=`opaque-${randomUUID()}`,now=Date.now();
   await db.run(`INSERT INTO delegation(id,tenant_id,school_id,student_id,delegate_name,delegate_contact,school_date,window_start,window_end,creator_user_id,authorization_revision,state,version) VALUES (?,?,?,?,'Synthetic actual delegate','synthetic.invalid',?,?,?,?,1,'active',1)`,[delegation,IDS.tenant,IDS.schoolOak,J,SEED_SCHOOL_DATE,new Date(now-3600000).toISOString(),new Date(now+3600000).toISOString(),IDS.userOakGuardianAvery]);
   await db.run(`INSERT INTO qr_presentation(id,delegation_id,nonce_hash,expires_at,key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`,[randomUUID(),delegation,createHash('sha256').update(token).digest('hex')]);
   const r=await post('/v1/qr-presentations/validate',{opaqueToken:token,visitId:visit});assert.equal(r.statusCode,200,r.body);assert.equal(r.json().valid,true,r.body);
  }
  return {visit,dis,g,person,delegation};
 }
 type F=Awaited<ReturnType<typeof fixture>>;
 const body=(person:string)=>({driverPersonId:person,approvedMethod:'staff_visual_id_check',authorizationRevision:1,expectedVersion:1});
 const verify=(v:F,person=v.person,key=randomUUID())=>post(`/v1/visits/${v.visit}/driver-verifications`,body(person),key);
 async function commit(v:F){const r=await post(`/v1/visits/${v.visit}/students/${J}/reserve-release`,{sessionId:S,edgeEpoch:1},randomUUID(),IDS.userOakRcc);assert.equal(r.statusCode,200,r.body);const c=await post(`/v1/release-reservations/${r.json().reservationId}/commit-consumption`,{},randomUUID(),IDS.userOakRcc);assert.equal(c.statusCode,200,c.body);return c.json().releaseCommitId;}
 const handoff=(v:F,verificationId?:string)=>post(`/v1/dismissals/${v.dis}/handoff`,{expectedVersion:1,visitId:v.visit,...(verificationId?{verificationId}:{})},randomUUID(),IDS.userOakRcc);
 function mismatch(r:Awaited<ReturnType<typeof post>>){assert.equal(r.statusCode,422,r.body);assert.equal(r.json().code,'DRIVER_PERSON_MISMATCH');assert.equal(r.json().message,'driverPersonId must match the recorded pickup person on this visit');}
 async function rejected(v:F,person:string){const before=await snapshot();mismatch(await verify(v,person));assert.equal(await snapshot(),before);}
 it('no recorded party: arbitrary client identity refused before insert/audit/idempotency',async()=>{const v=await fixture('none');await rejected(v,randomUUID());});
 it('guardian: server-recorded guardian accepted; another valid user, unknown uuid and placeholder refused',async()=>{const v=await fixture();for(const p of [IDS.userOakGuardianAvery,randomUUID(),'driver-jordan-delegate-pat'])await rejected(v,p);const r=await verify(v);assert.equal(r.statusCode,201,r.body);assert.equal(r.json().driverPersonId,v.g);assert.equal((await db.get<{person_ref:string}>(`SELECT person_ref FROM driver_verification WHERE id = ?`,[r.json().verificationId]))?.person_ref,v.g);});
 it('delegate: actual recorded grant identity accepted, creator guardian is never delegate identity',async()=>{const v=await fixture('delegate');for(const p of [IDS.userOakGuardianAvery,v.g,'Synthetic actual delegate',randomUUID()])await rejected(v,p);const r=await verify(v);assert.equal(r.statusCode,201,r.body);assert.equal(r.json().driverPersonId,v.delegation);});
 for(const kind of ['guardian','delegate'] as const){
  it(`${kind}: legacy unrelated person_ref cannot satisfy named or unnamed handoff`,async()=>{const v=await fixture(kind);await commit(v);const id=randomUUID();await db.run(`INSERT INTO driver_verification(id,visit_id,verifier_user_id,method,person_ref,authorization_revision,recorded_at) VALUES (?,?,?,'staff_visual_id',?,1,?)`,[id,v.visit,IDS.userOakVerifier,kind==='delegate'?IDS.userOakGuardianAvery:'legacy-placeholder',new Date(Date.now()+1000).toISOString()]);for(const named of [id,undefined]){const r=await handoff(v,named);assert.equal(r.statusCode,403,r.body);assert.equal(r.json().code,'DRIVER_VERIFICATION_REQUIRED');}const good=await verify(v);assert.equal(good.statusCode,201,good.body);assert.equal((await handoff(v,good.json().verificationId)).statusCode,200);});
 }
 it('identity for a different child on the same visit cannot satisfy this child',async()=>{const v=await fixture();await db.run(`INSERT INTO visit_student(visit_id,student_id) VALUES (?,?)`,[v.visit,IDS.studentRiley]);await db.run(`INSERT INTO student_dismissal(id,tenant_id,school_id,session_id,student_id,visit_id,state,version) VALUES (?,?,?,?,?,?,'ready_for_pickup',1)`,[randomUUID(),IDS.tenant,IDS.schoolOak,S,IDS.studentRiley,v.visit]);const a=await post(`/v1/visits/${v.visit}/guardian-arrival`,{studentId:IDS.studentRiley,guardianUserId:IDS.userOakGuardianAvery});assert.equal(a.statusCode,200,a.body);await commit(v);const other=await verify(v,IDS.userOakGuardianAvery);assert.equal(other.statusCode,201,other.body);const r=await handoff(v,other.json().verificationId);assert.equal(r.statusCode,403,r.body);assert.equal(r.json().code,'DRIVER_VERIFICATION_REQUIRED');assert.equal((await verify(v)).statusCode,201);assert.equal((await handoff(v)).statusCode,200);});
 it('old successful verification replay cannot relabel a replacement party',async()=>{const v=await fixture('delegate'),key=randomUUID();const r=await verify(v,v.person,key);assert.equal(r.statusCode,201,r.body);await db.run(`UPDATE delegation SET state = 'expired' WHERE id = ?`,[v.delegation]);const t=await post(`/v1/visits/${v.visit}/guardian-takeover`,{studentId:J,guardianUserId:v.g});assert.equal(t.statusCode,200,t.body);const before=await snapshot();mismatch(await verify(v,v.person,key));assert.equal(await snapshot(),before);});
 it('valid verification replay is one audited record; refused key can be corrected',async()=>{const v=await fixture(),key=randomUUID();await rejected(v,'forged');mismatch(await verify(v,'forged',key));const good=await verify(v,v.person,key);assert.equal(good.statusCode,201,good.body);const replay=await verify(v,v.person,key);assert.equal(replay.statusCode,201,replay.body);assert.deepEqual(replay.json(),good.json());assert.equal(await count(`SELECT COUNT(*) AS c FROM driver_verification WHERE visit_id = ?`,[v.visit]),1);});
 it('real pg verification-versus-takeover race: old verification never authorizes new guardian',async()=>{for(let i=0;i<(driver==='pg'?12:4);i++){const v=await fixture('delegate');await db.run(`UPDATE delegation SET state = 'expired' WHERE id = ?`,[v.delegation]);const [r,t]=await Promise.all([verify(v),post(`/v1/visits/${v.visit}/guardian-takeover`,{studentId:J,guardianUserId:v.g})]);assert.equal(t.statusCode,200,t.body);assert.ok([422,403].includes(r.statusCode),r.body);if(r.statusCode===422)mismatch(r);if(r.statusCode===403)assert.equal(r.json().code,'AUTHORIZATION_INVALID');v.person=v.g;v.delegation=null;await commit(v);const old=await handoff(v);assert.equal(old.statusCode,403,old.body);assert.equal(old.json().code,'DRIVER_VERIFICATION_REQUIRED');const fresh=await verify(v);assert.equal(fresh.statusCode,201,fresh.body);assert.equal((await handoff(v)).statusCode,200);}});
});
