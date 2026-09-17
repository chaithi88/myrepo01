-- P2-004 / RG-011 / SEC-002: Enhanced release reservation table (ADR-008).
-- Postgres: delegation + qr_presentation already in database/schema.sql.
-- Backend-serialized. Additive only. No bay fields.

CREATE TABLE IF NOT EXISTS release_reservation (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  session_id    UUID NOT NULL REFERENCES dismissal_session(id),
  delegation_id UUID NOT NULL REFERENCES delegation(id),
  student_id    UUID NOT NULL REFERENCES student(id),
  visit_id      UUID REFERENCES vehicle_visit(id),
  authorization_revision INTEGER NOT NULL,
  edge_epoch    INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL,
  expires_at    TIMESTAMPTZ NOT NULL,
  release_commit_id UUID,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, idempotency_key)
);

CREATE UNIQUE INDEX IF NOT EXISTS release_reservation_one_commit
  ON release_reservation (release_commit_id)
  WHERE release_commit_id IS NOT NULL;
