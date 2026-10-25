-- read-only: 0018 object presence on release_reservation
select 'check' as kind, conname as name, convalidated::text as detail from pg_constraint where conrelid='release_reservation'::regclass and conname='release_reservation_exactly_one_party'
union all select 'check_count', 'release_reservation_exactly_one_party', count(*)::text from pg_constraint where conrelid='release_reservation'::regclass and conname='release_reservation_exactly_one_party'
union all select 'index', indexname, indexdef from pg_indexes where tablename='release_reservation' and indexname='release_reservation_one_commit_per_visit_student'
union all select 'fk', c.conname, pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid='release_reservation'::regclass and c.contype='f' and pg_get_constraintdef(c.oid) ~ '\((guardian_user_id|visit_party_id)\)'
union all select 'column', column_name, 'nullable='||is_nullable||' type='||data_type from information_schema.columns where table_schema='public' and table_name='release_reservation' and column_name in ('delegation_id','guardian_user_id','visit_party_id')
union all select 'fk_total', 'release_reservation', count(*)::text from pg_constraint where conrelid='release_reservation'::regclass and contype='f'
union all select 'tables', 'public', count(*)::text from pg_tables where schemaname='public'
order by 1,2;
