import {recordedPickupEligible,rf5AuthorizationInvalid} from './rf5Eligibility.js';
import type {DbClient} from '../db/client.js';
import type {ActorContext} from '../auth/actor.js';
import {ApiError} from '../util/errors.js';
import {getVisitScoped} from './visitService.js';

/** Canonical existing identity: guardian user, or THIS delegate grant; never its creator guardian. */
export function pickupPersonId(p: {guardian_user_id: unknown; delegation_id: unknown} | null): string | null {
 if(!p) return null;
 if(p.guardian_user_id != null && p.delegation_id == null) return String(p.guardian_user_id);
 if(p.delegation_id != null && p.guardian_user_id == null) return String(p.delegation_id);
 return null;
}
export type BoundDriverPerson = { personId: string; delegationId: string | null; studentId: string };

export async function assertDriverPersonBound(db:DbClient,actor:ActorContext,visitId:string,claimed:unknown):Promise<BoundDriverPerson>{
 await getVisitScoped(db,actor,visitId);
 const parties=await db.all<{student_id:string;guardian_user_id:unknown;delegation_id:unknown}>(
  `SELECT p.student_id,p.guardian_user_id,p.delegation_id FROM visit_party p
   JOIN visit_student vs ON vs.visit_id = p.visit_id AND vs.student_id = p.student_id
   LEFT JOIN delegation d ON d.id = p.delegation_id AND d.school_id = p.school_id AND d.tenant_id = p.tenant_id AND d.student_id = p.student_id
   WHERE p.visit_id = ? AND p.school_id = ? AND p.tenant_id = ?
     AND (p.delegation_id IS NULL OR d.id IS NOT NULL)`,[visitId,actor.schoolId,actor.tenantId]);
 // A guardian can be recorded for several children: an ineligible child must neither
 // authorize itself nor mask an eligible sibling. Verification is observation only;
 // handoff separately checks authorization for its target child.
 let matched = false;
 for(const party of parties){
  const resolved=pickupPersonId(party);
  if(typeof claimed==='string' && resolved!=null && claimed===resolved){
   matched=true;
   if(await recordedPickupEligible(db,actor.schoolId,visitId,party.student_id,true)){
    if(party.delegation_id!=null){
     const grant=await db.get<{state:string}>(`SELECT state FROM delegation WHERE id = ? AND school_id = ? AND tenant_id = ? AND student_id = ?`,[String(party.delegation_id),actor.schoolId,actor.tenantId,party.student_id]);
     if(grant?.state==='consumed'){
      const live=await db.get<{id:string}>(`SELECT id FROM release_reservation WHERE school_id = ? AND tenant_id = ? AND visit_id = ? AND student_id = ? AND delegation_id = ? AND release_commit_id IS NOT NULL AND invalidated_at IS NULL`,[actor.schoolId,actor.tenantId,visitId,party.student_id,String(party.delegation_id)]);
      if(!live)continue;
     }
    }
    return { personId: resolved, delegationId: party.delegation_id != null ? String(party.delegation_id) : null, studentId: String(party.student_id) };
   }
  }
 }
 if(matched)rf5AuthorizationInvalid();
 throw new ApiError(422,'DRIVER_PERSON_MISMATCH','driverPersonId must match the recorded pickup person on this visit');
}
