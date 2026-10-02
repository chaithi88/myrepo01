-- P2-031b: exception case fields, membership version, audit before/after.
-- Fresh schema.sql / schema.sqlite.sql already include these. IF NOT EXISTS
-- keeps this safe when both are applied. No bay columns. No signal columns.

ALTER TABLE membership
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS student_id UUID;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS dismissal_id UUID;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS visit_id UUID;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS lane_id TEXT;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS family_label TEXT;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS restriction_detail TEXT;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS evidence_summary TEXT;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS policy_summary TEXT;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS prior_actions_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS allowed_resolutions_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS evidence_refs_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS secondary_reviewer_required INTEGER NOT NULL DEFAULT 0;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS secondary_reviewer_user_id UUID;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS resolution TEXT;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS opened_at TIMESTAMPTZ;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS actor_id TEXT;
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS actor_role TEXT;

ALTER TABLE audit_event
  ADD COLUMN IF NOT EXISTS before_state TEXT;
ALTER TABLE audit_event
  ADD COLUMN IF NOT EXISTS after_state TEXT;
ALTER TABLE audit_event
  ADD COLUMN IF NOT EXISTS session_id UUID;
