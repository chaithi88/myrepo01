-- P2-109e release inventory (read-only). Scope: sessions with school_date 2026-09-25 (any status) plus closed 54860825 (2026-10-09).
\pset footer off
\echo '## sessions (all)'
select id, school_id, school_date, status, mode, version, created_at from dismissal_session order by school_date, id;
\echo '## scope sessions'
select id, school_date, status from dismissal_session where school_date = '2026-09-25' or id = '54860825-d5bf-4a22-871d-52903884630d' order by school_date, id;
\echo '## A. committed release_reservation (release_commit_id set) — counts as a release for P2-115b'
select r.student_id, st.display_name, r.session_id, s.school_date, r.visit_id, r.release_commit_id, r.delegation_id, r.guardian_user_id, r.created_at, r.expires_at
from release_reservation r join dismissal_session s on s.id=r.session_id left join student st on st.id=r.student_id
where (s.school_date='2026-09-25' or s.id='54860825-d5bf-4a22-871d-52903884630d') and r.release_commit_id is not null order by r.created_at;
\echo '## B. student_dismissal release_authorized / handed_over — counts as a release for P2-115b'
select d.student_id, st.display_name, d.session_id, s.school_date, d.visit_id, d.state, d.version, d.release_commit_id
from student_dismissal d join dismissal_session s on s.id=d.session_id left join student st on st.id=d.student_id
where (s.school_date='2026-09-25' or s.id='54860825-d5bf-4a22-871d-52903884630d') and d.state in ('release_authorized','handed_over') order by d.session_id, d.student_id;
\echo '## C. context: all student_dismissal rows in scope (any state)'
select d.student_id, st.display_name, d.session_id, s.school_date, d.visit_id, d.state, d.version, d.release_commit_id
from student_dismissal d join dismissal_session s on s.id=d.session_id left join student st on st.id=d.student_id
where (s.school_date='2026-09-25' or s.id='54860825-d5bf-4a22-871d-52903884630d') order by s.school_date, d.session_id, d.student_id;
\echo '## D. context: uncommitted release_reservation rows in scope (do NOT count)'
select r.id, r.student_id, r.session_id, r.visit_id, r.created_at, r.expires_at from release_reservation r join dismissal_session s on s.id=r.session_id
where (s.school_date='2026-09-25' or s.id='54860825-d5bf-4a22-871d-52903884630d') and r.release_commit_id is null order by r.created_at;
\echo '## E. audit_event (all; timestamps)'
select action, entity_type, entity_id, session_id, outcome, recorded_at from audit_event order by recorded_at;
