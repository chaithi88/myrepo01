-- P2-109 read-only: candidate (visit, student) pairs for the delegate journey that are NOT k's visit …11.
-- Criteria: active session of the Enhanced verifier's school; visit in that session; student on the visit, active,
-- same school; linked to a guardian with create_delegation, no restriction, effective now; no visit_party row for
-- (visit, student); visit not disassociated; visit != bbbb…11.
\pset footer off
select v.id as visit_id, vs.student_id, st.display_name, g.guardian_user_id, s.id as session_id, s.school_date, s.mode, v.state, v.version
from vehicle_visit v
join dismissal_session s on s.id = v.session_id and s.status = 'active' and s.school_id = v.school_id
join membership m on m.user_id = '33333333-3333-4333-8333-333333333305' and m.school_id = v.school_id and 'enhanced_verifier' = any(m.roles)
join visit_student vs on vs.visit_id = v.id
join student st on st.id = vs.student_id and st.active and st.school_id = v.school_id
join guardian_student_relationship g on g.student_id = vs.student_id and g.school_id = v.school_id
  and 'create_delegation' = any(g.permissions) and g.restriction_ref is null
  and g.effective_from <= now() and (g.effective_to is null or g.effective_to > now())
where v.id <> 'bbbb2222-2222-4222-8222-222222222211'
  and not exists (select 1 from visit_party vp where vp.visit_id = v.id and vp.student_id = vs.student_id)
  and not exists (select 1 from visit_disassociation d where d.visit_id = v.id)
order by v.created_at;
-- Context: every visit in an active session, and students eligible for a delegation who have NO visit there.
select 'visits_in_active_sessions' as k, count(*) from vehicle_visit v join dismissal_session s on s.id=v.session_id and s.status='active';
select 'eligible_student_without_visit' as k, st.id, st.display_name, g.guardian_user_id,
  exists(select 1 from student_dismissal sd join dismissal_session s on s.id=sd.session_id and s.status='active' where sd.student_id=st.id) as has_dismissal_in_active_session,
  exists(select 1 from authorized_driver a where a.student_id=st.id and a.status='active') as has_authorized_driver
from student st join guardian_student_relationship g on g.student_id=st.id and 'create_delegation'=any(g.permissions) and g.restriction_ref is null
where st.school_id='22222222-2222-4222-8222-222222222201' and st.active
  and not exists (select 1 from visit_student vs join vehicle_visit v on v.id=vs.visit_id join dismissal_session s on s.id=v.session_id and s.status='active' where vs.student_id=st.id);
