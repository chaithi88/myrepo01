-- P2-050b (Teacher P2-050 gap). Contract: P2-050c DismissalRow on main (c5a7522).
-- Persist the hold/retain detail that GET /v1/dismissals, the session snapshot and the SSE
-- snapshot serve on held/retained rows. Written by POST /v1/dismissals/{id}/hold and
-- POST /v1/dismissals/{id}/retain in the same transaction as the state change.
-- Additive only: nullable ADD COLUMN IF NOT EXISTS. No DROP, no UPDATE/DELETE of existing rows,
-- no NOT NULL column on an existing table, no backfill from audit text (old rows stay NULL and
-- the fields are served as absent). Safe to apply twice. migrate:false is the TCP default;
-- DevOps applies. Not applied to the live demo.
-- Held responsible staff reuses held_responsible_staff_id (0013). No custody narrative column.

-- 'held' | 'retained'; NULL = detail not recorded (row predates P2-050b, or never held/retained).
ALTER TABLE student_dismissal
  ADD COLUMN IF NOT EXISTS hold_disposition TEXT;
-- Operational reason exactly as accepted by hold/retain (E1: not a custody narrative).
ALTER TABLE student_dismissal
  ADD COLUMN IF NOT EXISTS hold_reason TEXT;
-- Retain only: safeDisposition as accepted by retain.
ALTER TABLE student_dismissal
  ADD COLUMN IF NOT EXISTS retain_safe_disposition TEXT;
-- Retain only: staff named on the retain action (held staff stays in held_responsible_staff_id).
ALTER TABLE student_dismissal
  ADD COLUMN IF NOT EXISTS retain_responsible_staff_id UUID;
