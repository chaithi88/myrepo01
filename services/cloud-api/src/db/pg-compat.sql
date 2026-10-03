-- Cloud-api service compatibility shim (W1-022 / P2-039).
-- Applied AFTER database/schema.sql — does not replace schema ownership.
-- PgStore runs this only when migrate:true. TCP default is migrate:false;
-- DevOps applies database/migrations/0012_p2_039_idempotency_response_status.sql.
-- SQLite already stores response_status INTEGER NOT NULL. This ADD is a no-op
-- once schema.sql or migration 0012 has created the column.

ALTER TABLE idempotency_record
  ADD COLUMN IF NOT EXISTS response_status INTEGER NOT NULL DEFAULT 0;
