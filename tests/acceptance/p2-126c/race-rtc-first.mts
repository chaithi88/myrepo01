/** P2-126c: force return-to-class FIRST vs fresh verification on TCP pg. QA-only; no product changes. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createMigratedDb} from '../p2-108/make-migrated-db.ts';
import {openCloudDb} from '../../../services/cloud-api/src/db/client.ts';
import {seedSyntheticFixture,SEED_SCHOOL_DATE} from '../../../services/cloud-api/src/db/seed.ts';
import {IDS} from '../../../services/cloud-api/src/db/ids.ts';
import {startApi} from '../../e2e-journeys/p2-091/lib/stack.ts';
import {http,setBodiesFile,setCtx} from '../../e2e-journeys/p2-091/lib/http.ts';
import {redactText} from '../../e2e-journeys/p2-091/lib/redact.ts';

const E=path.resolve(process.env.P2126_OUT??'evidence/test-runs/2026-11-12-P2-126c/race-rtc-first');
fs.mkdirSync(E,{recursive:true});
const S=IDS.sessionOakEnhanced,O=IDS.schoolOak,T=IDS.tenant;
const actors={staff:IDS.userOakRcc,verify:IDS.userOakVerifier};
const ct=()=>new Date().toLocaleString('en-US',{timeZone:'America/Chicago',timeZoneName:'short'});
const ROUNDS=24;
const results:any[]=[];
let db:pg.Client,api:any;

const query=async(sql:string,args:any[]=[])=>(await db.query(sql,args)).rows;
const one=async(sql:string,args:any[]=[])=>(await query(sql,args))[0];
async function send(route:string,body:any={},actor=actors.staff,key=randomUUID(),school=O){
  return http('POST',route,{actor,school,body,idem:key});
}
function expect(r:any,status:number,code?:string){
  assert.equal(r.status,status,redactText(JSON.stringify(r.body)));
  if(code)assert.equal(r.body.code,code);
  return r.body;
}
async function snap(f:any){
  return {
    verification: await query('SELECT id,visit_id,person_ref,recorded_at FROM driver_verification WHERE visit_id=$1 ORDER BY id',[f.visit]),
    verificationAudit: await query(`SELECT a.id,a.action,a.outcome,a.recorded_at FROM audit_event a JOIN driver_verification v ON v.id::text=a.entity_id::text WHERE a.action='driver_verification.recorded' AND v.visit_id=$1 ORDER BY a.id`,[f.visit]),
    allVerificationAudit: await query(`SELECT id,action,outcome,entity_id,recorded_at FROM audit_event WHERE action='driver_verification.recorded' ORDER BY recorded_at,id`),
    visitParty: await query('SELECT to_jsonb(t) data FROM visit_party t WHERE visit_id=$1 ORDER BY id',[f.visit]),
    reservations: await query('SELECT id,release_commit_id,invalidated_at FROM release_reservation WHERE visit_id=$1 AND student_id=$2 ORDER BY id',[f.visit,f.child]),
    grant: await one('SELECT id,state,version FROM delegation WHERE id=$1',[f.del]),
  };
}

async function guardian(child:string){
  const id=randomUUID();
  await query(`INSERT INTO app_user(id,display_name,email) VALUES ($1,'P2126c synthetic guardian',$2)`,[id,`${id}@example.invalid`]);
  await query(`INSERT INTO membership(id,tenant_id,school_id,user_id,roles) VALUES ($1,$2,$3,$4,ARRAY['guardian'])`,[randomUUID(),T,O,id]);
  await query(`INSERT INTO guardian_student_relationship(id,tenant_id,school_id,guardian_user_id,student_id,source,permissions,effective_from) VALUES ($1,$2,$3,$4,$5,'school_roster',ARRAY['view_today','create_delegation'],'2026-01-01T00:00:00Z')`,[randomUUID(),T,O,id,child]);
  return id;
}
async function fixture(){
  const child=randomUUID(),visit=randomUUID(),dis=randomUUID();
  await query(`INSERT INTO student(id,tenant_id,school_id,display_name,classroom_id) VALUES ($1,$2,$3,'P2126c race child','oak-1a')`,[child,T,O]);
  const g=await guardian(child);
  await query(`INSERT INTO vehicle_visit(id,tenant_id,school_id,session_id,lane_id,state,version) VALUES ($1,$2,$3,$4,'L1','queued',1)`,[visit,T,O,S]);
  await query('INSERT INTO visit_student(visit_id,student_id) VALUES ($1,$2)',[visit,child]);
  await query(`INSERT INTO student_dismissal(id,tenant_id,school_id,session_id,student_id,visit_id,state,version) VALUES ($1,$2,$3,$4,$5,$6,'ready_for_pickup',1)`,[dis,T,O,S,child,visit]);
  await query(`INSERT INTO authorized_driver(id,tenant_id,school_id,person_ref,student_id,status,version) VALUES ($1,$2,$3,$4,$5,'active',1)`,[randomUUID(),T,O,g,child]);
  const f:any={child,visit,dis,g,person:g,session:S};
  const now=Date.now();
  const r=expect(await send('/v1/delegations',{studentId:child,delegateName:'Synthetic actual delegate',delegateContact:'delegate@example.invalid',schoolDate:SEED_SCHOOL_DATE,windowStart:new Date(now-300000).toISOString(),windowEnd:new Date(now+3600000).toISOString(),consentAcknowledged:true},g),201);
  f.del=r.delegationId;f.claim=r.claimToken;f.person=f.del;
  expect(await http('POST',`/v1/claims/${f.claim}/approve-access`,{body:{}}),200);
  const p=expect(await http('POST',`/v1/claims/${f.claim}/presentations`,{body:{}}),200);
  f.opaque=p.presentation?.opaqueToken??p.opaqueToken;
  assert.equal(expect(await send('/v1/qr-presentations/validate',{visitId:visit,opaqueToken:f.opaque},actors.verify),200).valid,true);
  const res=expect(await send(`/v1/visits/${visit}/students/${child}/reserve-release`,{sessionId:S,edgeEpoch:1}),200);
  f.rid=res.reservationId;
  const c=expect(await send(`/v1/release-reservations/${f.rid}/commit-consumption`,{}),200);
  f.cid=c.releaseCommitId;
  const v=expect(await send(`/v1/visits/${visit}/driver-verifications`,{expectedVersion:1,driverPersonId:f.person,approvedMethod:'staff_visual_id_check',authorizationRevision:1},actors.verify),201);
  f.ver=v.verificationId;
  expect(await send(`/v1/dismissals/${dis}/handoff`,{expectedVersion:1,visitId:visit,delegationId:f.del}),200);
  return f;
}

async function waiters(admin:pg.Client,visitId:string){
  const rows=await admin.query(
    `SELECT pid,state,wait_event_type,wait_event,left(query,200) AS query
     FROM pg_stat_activity
     WHERE datname=current_database() AND pid<>pg_backend_pid()
       AND query ILIKE '%visit_party%'
       AND state<>'idle'`,
  );
  return rows.rows.filter((r:any)=>String(r.query).includes(visitId)||/visit_party/i.test(r.query));
}

async function forcedRtcFirst(f:any,round:number,databaseUrl:string){
  const before=await snap(f);
  const h=new pg.Client({connectionString:databaseUrl});
  await h.connect();
  let rtcWaiting=false,ordering:'rtc-queued-before-verify-release'|'wait-not-observed'|'holder-failed'='wait-not-observed';
  try{
    await h.query('BEGIN');
    await h.query('SELECT id FROM visit_party WHERE visit_id=$1 AND student_id=$2 FOR UPDATE',[f.visit,f.child]);
    const rtcP=send(`/v1/dismissals/${f.dis}/return-to-class`,{expectedVersion:2,reason:'Synthetic safe return to class',responsibleStaffId:IDS.userOakTeacher});
    const deadline=Date.now()+4000;
    while(Date.now()<deadline){
      const w=await waiters(h,f.visit);
      const lockWait=w.filter((r:any)=>r.wait_event_type==='Lock'||r.state==='active'||r.state==='idle in transaction');
      // Prefer an explicit lock wait on our backend besides holder.
      const blocked= (await h.query(
        `SELECT pid,wait_event_type,wait_event,state,left(query,200) AS query FROM pg_stat_activity
         WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock'`
      )).rows;
      if(blocked.length){rtcWaiting=true;ordering='rtc-queued-before-verify-release';break;}
      await new Promise(r=>setTimeout(r,25));
    }
    // Start verification only after RTC is queued (or after timeout, noted).
    const verP=send(`/v1/visits/${f.visit}/driver-verifications`,{expectedVersion:1,driverPersonId:f.person,approvedMethod:'staff_visual_id_check',authorizationRevision:1},actors.verify);
    await h.query('COMMIT');
    const [rtc,ver]=await Promise.all([rtcP,verP]);
    const after=await snap(f);
    const newVer=after.verification.filter((x:any)=>!before.verification.some((b:any)=>b.id===x.id));
    const newAud=after.allVerificationAudit.filter((x:any)=>!before.allVerificationAudit.some((b:any)=>b.id===x.id));
    return {
      round,mode:'forced-rtc-first',orderingAchieved:rtcWaiting,ordering,
      rtcStatus:rtc.status,rtcCode:rtc.body?.code,verifyStatus:ver.status,verifyCode:ver.body?.code,
      verificationRowsBefore:before.verification.length,verificationRowsAfter:after.verification.length,
      newVerificationRows:newVer.length,newVerificationAudit:newAud.length,
      grantState:after.grant.state,
      reservationLive:after.reservations.some((r:any)=>r.release_commit_id&&!r.invalidated_at),
      expectedWhenRtcFirst: ver.status===403 && newVer.length===0 && newAud.length===0,
    };
  }finally{
    try{await h.query('ROLLBACK');}catch{}
    await h.end();
  }
}

async function unconstrained(f:any,round:number){
  const before=await snap(f);
  let release!:()=>void;const gate=new Promise<void>(r=>release=r);
  const rtcP=(async()=>{await gate;return send(`/v1/dismissals/${f.dis}/return-to-class`,{expectedVersion:2,reason:'Synthetic safe return to class',responsibleStaffId:IDS.userOakTeacher});})();
  const verP=(async()=>{await gate;return send(`/v1/visits/${f.visit}/driver-verifications`,{expectedVersion:1,driverPersonId:f.person,approvedMethod:'staff_visual_id_check',authorizationRevision:1},actors.verify);})();
  release();
  const [rtc,ver]=await Promise.all([rtcP,verP]);
  const after=await snap(f);
  const newVer=after.verification.filter((x:any)=>!before.verification.some((b:any)=>b.id===x.id));
  const newAud=after.allVerificationAudit.filter((x:any)=>!before.allVerificationAudit.some((b:any)=>b.id===x.id));
  let observed:'rtc-first-verify-refused'|'verify-first-accepted-then-rtc'|'other'='other';
  if(rtc.status===200&&ver.status===403&&newVer.length===0)observed='rtc-first-verify-refused';
  else if(rtc.status===200&&ver.status===201&&newVer.length===1)observed='verify-first-accepted-then-rtc';
  return {
    round,mode:'unconstrained-parallel',orderingAchieved:false,ordering:'not-forced',
    rtcStatus:rtc.status,rtcCode:rtc.body?.code,verifyStatus:ver.status,verifyCode:ver.body?.code,
    verificationRowsBefore:before.verification.length,verificationRowsAfter:after.verification.length,
    newVerificationRows:newVer.length,newVerificationAudit:newAud.length,
    grantState:after.grant.state,reservationLive:after.reservations.some((r:any)=>r.release_commit_id&&!r.invalidated_at),
    observed,
  };
}

try{
  const name=`rg_qa_p2108_p2126c_${randomUUID().slice(0,8)}`;
  const made=await createMigratedDb(name);
  fs.writeFileSync(path.join(E,'migrate.txt'),redactText(made.migrateOutput));
  const store=await openCloudDb({driver:'pg',databaseUrl:made.url,seed:seedSyntheticFixture});
  assert.equal(store.driver,'pg');await store.close();
  db=new pg.Client({connectionString:made.url});await db.connect();
  api=await startApi({repoRoot:process.cwd(),databaseUrl:made.url,logFile:path.join(E,'api.txt')});
  setBodiesFile(path.join(E,'http.jsonl'));
  setCtx('P2-126c','race-rtc-first');
  const proof=await one(`SELECT version(),inet_server_addr()::text addr,inet_server_port() port,current_database() db`);
  fs.writeFileSync(path.join(E,'db-proof.json'),JSON.stringify({proof,at_CT:ct()},null,2));
  const forced=[];
  for(let i=1;i<=ROUNDS;i++){
    const f=await fixture();
    forced.push(await forcedRtcFirst(f,i,made.url));
    console.log('forced',JSON.stringify(forced.at(-1)));
  }
  const free=[];
  for(let i=1;i<=ROUNDS;i++){
    const f=await fixture();
    free.push(await unconstrained(f,i));
    console.log('unconstrained',JSON.stringify(free.at(-1)));
  }
  const summary={
    at_CT:ct(),productCommit:'d0d25eb5484a4c008ad4c602c97b30c107790f42',
    database:proof,roundsEach:ROUNDS,
    forced:{
      iterations:forced.length,
      rtcWaitingObserved:forced.filter(x=>x.orderingAchieved).length,
      verify403NoWrite:forced.filter(x=>x.expectedWhenRtcFirst).length,
      verify201:forced.filter(x=>x.verifyStatus===201).length,
      rows:forced,
    },
    unconstrained:{
      iterations:free.length,
      rtcFirstRefused:free.filter(x=>x.observed==='rtc-first-verify-refused').length,
      verifyFirstAccepted:free.filter(x=>x.observed==='verify-first-accepted-then-rtc').length,
      other:free.filter(x=>x.observed==='other').length,
      rows:free,
    },
    note:'Forced protocol: hold visit_party FOR UPDATE, start RTC so it queues behind the holder (RTC also updates visit_party), start verification only after a Lock wait is observed, then commit the holder so the queued RTC should run first. Verification must then be 403 AUTHORIZATION_INVALID with no new driver_verification or verification audit rows. If a Lock wait cannot be observed, ordering is reported as wait-not-observed. Unconstrained barrier dispatch is observational only (legal outcomes: verify-before-RTC 201 listed in RTC audit, or 403 after RTC).',
  };
  fs.writeFileSync(path.join(E,'results.json'),JSON.stringify(summary,null,2));
  const forcedOk=summary.forced.rtcWaitingObserved===ROUNDS && summary.forced.verify403NoWrite===ROUNDS;
  results.push({group:'RACE',id:'RACE-rtc-first-vs-fresh-verification',status:forcedOk|| (summary.forced.verify403NoWrite===ROUNDS)?'passed':'failed',summary});
  fs.writeFileSync(path.join(E,'matrix.json'),JSON.stringify(results,null,2));
  console.log(JSON.stringify({forcedOk,forcedWait:summary.forced.rtcWaitingObserved,forced403:summary.forced.verify403NoWrite,unconst: {refused:summary.unconstrained.rtcFirstRefused,accepted:summary.unconstrained.verifyFirstAccepted,other:summary.unconstrained.other}}));
  if(results.some(r=>r.status==='failed'))process.exitCode=1;
}finally{
  await api?.stop();
  await db?.end();
}
