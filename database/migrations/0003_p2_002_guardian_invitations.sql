-- P2-002 / TASK-P2-002: school-issued guardian invitations + ensure relationship exists.
-- Postgres source of truth: database/schema.sql (guardian_student_relationship already present).
-- Backend-serialized. Additive only. No bay fields. Synthetic/local first via SQLite adapter.

CREATE TABLE IF NOT EXISTS guardian_invitation (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  family_id     UUID REFERENCES family(id),
  guardian_user_id UUID NOT NULL REFERENCES app_user(id),
  student_id    UUID NOT NULL REFERENCES student(id),
  issued_by_user_id UUID NOT NULL REFERENCES app_user(id),
  state         TEXT NOT NULL CHECK (state IN (
    'proposed','pending_guardian_approval','pending_school_approval',
    'active','denied','revoked','expired'
  )),
  permissions   TEXT[] NOT NULL,
  note          TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at    TIMESTAMPTZ,
  decided_by_user_id UUID REFERENCES app_user(id),
  version       INTEGER NOT NULL DEFAULT 1
);

CREATE UNIQUE INDEX IF NOT EXISTS guardian_invitation_one_open
  ON guardian_invitation (school_id, guardian_user_id, student_id)
  WHERE state IN ('proposed','pending_guardian_approval','pending_school_approval');
