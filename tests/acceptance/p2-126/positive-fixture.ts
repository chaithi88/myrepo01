/** QA-only synthetic roster precondition for C1 positive regressions; does not authorize via family/vehicle. */
import {randomUUID} from 'node:crypto';
import {IDS} from '../../../services/cloud-api/src/db/ids.ts';
import type {DbClient} from '../../../services/cloud-api/src/db/client.ts';
export async function linkedGuardianFixture(db:DbClient,child:string){
 const g=IDS.userOakGuardianAvery;
 const exists=await db.get('SELECT id FROM guardian_student_relationship WHERE guardian_user_id=? AND student_id=?',[g,child]);
 if(!exists)await db.run(`INSERT INTO guardian_student_relationship(id,tenant_id,school_id,guardian_user_id,student_id,source,${db.driver==='sqljs'?'permissions_json':'permissions'},effective_from) VALUES (?,?,?,?,?,'school_roster',?,'2026-01-01T00:00:00.000Z')`,[randomUUID(),IDS.tenant,IDS.schoolOak,g,child,db.driver==='sqljs'?JSON.stringify(['view_today','create_delegation']):['view_today','create_delegation']]);
 return g;
}
