-- Cloud-api service compatibility shims (W1-022).
-- Applied AFTER database/schema.sql — does not replace schema ownership.
-- SQLite demo adapter stores response_status; Postgres schema.sql omitted it.

ALTER TABLE idempotency_record
  ADD COLUMN IF NOT EXISTS response_status INTEGER NOT NULL DEFAULT 0;
