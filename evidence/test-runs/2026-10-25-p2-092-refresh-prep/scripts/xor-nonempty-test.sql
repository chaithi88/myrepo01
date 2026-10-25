\set ON_ERROR_STOP 1
BEGIN;
-- synthetic legacy (pre-0018) delegate reservation, committed, to prove VALIDATE + unique index on non-empty data
INSERT INTO release_reservation (tenant_id,school_id,session_id,delegation_id,student_id,visit_id,authorization_revision,edge_epoch,idempotency_key,expires_at,release_commit_id)
SELECT d.tenant_id, s.school_id, s.id, d.id, d.student_id, NULL, 1, 1, 'p2092-xor-legacy', now()+interval '5 min', gen_random_uuid()
FROM delegation d JOIN dismissal_session s ON s.school_id=d.school_id LIMIT 1;
SELECT count(*) AS legacy_rows FROM release_reservation;
\i /workspace/rideguard-wt-devops-p2092/database/migrations/0018_p2_088_release_reservation_party.sql
SELECT conname, convalidated FROM pg_constraint WHERE conname='release_reservation_exactly_one_party';
SAVEPOINT a;
\set ON_ERROR_STOP 0
INSERT INTO release_reservation (tenant_id,school_id,session_id,delegation_id,student_id,authorization_revision,edge_epoch,idempotency_key,expires_at)
SELECT tenant_id,school_id,session_id,NULL,student_id,1,1,'p2092-xor-neither',expires_at FROM release_reservation LIMIT 1;
ROLLBACK TO a;
ROLLBACK;
