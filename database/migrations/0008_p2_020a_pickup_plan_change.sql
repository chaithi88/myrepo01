-- P2-020a: Parent pickup-plan change requests (additive). Synthetic/local only.

CREATE TABLE IF NOT EXISTS pickup_plan_change_request (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  student_id    UUID NOT NULL REFERENCES student(id),
  plan_date     DATE NOT NULL,
  requested_by_user_id UUID NOT NULL REFERENCES app_user(id),
  from_method   TEXT,
  to_method     TEXT NOT NULL CHECK (to_method IN ('car', 'bus', 'walker')),
  disposition   TEXT NOT NULL CHECK (disposition IN (
    'applied', 'pending_school_review', 'approved', 'rejected', 'cancelled'
  )),
  cutoff_class  TEXT NOT NULL CHECK (cutoff_class IN (
    'within-cutoff', 'cutoff-passed-school-review'
  )),
  reason        TEXT,
  decided_by_user_id UUID REFERENCES app_user(id),
  decided_at    TIMESTAMPTZ,
  version       INTEGER NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pickup_plan_change_request_student_date_idx
  ON pickup_plan_change_request (school_id, student_id, plan_date);
