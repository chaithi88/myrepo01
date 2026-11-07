\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SHOW transaction_read_only;
SHOW transaction_isolation;
SELECT current_database();
SELECT table_schema,table_name,table_type FROM information_schema.tables WHERE table_schema='public' AND table_name='dismissal_session';
COMMIT;
