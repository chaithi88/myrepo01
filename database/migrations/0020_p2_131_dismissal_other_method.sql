-- P2-131b (ADR-014 R3; t529u). Additive, non-destructive. No DROP of tables/columns,
-- no UPDATE/DELETE of existing rows, no backfill. Every existing row has other_method NULL
-- and therefore satisfies both CHECKs. Safe to apply twice: schema.sql may already have
-- the column and named constraints on a fresh database (migrate applies schema, then 0002+).
--
-- Column: student_dismissal.other_method TEXT NULL
-- CHECKs: values in ('bus','walker') when set; set only when state = 'dismissed_other_method'.

ALTER TABLE student_dismissal
  ADD COLUMN IF NOT EXISTS other_method TEXT NULL;

DO $$
BEGIN
  ALTER TABLE student_dismissal
    ADD CONSTRAINT student_dismissal_other_method_values
    CHECK (other_method IS NULL OR other_method IN ('bus', 'walker'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE student_dismissal
    ADD CONSTRAINT student_dismissal_other_method_state
    CHECK (other_method IS NULL OR state = 'dismissed_other_method');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
