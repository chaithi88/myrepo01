-- P2-131b / P2-131c (ADR-014 R3; Q-A5 / Q-A6). Additive, non-destructive. No DROP of
-- tables/columns, no UPDATE/DELETE of existing rows, no backfill.
-- Re-apply is a no-op: ADD COLUMN IF NOT EXISTS (0019 pattern) and pg_constraint
-- guards for named CHECKs (0018 pattern).
--
-- Column: student_dismissal.other_method TEXT NULL
-- CHECKs: values in ('bus','walker') when set; set only when state = 'dismissed_other_method';
--         Q-A5 other_method IS NULL OR visit_id IS NULL (dismiss-other never binds a visit;
--         mark-absent may keep visit_id but leaves other_method NULL).

ALTER TABLE student_dismissal
  ADD COLUMN IF NOT EXISTS other_method TEXT NULL;

DO $p2_131_0020$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'student_dismissal_other_method_values'
      AND conrelid = 'student_dismissal'::regclass
  ) THEN
    ALTER TABLE student_dismissal
      ADD CONSTRAINT student_dismissal_other_method_values
      CHECK (other_method IS NULL OR other_method IN ('bus', 'walker'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'student_dismissal_other_method_state'
      AND conrelid = 'student_dismissal'::regclass
  ) THEN
    ALTER TABLE student_dismissal
      ADD CONSTRAINT student_dismissal_other_method_state
      CHECK (other_method IS NULL OR state = 'dismissed_other_method');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'student_dismissal_other_method_unbound'
      AND conrelid = 'student_dismissal'::regclass
  ) THEN
    ALTER TABLE student_dismissal
      ADD CONSTRAINT student_dismissal_other_method_unbound
      CHECK (other_method IS NULL OR visit_id IS NULL);
  END IF;
END
$p2_131_0020$;
