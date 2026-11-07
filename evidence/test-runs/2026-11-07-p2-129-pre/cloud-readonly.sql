\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SHOW transaction_read_only;
SHOW transaction_isolation;
SELECT current_database();
-- READ-ONLY SQL for Coordinator; NOT executed against demo/rideguard_cloud.
SELECT school_id, school_date, COUNT(*) AS operational_sessions
FROM dismissal_session WHERE status IN ('active', 'reopened')
GROUP BY school_id, school_date HAVING COUNT(*) > 1;

-- Exact safe row IDs for any blocking duplicate group; no repair.
SELECT s.school_id,s.school_date,s.id,s.status
FROM public.dismissal_session s
JOIN (SELECT school_id,school_date FROM public.dismissal_session
      WHERE status IN ('active','reopened') GROUP BY school_id,school_date HAVING count(*)>1) d
ON s.school_id=d.school_id AND s.school_date=d.school_date
WHERE s.status IN ('active','reopened') ORDER BY s.school_id,s.school_date,s.id;
SELECT status,count(*) AS session_count FROM public.dismissal_session GROUP BY status ORDER BY status;
SELECT intended.column_name, c.data_type,c.is_nullable, (c.column_name IS NOT NULL) AS name_collision
FROM (VALUES ('invalidated_release_commit_id'),('invalidated_at')) intended(column_name)
LEFT JOIN information_schema.columns c ON c.table_schema='public' AND c.table_name='release_reservation' AND c.column_name=intended.column_name
ORDER BY intended.column_name;
SELECT indexname,indexdef FROM pg_catalog.pg_indexes WHERE schemaname='public' AND tablename='dismissal_session' AND indexname='dismissal_session_one_operational_date';
COMMIT;
