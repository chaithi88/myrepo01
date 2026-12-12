-- P2-131s PRE-APPLY for migration 0020 (FINAL; READ ONLY; SELECT only). RG Security, Thu 2026-12-03 CT.
-- Target migration: database/migrations/0020_p2_131_dismissal_other_method.sql
--   sha256 59941e041a0ef3388d3461f2d26e10d7edba5201c4365d7460236c661ab08556 (46 lines; identical at 7c1920f9 and 3f1c8781).
--   NOT the 211b90bc revision (sha256 0d72b25d...e98c6, 28 lines): that revision lacks CHECK student_dismissal_other_method_unbound.
-- Supersedes preapply-0020.provisional.sql. Run ONLY against the DB you are about to migrate (never edit, never add DML).
-- Whole script is one READ ONLY transaction: any write attempt errors. Safe to run twice.
-- Run:  psql "$CLOUD_DATABASE_URL" -v ON_ERROR_STOP=1 -X -f tests/security/p2-131s/preapply-0020.final.sql
-- GO rule: P0 rows all 'OK'; P1 returns 0 rows OR only rows that match the "211b90bc revision applied" case (see P1b); P3 returns 0 rows; P2 succeeds.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10s';
SET LOCAL lock_timeout = '1s';

-- P0 (blocking unless every row says OK): objects that 0020 / the c2 code depend on already exist.
SELECT 'P0_0019_index' AS check_name, count(*)::int AS found, 1 AS want, CASE WHEN count(*) = 1 THEN 'OK' ELSE 'BLOCK' END AS verdict
  FROM pg_indexes WHERE schemaname = current_schema() AND indexname = 'dismissal_session_one_operational_date'
UNION ALL
SELECT 'P0_0019_columns', count(*)::int, 2, CASE WHEN count(*) = 2 THEN 'OK' ELSE 'BLOCK' END
  FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'release_reservation'
    AND column_name IN ('invalidated_release_commit_id', 'invalidated_at')
UNION ALL
SELECT 'P0_c2_tables', count(*)::int, 6, CASE WHEN count(*) = 6 THEN 'OK' ELSE 'BLOCK' END
  FROM information_schema.tables WHERE table_schema = current_schema()
    AND table_name IN ('student_dismissal', 'visit_disassociation', 'visit_party', 'batch_visit', 'release_reservation', 'audit_event')
UNION ALL
SELECT 'P0_visit_party_source_column', count(*)::int, 1, CASE WHEN count(*) = 1 THEN 'OK' ELSE 'BLOCK' END
  FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'visit_party' AND column_name = 'source'
UNION ALL
SELECT 'P0_student_dismissal_visit_id_nullable', count(*)::int, 1, CASE WHEN count(*) = 1 THEN 'OK' ELSE 'BLOCK' END
  FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'student_dismissal' AND column_name = 'visit_id' AND is_nullable = 'YES';

-- P1 (informational / classifies the starting state): what of 0020 is already there.
--   0 rows            = clean pre-0020 DB: apply the 46-line file.
--   column + 2 CHECKs, no *_unbound = the 211b90bc revision was applied earlier: re-applying the 46-line file adds ONLY the third CHECK (safe if P3 = 0 rows).
--   column + 3 CHECKs = already at the final revision: re-apply is a no-op.
SELECT 'P1_other_method_column' AS item, column_name::text AS detail, data_type::text AS detail2
  FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'student_dismissal' AND column_name = 'other_method'
UNION ALL
SELECT 'P1_constraint', conname::text, pg_get_constraintdef(oid)
  FROM pg_constraint WHERE conrelid = 'student_dismissal'::regclass
    AND conname IN ('student_dismissal_other_method_values', 'student_dismissal_other_method_state', 'student_dismissal_other_method_unbound')
ORDER BY 1, 2;

-- P2 (blocking if it errors): table readable.
SELECT 'P2_student_dismissal_rows' AS check_name, count(*) AS n FROM student_dismissal;

-- P3 (blocking if ANY row is returned): existing data that would make a 0020 CHECK fail (the migration would then fail LOUD and roll the whole file back).
-- to_jsonb() keeps this valid whether or not the column exists yet (before 0020 the column is absent -> 0 rows).
SELECT 'P3_violates_0020_check' AS blocker, d.id, d.state, to_jsonb(d)->>'other_method' AS other_method, (d.visit_id IS NOT NULL) AS has_visit
  FROM student_dismissal d
  WHERE to_jsonb(d)->>'other_method' IS NOT NULL
    AND (to_jsonb(d)->>'other_method' NOT IN ('bus', 'walker') OR d.state <> 'dismissed_other_method' OR d.visit_id IS NOT NULL);

-- P4 (informational): legacy dispositions that will have NULL other_method after 0020 (NULL = legacy/retained; never render as bus/walker).
SELECT 'P4_legacy_disposition_rows' AS info, state, hold_disposition, count(*) AS n
  FROM student_dismissal WHERE state IN ('absent', 'dismissed_other_method')
  GROUP BY state, hold_disposition ORDER BY state, hold_disposition;

-- P5 (informational, demo): rows without a visit (provisioned roster rows under ADR-014) ...
SELECT 'P5_dismissals_without_visit' AS info, count(*) AS n FROM student_dismissal WHERE visit_id IS NULL;
-- ... and operational sessions started BEFORE roster-provisioning code (NOT backfilled).
-- Non-empty => the demo must start a FRESH session date; do not backfill.
SELECT 'P5_operational_sessions_not_provisioned' AS info, s.id AS session_id, s.school_id, s.school_date, s.status,
       count(d.id) AS dismissal_rows,
       (SELECT count(*) FROM student st WHERE st.school_id = s.school_id AND st.active) AS active_students
  FROM dismissal_session s LEFT JOIN student_dismissal d ON d.session_id = s.id
  WHERE s.status IN ('active', 'reopened')
  GROUP BY s.id, s.school_id, s.school_date, s.status
  HAVING count(d.id) < (SELECT count(*) FROM student st WHERE st.school_id = s.school_id AND st.active);

-- P6 (informational): ADD CONSTRAINT ... CHECK takes ACCESS EXCLUSIVE + a table scan (x3). Apply with no live traffic.
SELECT 'P6_table_size' AS info, pg_size_pretty(pg_total_relation_size('student_dismissal')) AS size;
SELECT 'P6_active_backends' AS info, pid, state, xact_start, left(query, 60) AS q
  FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND state <> 'idle';

-- P7 (informational): contract says visit/batch/audit/outbox state columns are TEXT with no CHECK (new states 'cancelled', 'exited',
-- 'clearing', 'closed' and the new audit actions need no schema). A CHECK on state/action/event_type here = the contract is wrong.
SELECT 'P7_check_constraints' AS info, conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def
  FROM pg_constraint
  WHERE contype = 'c'
    AND conrelid IN ('vehicle_visit'::regclass, 'batch'::regclass, 'audit_event'::regclass, 'outbox_event'::regclass, 'student_dismissal'::regclass)
  ORDER BY 2, 3;

-- P8 (informational): pre-apply backup reminder row counts (compare after apply: 0020 must change NO row).
SELECT 'P8_rowcounts' AS info,
       (SELECT count(*) FROM student_dismissal) AS student_dismissal,
       (SELECT count(*) FROM audit_event) AS audit_event,
       (SELECT count(*) FROM outbox_event) AS outbox_event,
       (SELECT count(*) FROM vehicle_visit) AS vehicle_visit,
       (SELECT count(*) FROM batch) AS batch;

ROLLBACK;
