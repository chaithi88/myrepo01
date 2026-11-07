import type {DbClient} from '../db/client.js';
import {guardianEligibility} from './guardianService.js';
import {ApiError} from '../util/errors.js';
/** RF-5: eligibility only; history and grant lifecycle are never mutated here. */
export async function delegationEligible(db:DbClient,schoolId:string,id:string):Promise<boolean>{
 const d=await db.get<{creator_user_id:string;student_id:string}>(`SELECT creator_user_id,student_id FROM delegation WHERE id = ? AND school_id = ?`,[id,schoolId]);
 return !!d && await guardianEligibility(db,schoolId,d.creator_user_id,d.student_id,new Date())==='eligible';
}
export async function assertDelegationEligible(db:DbClient,schoolId:string,id:string):Promise<void>{
 if(!await delegationEligible(db,schoolId,id))throw new ApiError(404,'NOT_FOUND','Delegation not found');
}
/** Recorded per-child party, never a client-chosen identity; no ID or QR prerequisite. */
export async function recordedPickupEligible(db:DbClient,schoolId:string,visitId:string,studentId:string,committed=false):Promise<boolean>{
 const p=await db.get<{guardian_user_id:string|null;delegation_id:string|null}>(`SELECT p.guardian_user_id,p.delegation_id FROM visit_party p JOIN visit_student vs ON vs.visit_id=p.visit_id AND vs.student_id=p.student_id WHERE p.school_id=? AND p.visit_id=? AND p.student_id=?`,[schoolId,visitId,studentId]);
 if(!p || (!!p.guardian_user_id===!!p.delegation_id))return false;
 let user=p.guardian_user_id;
 if(p.delegation_id){
  const d=await db.get<{creator_user_id:string;state:string;window_start:unknown;window_end:unknown;school_date:unknown}>(`SELECT creator_user_id,state,window_start,window_end,school_date FROM delegation WHERE id=? AND school_id=? AND student_id=?`,[p.delegation_id,schoolId,studentId]);
  if(!d || !(d.state==='active'||committed&&d.state==='consumed'))return false;
  if(d.state==='active' && !(new Date(String(d.window_start)).getTime()<=Date.now() && Date.now()<new Date(String(d.window_end)).getTime()))return false;
  const session=await db.get<{school_date:unknown}>(`SELECT s.school_date FROM vehicle_visit v JOIN dismissal_session s ON s.id=v.session_id WHERE v.id=? AND v.school_id=?`,[visitId,schoolId]);
  const date=(v:unknown)=>v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10);
  if(!session || date(session.school_date)!==date(d.school_date))return false;
  user=d.creator_user_id;
 }
 return !!user && await guardianEligibility(db,schoolId,user,studentId,new Date())==='eligible';
}
export function rf5AuthorizationInvalid():never{throw new ApiError(403,'AUTHORIZATION_INVALID','No committed release authorization for this dismissal and visit');}
