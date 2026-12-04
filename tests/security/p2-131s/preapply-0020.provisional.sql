-- P2-131s PRE-APPLY for migration 0020 (PROVISIONAL; READ ONLY; SELECT only). Thu 2026-12-03 CT.
BEGIN READ ONLY;

-- P0 (blocking unless results match): migration 0019 objects present (0020 builds on the 0019 schema).
SELECT 'P0_0019_index' AS check_name, count(*) AS found_should_be_1
  FROM pg_indexes WHERE schemaname = current_schema() AND indexname = 'dismissal_session_one_operational_date'
UNION ALL
SELECT 'P0_0019_columns', count(*) FROM information_schema.columns
  WHERE table_schema = current_schema() AND table_name = 'release_reservation'
    AND column_name IN ('invalidated_release_commit_id', 'invalidated_at');   -- should be 2

-- P1 (blocking if rows returned): 0020 not already (partly) applied.
SELECT 'P1_other_method_column_exists' AS conflict, column_name::text AS detail, data_type::text AS detail2
  FROM information_schema.columns
  WHERE table_schema = current_schema() AND table_name = 'student_dismissal' AND column_name = 'other_method'
UNION ALL
SELECT 'P1_constraint_exists', conname::text, NULL
  FROM pg_constraint
  WHERE conrelid = 'student_dismissal'::regclass
    AND conname IN ('student_dismissal_other_method_values', 'student_dismissal_other_method_state');

-- P2 (blocking if it errors): table readable (R3 contract check).
SELECT 'P2_student_dismissal_rows' AS check_name, count(*) AS n FROM student_dismissal;

-- P3 (blocking if rows returned; run ONLY if P1 returned the column row): existing data that would violate the CHECKs.
--   SELECT id, state, other_method FROM student_dismissal
--   WHERE other_method IS NOT NULL
--     AND (other_method NOT IN ('bus','walker') OR state <> 'dismissed_other_method');

-- P4 (informational): legacy dispositions that will have NULL other_method after 0020
-- (NULL = retained or legacy; never to be rendered as bus/walker).
SELECT 'P4_legacy_disposition_rows' AS info, state, hold_disposition, count(*) AS n
  FROM student_dismissal WHERE state IN ('absent', 'dismissed_other_method')
  GROUP BY state, hold_disposition ORDER BY state, hold_disposition;

-- P5 (informational, demo): rows with visit_id NULL (new meaning under R2: provisioned roster rows) ...
SELECT 'P5_dismissals_without_visit' AS info, count(*) AS n FROM student_dismissal WHERE visit_id IS NULL;
-- ... and operational sessions started BEFORE roster-provisioning code (NOT backfilled).
-- Non-empty => demo must start a FRESH session date (contract R2 consequence b); do not backfill.
SELECT 'P5_operational_sessions_not_provisioned' AS info, s.id AS session_id, s.school_id, s.school_date, s.status,
       count(d.id) AS dismissal_rows,
       (SELECT count(*) FROM student st WHERE st.school_id = s.school_id AND st.active) AS active_students
  FROM dismissal_session s LEFT JOIN student_dismissal d ON d.session_id = s.id
  WHERE s.status IN ('active', 'reopened')
  GROUP BY s.id, s.school_id, s.school_date, s.status
  HAVING count(d.id) < (SELECT count(*) FROM student st WHERE st.school_id = s.school_id AND st.active);

-- P6 (informational): lock/impact. ADD CONSTRAINT ... CHECK takes ACCESS EXCLUSIVE + table scan.
SELECT 'P6_table_size' AS info, pg_size_pretty(pg_total_relation_size('student_dismissal')) AS size;
SELECT 'P6_active_backends' AS info, pid, state, xact_start, left(query, 60) AS q
  FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND state <> 'idle';

-- P7 (informational): contract says visit/batch/audit/outbox state columns are TEXT with no CHECK (so 'exited',
-- 'cancelled', 'clearing', 'closed' and the new audit actions need no schema). A CHECK on state/action/event_type = contract wrong.
SELECT 'P7_check_constraints' AS info, conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def
  FROM pg_constraint
  WHERE contype = 'c'
    AND conrelid IN ('vehicle_visit'::regclass, 'batch'::regclass, 'audit_event'::regclass,
                     'outbox_event'::regclass, 'student_dismissal'::regclass);

ROLLBACK;
