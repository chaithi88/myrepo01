BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SHOW transaction_read_only;
SELECT current_database();
SELECT school_id, school_date, COUNT(*) AS operational_rows,
       array_agg(id ORDER BY created_at) AS session_ids,
       array_agg(status ORDER BY created_at) AS statuses
FROM dismissal_session
WHERE status IN ('active','reopened')
GROUP BY school_id, school_date
HAVING COUNT(*) > 1;
SELECT status, count(*) FROM dismissal_session GROUP BY status ORDER BY 1;
SELECT indexname FROM pg_indexes WHERE schemaname='public' AND indexname='dismissal_session_one_operational_date';
SELECT column_name FROM information_schema.columns
 WHERE table_schema='public' AND table_name='release_reservation'
   AND column_name IN ('invalidated_release_commit_id','invalidated_at');
COMMIT;
