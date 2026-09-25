-- P2-017 / SEC-005: synthetic CSV roster/guardian import jobs + row audit.
-- Additive. Backend-serialized. Relationship diffs → pending school review only.

CREATE TABLE IF NOT EXISTS import_job (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  created_by_user_id UUID NOT NULL REFERENCES app_user(id),
  source_filename TEXT,
  checksum_sha256 TEXT NOT NULL,
  importer_version TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN (
    'uploaded','validated','rejected','previewed','committed','failed'
  )),
  csv_text      TEXT NOT NULL,
  preview_json  JSONB,
  commit_result_json JSONB,
  error_code    TEXT,
  error_message TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  validated_at  TIMESTAMPTZ,
  committed_at  TIMESTAMPTZ,
  version       INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS import_job_school_checksum_idx
  ON import_job (school_id, checksum_sha256);

CREATE UNIQUE INDEX IF NOT EXISTS import_job_committed_checksum_uidx
  ON import_job (school_id, checksum_sha256)
  WHERE status = 'committed';

CREATE TABLE IF NOT EXISTS import_row (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  import_job_id UUID NOT NULL REFERENCES import_job(id) ON DELETE CASCADE,
  row_number    INTEGER NOT NULL,
  raw_json      JSONB NOT NULL,
  outcome       TEXT NOT NULL CHECK (outcome IN (
    'student_create','student_update','relationship_review','noop','conflict','error','skip'
  )),
  detail_json   JSONB,
  invitation_id UUID REFERENCES guardian_invitation(id),
  UNIQUE (import_job_id, row_number)
);
