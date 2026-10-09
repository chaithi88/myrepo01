-- P2-042 session close report and secondary-reviewer approval.
-- Additive. Does not grant exception_operator. Does not add a custody narrative column.
-- reviewer_approval_evidence_revision is an opaque revision token, not custody text.

ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS reviewer_approval_user_id UUID;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS reviewer_approval_resolution TEXT;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS reviewer_approval_evidence_revision TEXT;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS reviewer_approval_version INTEGER;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS reviewer_approved_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS session_closure_report (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  session_id    UUID NOT NULL REFERENCES dismissal_session(id),
  closed_by     TEXT NOT NULL,
  session_version INTEGER NOT NULL,
  report_json   TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
