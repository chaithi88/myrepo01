/** Build a synthetic legacy DB on unchanged P2-116b/base migrations, not the demo. */
import {it} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
const R='/workspace/rideguard-wt-backend-p2116b/services/cloud-api';const {TEST_DRIVERS,openTestDb}=await import(`${R}/test/helpers/testDrivers.ts`);const {IDS}=await import(`${R}/src/db/ids.ts`);
for(const driver of TEST_DRIVERS)it(`additive index refuses legacy duplicates without changing data (${driver})`,async()=>{
 const db=await openTestDb(driver);try{
 const seed=await db.get('SELECT * FROM dismissal_session WHERE id = ?',[IDS.sessionOakEnhanced]);assert.ok(seed);
 await db.run(`INSERT INTO dismissal_session (id,tenant_id,school_id,school_date,mode,policy_revision,status,version) VALUES (?,?,?,?,'STANDARD',1,'active',1)`,[randomUUID(),IDS.tenant,IDS.schoolOak,seed.school_date]);
 const before=JSON.stringify(await db.all('SELECT id,school_id,school_date,status,version FROM dismissal_session ORDER BY id'));
 await assert.rejects(()=>db.run(`CREATE UNIQUE INDEX IF NOT EXISTS dismissal_session_one_operational_date ON dismissal_session (school_id,school_date) WHERE status IN ('active','reopened')`),/unique|UNIQUE|duplicate/);
 assert.equal(JSON.stringify(await db.all('SELECT id,school_id,school_date,status,version FROM dismissal_session ORDER BY id')),before);
 console.log(`P2-123d ${driver}: seeded duplicate fixture rejected, rows unchanged; no repair`);
 }finally{await db.close();}
});
