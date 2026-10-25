-- read-only: per public table, row count and newest created_at/updated_at/occurred_at/recorded_at (if such columns exist)
SELECT c.relname AS table_name,
  (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %I', c.relname), false, true, '')))[1]::text::bigint AS n,
  CASE WHEN ts.cols IS NULL THEN '(no ts col)' ELSE coalesce((xpath('/row/m/text()', query_to_xml(format('select greatest(%s)::text m from %I', ts.cols, c.relname), false, true, '')))[1]::text, '(empty)') END AS newest_ts
FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
LEFT JOIN LATERAL (SELECT string_agg(format('max(%I)',column_name),',') cols FROM information_schema.columns WHERE table_schema='public' AND table_name=c.relname AND column_name IN ('created_at','updated_at','occurred_at','recorded_at')) ts ON true
WHERE ns.nspname='public' AND c.relkind='r' ORDER BY 3 DESC, 1;
