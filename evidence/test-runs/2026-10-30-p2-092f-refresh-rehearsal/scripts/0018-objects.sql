\pset footer off
select conname, contype, convalidated, pg_get_constraintdef(oid) as def from pg_constraint where conrelid='release_reservation'::regclass and conname='release_reservation_exactly_one_party';
select indexname, indexdef from pg_indexes where tablename='release_reservation' and indexname='release_reservation_one_commit_per_visit_student';
select conname, pg_get_constraintdef(oid) as def, convalidated from pg_constraint where conrelid='release_reservation'::regclass and contype='f' and conname in (select conname from pg_constraint where conrelid='release_reservation'::regclass and contype='f') order by conname;
select column_name, data_type, is_nullable from information_schema.columns where table_schema='public' and table_name='release_reservation' and column_name in ('delegation_id','guardian_user_id','visit_party_id') order by column_name;
select count(*) as release_reservation_rows, count(delegation_id) as with_delegation_id from release_reservation;
