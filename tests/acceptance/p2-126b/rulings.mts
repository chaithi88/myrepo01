/** Independent P2-126 HTTP oracles: recorded decisions 1/2/4/5/11/12/14/15/16,
 * specs 03/05/13 and Architect P2-120a/b. Fixtures are direct SQL ONLY where no roster/precondition API is used.
 * No product functions used for decisions. Unique child/visit per variant; real signed HTTP + migrated TCP pg. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createMigratedDb} from '../p2-108/make-migrated-db.ts';
import {openCloudDb} from '../../../services/cloud-api/src/db/client.ts';
import {seedSyntheticFixture,SEED_SCHOOL_DATE} from '../../../services/cloud-api/src/db/seed.ts';
import {IDS} from '../../../services/cloud-api/src/db/ids.ts';
import {startApi,API_BASE,portOpen} from '../../e2e-journeys/p2-091/lib/stack.ts';
import {http,setBodiesFile,setCtx} from '../../e2e-journeys/p2-091/lib/http.ts';
import {redactText} from '../../e2e-journeys/p2-091/lib/redact.ts';
const E=path.resolve(process.env.P2126_OUT??'evidence/test-runs/2026-11-07-P2-126b/rulings');fs.mkdirSync(E,{recursive:true});
const ROOT=process.cwd(),S=IDS.sessionOakEnhanced,O=IDS.schoolOak,T=IDS.tenant;
const actors={staff:IDS.userOakRcc,verify:IDS.userOakVerifier,admin:IDS.userOakAdmin,teacher:IDS.userOakTeacher};
const results:any[]=[];let db:pg.Client,api:any;let current='setup';
const ct=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago',dateStyle:'short',timeStyle:'long'}).format(new Date());
const query=async(sql:string,args:any[]=[])=> (await db.query(sql,args)).rows;
const one=async(sql:string,args:any[]=[])=> (await query(sql,args))[0];
async function send(route:string,body:any={},actor=actors.staff,key=randomUUID(),school=O){return http('POST',route,{actor,school,body,idem:key});}
function expect(r:any,status:number,code?:string){assert.equal(r.status,status,redactText(JSON.stringify(r.body)));if(code)assert.equal(r.body.code,code);return r.body;}
const tables=['dismissal_session','vehicle_visit','visit_student','student_dismissal','guardian_student_relationship','guardian_invitation','delegation','delegation_claim','qr_presentation','release_reservation','visit_party','driver_verification','session_closure_report','outbox_event','signal_command'];
async function snap(){const business:any={};for(const t of tables)business[t]=await query(`SELECT to_jsonb(x) data FROM ${t} x ORDER BY to_jsonb(x)::text`);return {business,audit:await query('SELECT to_jsonb(x) data FROM audit_event x ORDER BY to_jsonb(x)::text'),idem:await query('SELECT to_jsonb(x) data FROM idempotency_record x ORDER BY to_jsonb(x)::text')};}
async function unchanged(action:()=>Promise<any>,status?:number,code?:string){const b=await snap();const r=await action();if(status)expect(r,status,code);else assert.ok(r.status>=400||(r.status===200&&r.body?.valid===false)||r.body?.outcome==='unavailable',redactText(JSON.stringify(r.body)));const a=await snap();assert.deepEqual(a.business,b.business,'refusal must not mutate business rows or outbox');fs.appendFileSync(path.join(E,'write-accounting.jsonl'),JSON.stringify({case:current,businessWrites:0,auditBefore:b.audit.length,auditAfter:a.audit.length,idemBefore:b.idem.length,idemAfter:a.idem.length})+'\n');return r;}
async function test(group:string,id:string,fn:()=>Promise<void>,notes=''){if(process.env.P2126_FILTER&&!new RegExp(process.env.P2126_FILTER).test(id))return;current=id;setCtx('P2-126b',id);const start=ct();try{await fn();results.push({group,id,status:'passed',start_CT:start,end_CT:ct(),notes});}catch(e){results.push({group,id,status:'failed',start_CT:start,end_CT:ct(),notes,error:redactText(String((e as Error).stack??e)),owner:'Backend unless fixture/harness diagnosis establishes QA',repro:'Use rulings-official exact command in P2-126b commands.jsonl, optionally P2126_FILTER=^'+id+'$'});}fs.writeFileSync(path.join(E,'matrix.json'),JSON.stringify(results,null,2));console.log(`${results.at(-1).status} ${group} ${id} ${results.at(-1).error??''}`);}
// Client dispatch barrier, not sleep: every task awaits the same gate, then both HTTP requests dispatch.
async function race(actions:Array<()=>Promise<any>>){let release!:()=>void;const gate=new Promise<void>(r=>release=r);let ready=0;const ps=actions.map(async fn=>{ready++;await gate;return fn();});assert.equal(ready,actions.length);release();return Promise.all(ps);}
async function guardian(child:string,linked=true){const id=randomUUID();await query(`INSERT INTO app_user(id,display_name,email) VALUES ($1,'P2126 synthetic guardian',$2)`,[id,`${id}@example.invalid`]);await query(`INSERT INTO membership(id,tenant_id,school_id,user_id,roles) VALUES ($1,$2,$3,$4,ARRAY['guardian'])`,[randomUUID(),T,O,id]);if(linked)await query(`INSERT INTO guardian_student_relationship(id,tenant_id,school_id,guardian_user_id,student_id,source,permissions,effective_from) VALUES ($1,$2,$3,$4,$5,'school_roster',ARRAY['view_today','create_delegation'],'2026-01-01T00:00:00Z')`,[randomUUID(),T,O,id,child]);return id;}
async function fixture(kind:'guardian'|'delegate'|'none'='guardian',mode='ENHANCED_SECURITY'){
 await query('UPDATE dismissal_session SET mode=$1 WHERE id=$2',[mode,S]);
 const child=randomUUID(),visit=randomUUID(),dis=randomUUID();
 await query(`INSERT INTO student(id,tenant_id,school_id,display_name,classroom_id) VALUES ($1,$2,$3,'P2126 synthetic child','oak-1a')`,[child,T,O]);const g=await guardian(child);
 await query(`INSERT INTO vehicle_visit(id,tenant_id,school_id,session_id,lane_id,state,version) VALUES ($1,$2,$3,$4,'L1','queued',1)`,[visit,T,O,S]);await query('INSERT INTO visit_student(visit_id,student_id) VALUES ($1,$2)',[visit,child]);await query(`INSERT INTO student_dismissal(id,tenant_id,school_id,session_id,student_id,visit_id,state,version) VALUES ($1,$2,$3,$4,$5,$6,'ready_for_pickup',1)`,[dis,T,O,S,child,visit]);await query(`INSERT INTO authorized_driver(id,tenant_id,school_id,person_ref,student_id,status,version) VALUES ($1,$2,$3,$4,$5,'active',1)`,[randomUUID(),T,O,g,child]);
 const f:any={child,visit,dis,g,person:g,session:S};
 if(kind==='guardian')expect(await send(`/v1/visits/${visit}/guardian-arrival`,{studentId:child,guardianUserId:g}),200);
 if(kind==='delegate'){
 const now=Date.now();const r=expect(await send('/v1/delegations',{studentId:child,delegateName:'Synthetic actual delegate',delegateContact:'delegate@example.invalid',schoolDate:SEED_SCHOOL_DATE,windowStart:new Date(now-300000).toISOString(),windowEnd:new Date(now+3600000).toISOString(),consentAcknowledged:true},g),201);f.del=r.delegationId;f.claim=r.claimToken;f.person=f.del;
 expect(await http('POST',`/v1/claims/${f.claim}/approve-access`,{body:{}}),200);const p=expect(await http('POST',`/v1/claims/${f.claim}/presentations`,{body:{}}),200);f.opaque=p.presentation?.opaqueToken??p.opaqueToken;
 assert.equal(expect(await send('/v1/qr-presentations/validate',{visitId:visit,opaqueToken:f.opaque},actors.verify),200).valid,true);
 }
 return f;
}
const reserveBody=(f:any)=>({sessionId:f.session,edgeEpoch:1});
const delBody=(f:any)=>({studentId:f.child,sessionId:f.session,visitId:f.visit,authorizationRevision:1,edgeEpoch:1});
async function reserve(f:any,route='neutral',key=randomUUID()){const r=expect(await send(route==='neutral'?`/v1/visits/${f.visit}/students/${f.child}/reserve-release`:`/v1/delegations/${f.del}/reserve-release`,route==='neutral'?reserveBody(f):delBody(f),actors.staff,key),200);f.rid=r.reservationId;return r;}
async function commit(f:any,route='neutral',key=randomUUID()){const r=expect(await send(route==='neutral'?`/v1/release-reservations/${f.rid}/commit-consumption`:`/v1/delegations/${f.del}/commit-consumption`,route==='neutral'?{}:{reservationId:f.rid},actors.staff,key),200);f.cid=r.releaseCommitId;return r;}
const verifyBody=(f:any,p=f.person)=>({expectedVersion:1,driverPersonId:p,approvedMethod:'staff_visual_id_check',authorizationRevision:1});
async function verify(f:any,p=f.person,key=randomUUID()){const r=expect(await send(`/v1/visits/${f.visit}/driver-verifications`,verifyBody(f,p),actors.verify,key),201);f.ver=r.verificationId;return r;}
const hbody=(f:any,version=1)=>({expectedVersion:version,visitId:f.visit,...(f.del?{delegationId:f.del}:{})});
async function handoff(f:any,key=randomUUID(),version=1){const r=expect(await send(`/v1/dismissals/${f.dis}/handoff`,hbody(f,version),actors.staff,key),200);f.cid=r.releaseCommitId??r.dismissal?.releaseCommitId??f.cid;return r;}
const physical=(f:any,version=2,key=randomUUID())=>send(`/v1/dismissals/${f.dis}/confirm-physical-handoff`,{expectedVersion:version,...(f.cid?{releaseCommitId:f.cid}:{})},actors.staff,key);
const rtc=(f:any,extra:any={},key=randomUUID())=>send(`/v1/dismissals/${f.dis}/return-to-class`,{expectedVersion:2,reason:'Synthetic safe return to class',responsibleStaffId:IDS.userOakTeacher,...extra},actors.staff,key);
const takeover=(f:any,g=f.g,actor=actors.staff,key=randomUUID())=>send(`/v1/visits/${f.visit}/guardian-takeover`,{studentId:f.child,guardianUserId:g},actor,key);
async function restrict(f:any,why='restricted'){if(why==='restricted')await query(`UPDATE guardian_student_relationship SET restriction_ref='active_hold' WHERE guardian_user_id=$1 AND student_id=$2`,[f.g,f.child]);else await query(`UPDATE guardian_student_relationship SET effective_to='2000-01-01T00:00:00Z' WHERE guardian_user_id=$1 AND student_id=$2`,[f.g,f.child]);}
async function dead(f:any){await query(`UPDATE delegation SET state='revoked',version=version+1 WHERE id=$1`,[f.del]);if(f.rid)await query(`UPDATE release_reservation SET expires_at='2000-01-01T00:00:00Z' WHERE id=$1`,[f.rid]);}
async function freshAuthorized(f:any){await reserve(f);await commit(f);await verify(f);await handoff(f);}

try{
 const name=`rg_qa_p2108_p2126b_${randomUUID().slice(0,8)}`;const made=await createMigratedDb(name);fs.writeFileSync(path.join(E,'migrate.log'),redactText(made.migrateOutput));const store=await openCloudDb({driver:'pg',databaseUrl:made.url,seed:seedSyntheticFixture});assert.equal(store.driver,'pg');await store.close();db=new pg.Client({connectionString:made.url});await db.connect();api=await startApi({repoRoot:ROOT,databaseUrl:made.url,logFile:path.join(E,'api.log')});setBodiesFile(path.join(E,'http.jsonl'));
 const expectedPort=Number(new URL(process.env.RG_QA_PG_ADMIN_URL!).port);
 await test('ENV','ENV-engine-migration-positive',async()=>{const proof=await one(`SELECT version(),inet_server_addr()::text addr,inet_server_port() port,current_database() db`);assert.match(proof.version,/PostgreSQL/);assert.equal(proof.addr,'127.0.0.1/32');assert.equal(proof.port,expectedPort);assert.equal(api.health.persistence,'pg');assert.match(made.migrateOutput,/0019/);fs.writeFileSync(path.join(E,'db-proof.json'),JSON.stringify({proof,health:api.health,school:await query('SELECT id,timezone FROM school'),date:SEED_SCHOOL_DATE,at_CT:ct()},null,2));});

 await test('ENV','ENV-migrate-closed-port-P2126b',async()=>{const {spawnSync}=await import('node:child_process');const closedPort=Number(process.env.RG_QA_CLOSED_PORT??String(expectedPort+1));assert.equal(await portOpen(closedPort),false);const u=new URL(process.env.RG_QA_PG_ADMIN_URL!);u.port=String(closedPort);const env={...process.env,CLOUD_DATABASE_URL:u.toString()};delete env.EDGE_DATABASE_URL;const r=spawnSync(process.execPath,['infra/tcp-postgres/migrate.mjs'],{env,encoding:'utf8'});assert.notEqual(r.status,0);assert.match((r.stdout??'')+(r.stderr??''),/ECONNREFUSED/);fs.writeFileSync(path.join(E,'closed-port-migrate.log'),redactText((r.stdout??'')+(r.stderr??'')));await assert.rejects(()=>createMigratedDb('rg_qa_p2108_p2126b_closed',u.toString()),/ECONNREFUSED/);});
 await test('O2-A','O2-expired-P2120d-permitted-clock-bookkeeping',async()=>{
 const f=await fixture('delegate'),grant=f.del;await query(`UPDATE delegation SET window_end='2000-01-01T00:00:00Z' WHERE id=$1`,[grant]);
 const original=await one('SELECT * FROM delegation WHERE id=$1',[grant]);assert.equal(original.state,'active');const t=expect(await takeover(f),200);assert.equal(t.grantRevived,false);
 const b=await snap();expect(await send(`/v1/delegations/${grant}/reserve-release`,delBody(f)),409,'VISIT_MISMATCH');const a=await snap();
 const targetBefore=b.business.delegation.find((x:any)=>x.data.id===grant).data;const targetAfter=a.business.delegation.find((x:any)=>x.data.id===grant).data;
 assert.deepEqual(targetAfter,{...targetBefore,state:'expired',version:Number(targetBefore.version)+1},'ONLY allowed clock bookkeeping state/version, no other grant field');
 const normalize=(x:any)=>({...x,business:{...x.business,delegation:x.business.delegation.map((r:any)=>r.data.id===grant?{data:targetBefore}:r)}});
 assert.deepEqual(normalize(a).business,b.business,'no reservation, lifecycle-history, outbox or signal mutation beyond allowed expiry');
 for(const row of b.audit)assert.ok(a.audit.some((x:any)=>JSON.stringify(x)===JSON.stringify(row)),'audit history preserved');
 fs.writeFileSync(path.join(E,'O2-expiry-allowed-diff.json'),JSON.stringify({before:targetBefore,after:targetAfter,allowedFields:['state','version'],businessOtherWrites:0,auditBefore:b.audit.length,auditAfter:a.audit.length,idemBefore:b.idem.length,idemAfter:a.idem.length,oldReserveStatus:409,grantRevived:t.grantRevived},null,2));
 await unchanged(()=>send(`/v1/delegations/${grant}/reserve-release`,delBody(f)),409,'VISIT_MISMATCH');await unchanged(()=>send('/v1/qr-presentations/validate',{visitId:f.visit,opaqueToken:f.opaque},actors.verify));
 f.person=f.g;delete f.del;await freshAuthorized(f);expect(await physical(f),200);assert.equal((await one('SELECT state FROM delegation WHERE id=$1',[grant])).state,'expired');
 },'P2-120d ruling1 supersedes strict zero-clock-write oracle; original failed attempt preserved, NOT a new user-policy approval');
 const usepoints=['reserve-delegation','reserve-neutral','commit-delegation','commit-neutral','verification','handoff','physical'];
 for(const terminal of ['revoked','expired','consumed'])for(const consumer of usepoints)await test('RF5',`RF5-crossproduct-${terminal}-${consumer}-fresh`,async()=>{
 const f=await fixture('delegate');let version=1;
 if(consumer.startsWith('commit')||consumer==='handoff'||consumer==='physical')await reserve(f);
 if(consumer==='handoff'||consumer==='physical'){await commit(f);await verify(f);}
 if(consumer==='physical'){await handoff(f);version=2;}
 if(terminal==='consumed'){
   // Consumed grants MAY finish their legitimate matching committed release. The invalid pass here
   // is the OLD permission after actual return-to-class, not that supported completion flow.
   if(!f.rid)await reserve(f);if(!f.cid)await commit(f);if(!f.ver)await verify(f);if(version!==2){await handoff(f);version=2;}
   expect(await rtc(f),200);version=3;
 }else await query('UPDATE delegation SET state=$1,version=version+1 WHERE id=$2',[terminal,f.del]);
 let action:()=>Promise<any>;
 if(consumer==='reserve-delegation')action=()=>send(`/v1/delegations/${f.del}/reserve-release`,delBody(f));
 else if(consumer==='reserve-neutral')action=()=>send(`/v1/visits/${f.visit}/students/${f.child}/reserve-release`,reserveBody(f));
 else if(consumer==='commit-delegation')action=()=>send(`/v1/delegations/${f.del}/commit-consumption`,{reservationId:f.rid});
 else if(consumer==='commit-neutral')action=()=>send(`/v1/release-reservations/${f.rid}/commit-consumption`,{});
 else if(consumer==='verification')action=()=>send(`/v1/visits/${f.visit}/driver-verifications`,verifyBody(f),actors.verify);
 else if(consumer==='handoff')action=()=>send(`/v1/dismissals/${f.dis}/handoff`,hbody(f,version));
 else action=()=>physical(f,version);
 if(terminal==='consumed'&&consumer==='verification') {
  const before=await snap(),r=await action(),after=await snap();
  if(r.status===201){
    assert.deepEqual(after.business.student_dismissal,before.business.student_dismissal);
    assert.deepEqual(after.business.release_reservation,before.business.release_reservation);
    const probe=await one('SELECT version FROM student_dismissal WHERE id=$1',[f.dis]);
    await unchanged(()=>send(`/v1/delegations/${f.del}/reserve-release`,delBody(f)),409);
    await unchanged(()=>send(`/v1/release-reservations/${f.rid}/commit-consumption`,{}),409);
    await unchanged(()=>send(`/v1/dismissals/${f.dis}/handoff`,hbody(f,probe.version)),403);
    await unchanged(()=>physical(f,probe.version),409);
    fs.writeFileSync(path.join(E,'RF5-consumed-verification-FINDING.json'),JSON.stringify({case:current,response:r.body,status:r.status,changedBusinessTables:tables.filter(t=>JSON.stringify(before.business[t])!==JSON.stringify(after.business[t])),verificationRowsBefore:before.business.driver_verification.length,verificationRowsAfter:after.business.driver_verification.length,releasePermissionUnchanged:true,subsequentReserveCommitHandoffPhysical:'all refused; no new business writes',auditBefore:before.audit.length,auditAfter:after.audit.length,owner:'Architect + Backend; current P2-120d required verification-consumed cell',classification:'contract-oracle mismatch; NOT established release bypass'},null,2));
    assert.fail('P2-120d required consumed-verification refusal mismatches 201 new validated verification after RTC. Downstream reserve/commit/handoff/physical remain refused; see RF5-consumed-verification-FINDING.json. Do not close by weakening oracle.');
  }
  assert.ok(r.status>=400&&r.status<500,JSON.stringify(r.body));assert.deepEqual(after.business,before.business);
 }else await unchanged(action);
 assert.equal((await one('SELECT state FROM delegation WHERE id=$1',[f.del])).state,terminal);
 },'P2-120d ruling3 required fresh consumer. Revoked/expired lifecycle states are explicit synthetic preconditions; consumed permission is invalidated by real RTC. No claim legitimate consumed matching completion must refuse.');
 async function readyFixture(f:any){await query(`UPDATE student_dismissal SET state='ready_for_pickup' WHERE id=$1`,[f.dis]);}
 await test('RTC-A','RTC-same-guardian-fresh-reauthorization-P2120d',async()=>{const f=await fixture();await freshAuthorized(f);const old=f.cid;expect(await rtc(f),200);await unchanged(()=>physical(f,3),409);await readyFixture(f);await reserve(f);await commit(f);assert.notEqual(f.cid,old);await unchanged(()=>send(`/v1/dismissals/${f.dis}/handoff`,hbody(f,3)),403);await verify(f);await handoff(f,randomUUID(),3);expect(await physical(f,4),200);},'Supported A: same recorded guardian; readiness is explicit classroom precondition fixture, not new workflow');
 await test('RTC-A','RTC-same-active-delegate-Standard-P2120d',async()=>{const f=await fixture('delegate','STANDARD'),grant=f.del;await handoff(f);expect(await rtc(f),200);assert.equal((await one('SELECT state FROM delegation WHERE id=$1',[grant])).state,'active');await unchanged(()=>physical(f,3),409);await readyFixture(f);await handoff(f,randomUUID(),3);expect(await physical(f,4),200);assert.equal((await one('SELECT state FROM delegation WHERE id=$1',[grant])).state,'active');},'Supported A same active grant in Standard; no mandatory ID/QR added to Standard release; delegate party originally recorded through approved QR flow');
 await test('RTC-A','RTC-consumed-delegate-O2-guardian-normal-P2120d',async()=>{const f=await fixture('delegate'),grant=f.del;await freshAuthorized(f);expect(await rtc(f),200);const r=expect(await takeover(f),200);assert.equal(r.grantRevived,false);await unchanged(()=>send(`/v1/delegations/${grant}/reserve-release`,delBody(f)),409);await readyFixture(f);delete f.del;f.person=f.g;await reserve(f);await commit(f);await verify(f);await handoff(f,randomUUID(),3);expect(await physical(f,4),200);assert.equal((await one('SELECT state FROM delegation WHERE id=$1',[grant])).state,'consumed');},'Supported B: old consumed grant remains history, O2 then normal fresh guardian flow');
 await test('RTC-A','RTC-different-new-delegate-QRTC1-current-failclosed',async()=>{const f=await fixture('delegate');await freshAuthorized(f);expect(await rtc(f),200);const oldParty=await one('SELECT * FROM visit_party WHERE visit_id=$1',[f.visit]);const now=Date.now();const r=expect(await send('/v1/delegations',{studentId:f.child,delegateName:'Different synthetic delegate',delegateContact:'second@example.invalid',schoolDate:SEED_SCHOOL_DATE,windowStart:new Date(now-300000).toISOString(),windowEnd:new Date(now+3600000).toISOString(),consentAcknowledged:true},f.g),201);expect(await http('POST',`/v1/claims/${r.claimToken}/approve-access`,{body:{}}),200);const p=expect(await http('POST',`/v1/claims/${r.claimToken}/presentations`,{body:{}}),200);const opaqueToken=p.presentation?.opaqueToken??p.opaqueToken;await unchanged(()=>send('/v1/qr-presentations/validate',{visitId:f.visit,opaqueToken},actors.verify),409,'VISIT_PARTY_CONFLICT');assert.deepEqual(await one('SELECT * FROM visit_party WHERE visit_id=$1',[f.visit]),oldParty);},'Q-RTC1 PENDING USER DECISION; tests current Q3 fail-closed, NOT final swap policy or product defect');

}catch(e){results.push({group:'ENV',id:'FATAL-setup-or-harness',status:'failed',error:redactText(String((e as Error).stack??e)),at_CT:ct()});console.error(results.at(-1));}
finally{if(db){const inventory:any={};for(const table of ['delegation','delegation_claim','qr_presentation','release_reservation','guardian_invitation','visit_party','driver_verification']){inventory[table]=await query(`SELECT to_jsonb(t) - 'token_hash' - 'nonce_hash' - 'accept_token_hash' - 'delegate_contact' - 'note' data FROM ${table} t ORDER BY id`);}fs.writeFileSync(path.join(E,'artifact-inventory.json'),JSON.stringify(inventory,null,2));}await api?.stop();await db?.end();fs.writeFileSync(path.join(E,'matrix.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results.reduce((a:any,r:any)=>(a[r.status]=(a[r.status]??0)+1,a),{})));}
if(results.some(r=>r.status==='failed'))process.exitCode=1;
