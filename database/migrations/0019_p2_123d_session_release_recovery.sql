-- P2-123d: additive, non-destructive. No data repair, DROP, UPDATE, or DELETE.
-- Reopened is an operational session, so it shares the active slot. Existing duplicate
-- operational rows intentionally fail index creation; operators must review them, never auto-close.
CREATE UNIQUE INDEX IF NOT EXISTS dismissal_session_one_operational_date
  ON dismissal_session (school_id, school_date) WHERE status IN ('active', 'reopened');
-- Preserve the historical commit when return-to-class invalidates electronic permission.
ALTER TABLE release_reservation ADD COLUMN IF NOT EXISTS invalidated_release_commit_id UUID;
ALTER TABLE release_reservation ADD COLUMN IF NOT EXISTS invalidated_at TIMESTAMPTZ;
