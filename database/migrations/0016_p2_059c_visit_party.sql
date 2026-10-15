-- P2-059c (RG-016 family match, Chandra-approved local synthetic). Additive only.
-- Arriving-party link for Enhanced reserve/commit family match (guardians + active delegates;
-- no vehicle / family_id). Exactly one of guardian_user_id or delegation_id.
-- Written only by a successful POST /qr-presentations/validate (delegate path c2).
-- Guardian arrival (c1) has no recording route yet; until a row exists, match fails closed
-- with 409 VISIT_MISMATCH. Safe to apply twice. migrate:false is TCP default; DevOps applies.
-- Not applied to the live demo.

CREATE TABLE IF NOT EXISTS visit_party (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES tenant(id),
  school_id         UUID NOT NULL REFERENCES school(id),
  visit_id          UUID NOT NULL REFERENCES vehicle_visit(id),
  student_id        UUID NOT NULL REFERENCES student(id),
  guardian_user_id  UUID REFERENCES app_user(id),
  delegation_id     UUID REFERENCES delegation(id),
  recorded_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_id          UUID NOT NULL REFERENCES app_user(id),
  CONSTRAINT visit_party_exactly_one_party CHECK (
    (guardian_user_id IS NOT NULL AND delegation_id IS NULL)
    OR (guardian_user_id IS NULL AND delegation_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS visit_party_visit_student
  ON visit_party (visit_id, student_id);

CREATE INDEX IF NOT EXISTS visit_party_school_visit
  ON visit_party (school_id, visit_id);
