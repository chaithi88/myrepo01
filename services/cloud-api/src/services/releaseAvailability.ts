import {guardianEligibility} from './guardianService.js';
import {recordedPickupEligible,rf5AuthorizationInvalid} from './rf5Eligibility.js';
import type { DbClient } from '../db/client.js';
import { ApiError } from '../util/errors.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Preserve normal malformed-id validation; only inspect a well-scoped student disposition. */
export async function assertStudentAvailable(db:DbClient,schoolId:string,sessionId:string,studentId:string):Promise<void>{
 if(!uuid.test(String(sessionId)) || !uuid.test(String(studentId))) return;
 const row=await db.get<{state:string}>(`SELECT d.state FROM student_dismissal d JOIN dismissal_session s ON s.id = d.session_id JOIN dismissal_session current_session ON current_session.id = ? WHERE d.school_id = ? AND d.student_id = ? AND s.school_date = current_session.school_date AND d.state IN ('absent','dismissed_other_method')`,[sessionId,schoolId,studentId]);
 if(row && ['absent','dismissed_other_method'].includes(String(row.state))) throw new ApiError(409,'STUDENT_UNAVAILABLE','Student is not available for car pickup');
}
/** A cached acknowledgement must not restore a return-to-class-invalidated permission. */
export async function assertCachedReleaseUsable(db:DbClient,schoolId:string,body:unknown,handoff=false):Promise<void>{
 const b=body as {releaseCommitId?:string;reservationId?:string}|null;
 if(!b || (!uuid.test(String(b.releaseCommitId)) && !uuid.test(String(b.reservationId)))) return;
 const row=await db.get<{id:string;student_id:string;session_id:string;invalidated_at:unknown;guardian_user_id:string|null;delegation_id:string|null}>(
  `SELECT id, student_id, session_id, invalidated_at, guardian_user_id, delegation_id FROM release_reservation WHERE school_id = ? AND (id = ? OR invalidated_release_commit_id = ? OR release_commit_id = ?)`,
  [schoolId,uuid.test(String(b.reservationId))?b.reservationId!:null,uuid.test(String(b.releaseCommitId))?b.releaseCommitId!:null,uuid.test(String(b.releaseCommitId))?b.releaseCommitId!:null]);
 if(row) {
 await assertStudentAvailable(db,schoolId,row.session_id,row.student_id); if(row.invalidated_at != null) throw new ApiError(409,'RESERVATION_EXPIRED','Release permission was invalidated by return to class');
 const d=row.delegation_id?await db.get<{creator_user_id:string}>(`SELECT creator_user_id FROM delegation WHERE id=? AND school_id=? AND student_id=?`,[row.delegation_id,schoolId,row.student_id]):null;
 const user=row.guardian_user_id??d?.creator_user_id;
 if(!user || await guardianEligibility(db,schoolId,user,row.student_id,new Date())!=='eligible'){if(handoff)rf5AuthorizationInvalid();throw new ApiError(409,'VISIT_MISMATCH','Visit arriving party is not a guardian or active delegate for the student');}
 }
 if(!row && b.releaseCommitId){
  const d=await db.get<{visit_id:string;student_id:string;session_id:string;mode:string}>(`SELECT d.visit_id,d.student_id,d.session_id,s.mode FROM student_dismissal d JOIN dismissal_session s ON s.id=d.session_id WHERE d.school_id=? AND d.release_commit_id=?`,[schoolId,b.releaseCommitId]);
  if(d){await assertStudentAvailable(db,schoolId,d.session_id,d.student_id);if(!await recordedPickupEligible(db,schoolId,d.visit_id,d.student_id,d.mode==='ENHANCED_SECURITY'))rf5AuthorizationInvalid();}
 }

}
