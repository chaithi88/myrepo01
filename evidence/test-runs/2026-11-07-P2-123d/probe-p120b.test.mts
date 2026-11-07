/** Exact P2-120b padded-short fixture; use RG_CODE_ROOT to verify unmodified base before fix. */
import {it} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
const R=process.env.RG_CODE_ROOT ?? '/workspace/rideguard-wt-backend-p2123d/services/cloud-api';
const {TEST_DRIVERS,openTestDb}=await import(`${R}/test/helpers/testDrivers.ts`);
const {buildApp}=await import(`${R}/src/app.ts`);const {IDS}=await import(`${R}/src/db/ids.ts`);const {authHeaders}=await import(`${R}/test/helpers/authHeaders.ts`);
for(const driver of TEST_DRIVERS)it(`P2-120b padded-short no session reads/write (${driver})`,async()=>{
 const db=await openTestDb(driver);const app=await buildApp(db);await app.ready();
 let sessions=0;const original=db.get.bind(db);db.get=async(sql,...args)=>{if(/FROM dismissal_session/i.test(sql))sessions++;return original(sql,...args);};
 try{const c=Number((await original('SELECT COUNT(*) AS c FROM idempotency_record'))?.c??0);const r=await app.inject({method:'POST',url:`/v1/sessions/${randomUUID()}/reopen`,headers:authHeaders(IDS.userOakAdmin,IDS.schoolOak,randomUUID()),payload:{expectedVersion:1,reason:'Other',reasonExplanation:'   ab      '}});
 assert.equal(r.statusCode,422,r.body);assert.equal(r.json().code,'REASON_EXPLANATION_REQUIRED',r.body);assert.equal(sessions,0);assert.equal(Number((await original('SELECT COUNT(*) AS c FROM idempotency_record'))?.c??0),c);
 }finally{await app.close();await db.close();}
});
