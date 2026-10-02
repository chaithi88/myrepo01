-- P2-030a: staff ↔ classroom assignment (specs/08 assigned students, specs/18 class assignments).
-- Fresh schema.sql / schema.sqlite.sql already include the table; IF NOT EXISTS
-- keeps this safe when both are applied. No label column — spec does not define one.

CREATE TABLE IF NOT EXISTS staff_classroom_assignment (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  user_id       UUID NOT NULL REFERENCES app_user(id),
  classroom_id  TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, user_id, classroom_id)
);
