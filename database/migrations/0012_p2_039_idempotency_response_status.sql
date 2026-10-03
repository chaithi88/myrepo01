-- P2-039: POST /v1/pickup-plan-change-requests/{id}/cancel writes idempotency_record.response_status.
-- SQLite (database/sqlite/schema.sqlite.sql) already has response_status INTEGER NOT NULL.
-- Fresh database/schema.sql now includes the same NOT NULL column.
-- This additive migration is for databases created before that column existed.
-- IF NOT EXISTS is a no-op when schema.sql already created the column.
-- DEFAULT 0 satisfies NOT NULL for existing rows. It does not drop or rewrite those rows.
-- Cancel permissions and semantics are unchanged.
-- migrate:false is the cloud-api TCP default. DevOps applies this file; do not assume the API applies it.

ALTER TABLE idempotency_record
  ADD COLUMN IF NOT EXISTS response_status INTEGER NOT NULL DEFAULT 0;
