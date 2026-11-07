\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SHOW transaction_read_only;
SELECT current_database(), version();
SELECT count(*) AS public_tables FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';
SELECT route, field, (SELECT count(*) FROM public.idempotency_record i WHERE i.route=x.route AND i.response_body IS NOT NULL AND (i.response_body -> x.field) IS NOT NULL) AS matched FROM (VALUES ('POST /v1/invitations','acceptToken'),('POST /v1/delegations','claimToken')) AS x(route,field);
-- Composite row identifiers only; never response bodies, keys, hashes or tokens.
SELECT actor_id,route,target, '[idempotency key omitted]' AS key_redacted FROM public.idempotency_record WHERE response_body IS NOT NULL AND ((route='POST /v1/invitations' AND (response_body -> 'acceptToken') IS NOT NULL) OR (route='POST /v1/delegations' AND (response_body -> 'claimToken') IS NOT NULL));
SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public' AND ((table_name='idempotency_record' AND column_name='response_status') OR (table_name='student_dismissal' AND column_name IN ('hold_disposition','hold_reason','retain_safe_disposition','retain_responsible_staff_id'))) ORDER BY 1,2;
SELECT to_regclass('public.visit_party') AS visit_party;
SELECT format('SELECT %L AS table_name, count(*) AS rows FROM public.%I;',table_name,table_name) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name
\gexec
COMMIT;
