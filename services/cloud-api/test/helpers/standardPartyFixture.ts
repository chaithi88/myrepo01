import {randomUUID} from 'node:crypto';
import type {DbClient} from '../../src/db/client.js';
import {IDS} from '../../src/db/ids.js';
/** Positive Standard fixture: recorded eligible per-child guardian; no ID/QR or seed edits. */
export async function standardPartyFixture(db:DbClient,visit:string,student:string):Promise<void>{
 const v=await db.get<{mode:string}>(`SELECT s.mode FROM vehicle_visit v JOIN dismissal_session s ON s.id=v.session_id WHERE v.id=?`,[visit]);
 if(v?.mode!=='STANDARD' || await db.get(`SELECT id FROM visit_party WHERE visit_id=? AND student_id=?`,[visit,student]))return;
 const g=randomUUID();await db.run(`INSERT INTO app_user(id,display_name,email) VALUES (?,'Standard synthetic guardian',?)`,[g,`${g}@synthetic.invalid`]);
 const pc=db.driver==='sqljs'?'permissions_json':'permissions';
 await db.run(`INSERT INTO guardian_student_relationship(id,tenant_id,school_id,guardian_user_id,student_id,source,${pc},effective_from) VALUES (?,?,?,?,?,'school_roster',?,'2026-01-01T00:00:00.000Z')`,[randomUUID(),IDS.tenant,IDS.schoolOak,g,student,db.driver==='sqljs'?JSON.stringify(['view_today','create_delegation']):['view_today','create_delegation']]);
 await db.run(`INSERT INTO visit_party(id,tenant_id,school_id,visit_id,student_id,guardian_user_id,actor_id) VALUES (?,?,?,?,?,?,?)`,[randomUUID(),IDS.tenant,IDS.schoolOak,visit,student,g,IDS.userOakVerifier]);
}
