-- P2-088 (P2-087 decision D6 = S-A, approved by Chandra Oct 16 2026 9:37 AM CT per the proposal
-- Status line and docs/delivery/tasks.csv; local synthetic). Additive only: no data rewrite.
-- release_reservation gains a party: exactly one of delegation_id (delegate path) or
-- guardian_user_id (Enhanced in-person guardian path, no delegation), plus the recorded
-- visit_party row it was bound to (NF-1). Legacy rows keep delegation_id set and
-- guardian_user_id NULL, so they satisfy the XOR check; visit_party_id stays NULL for them.
-- One committed consumption per (session, student, visit) via a partial unique index.
--
-- P2-099: every statement is re-run safe, so the file applies cleanly on a database that
-- predates 0018 (the demo, at 0017) AND on a fresh database built from database/schema.sql,
-- which already carries the columns, the index and the CHECK constraint. Before P2-099 the bare
-- ADD CONSTRAINT raised "already exists" on a fresh database, which infra/tcp-postgres/migrate.mjs
-- (correctly) treats as fatal for 0002+.
--   - DROP NOT NULL on an already-nullable column is a no-op.
--   - ADD COLUMN IF NOT EXISTS skips the whole subcommand (its FK too) when the column exists.
--   - CREATE UNIQUE INDEX IF NOT EXISTS.
--   - The CHECK is added NOT VALID only when pg_constraint has no row of that name on this table;
--     VALIDATE is then always run (a no-op on an already-valid constraint).
-- Not applied to the live demo.
ALTER TABLE release_reservation ALTER COLUMN delegation_id DROP NOT NULL;
ALTER TABLE release_reservation ADD COLUMN IF NOT EXISTS guardian_user_id UUID REFERENCES app_user(id);
ALTER TABLE release_reservation ADD COLUMN IF NOT EXISTS visit_party_id UUID REFERENCES visit_party(id);
CREATE UNIQUE INDEX IF NOT EXISTS release_reservation_one_commit_per_visit_student
  ON release_reservation (session_id, student_id, visit_id)
  WHERE release_commit_id IS NOT NULL;
DO $p2_088$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'release_reservation_exactly_one_party'
      AND conrelid = 'release_reservation'::regclass
  ) THEN
    ALTER TABLE release_reservation ADD CONSTRAINT release_reservation_exactly_one_party CHECK (
      (delegation_id IS NOT NULL AND guardian_user_id IS NULL)
      OR (delegation_id IS NULL AND guardian_user_id IS NOT NULL)
    ) NOT VALID;
  END IF;
END
$p2_088$;
ALTER TABLE release_reservation VALIDATE CONSTRAINT release_reservation_exactly_one_party;
