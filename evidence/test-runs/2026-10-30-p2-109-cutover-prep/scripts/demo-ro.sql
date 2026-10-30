\pset footer off
-- P2-109 read-only checks on the DEMO (session forced read-only by PGOPTIONS)
select current_setting('transaction_read_only') as ro, current_setting('data_directory') as data_dir, inet_server_port() as port;
select id, visit_id, verifier_user_id, method, person_ref, authorization_revision, recorded_at from driver_verification order by recorded_at;
select u.id, u.display_name, m.school_id, m.roles, m.version from membership m join app_user u on u.id=m.user_id where u.id in ('33333333-3333-4333-8333-333333333305','33333333-3333-4333-8333-333333333306','33333333-3333-4333-8333-333333333301','33333333-3333-4333-8333-3333333333a6') order by 1;
select v.id as visit_id, v.school_id, v.session_id, s.mode, s.school_date, s.status, v.state, v.version from vehicle_visit v join dismissal_session s on s.id=v.session_id where v.id='bbbb2222-2222-4222-8222-222222222211';
select id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_role, source from visit_party order by recorded_at;
select guardian_user_id, student_id, school_id, permissions, restriction_ref, effective_to from guardian_student_relationship where student_id='44444444-4444-4444-8444-444444444404' order by 1;
select id, student_id, state, authorization_revision, window_end, creator_user_id from delegation order by created_at;
select count(*) as idem_delegation_rows_with_claimToken from idempotency_record where route='POST /v1/delegations' and response_body is not null and (response_body -> 'claimToken') is not null;
select count(*) as idem_invitation_rows_with_acceptToken from idempotency_record where route='POST /v1/invitations' and response_body is not null and (response_body -> 'acceptToken') is not null;
select conname from pg_constraint where conname='release_reservation_exactly_one_party';
