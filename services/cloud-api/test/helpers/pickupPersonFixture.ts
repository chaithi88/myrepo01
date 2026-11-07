import {IDS} from '../../src/db/ids.js';
import type {DbClient} from '../../src/db/client.js';
/** Valid positives use the existing recorded identity. Unbound negatives remain explicitly unbound. */
export async function pickupPersonFixture(db:DbClient,visitId:string):Promise<string>{
 const p=await db.get<{guardian_user_id:string|null;delegation_id:string|null}>(`SELECT guardian_user_id,delegation_id FROM visit_party WHERE visit_id = ? ORDER BY CASE WHEN student_id = ? THEN 0 ELSE 1 END, student_id LIMIT 1`,[visitId,IDS.studentJordan]);
 return p?.guardian_user_id ?? p?.delegation_id ?? 'unbound-negative-fixture';
}
