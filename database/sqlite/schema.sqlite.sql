-- RideGuard SQLite adapter schema (W1-001 / RG-006; W1-006 observation metadata + rfid_credential)
-- Source of truth for Postgres semantics: ../schema.sql
-- Type mappings: database/sqlite/README.md
-- Synthetic/local only — no Docker/Postgres on this box (L01).
-- NO pickup-bay columns (PRD-004).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS tenant (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS school (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  name          TEXT NOT NULL,
  timezone      TEXT NOT NULL,
  policy_revision INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS app_user (
  id            TEXT PRIMARY KEY,
  external_oidc_sub TEXT,
  display_name  TEXT NOT NULL,
  email         TEXT,
  phone_e164    TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deactivated_at TEXT
);

CREATE TABLE IF NOT EXISTS membership (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  user_id       TEXT NOT NULL REFERENCES app_user(id),
  roles_json    TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deactivated_at TEXT,
  version       INTEGER NOT NULL DEFAULT 1,
  UNIQUE (school_id, user_id)
);

-- Staff ↔ classroom for assigned students (specs/08, specs/18). No broader-role grant.
CREATE TABLE IF NOT EXISTS staff_classroom_assignment (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  user_id       TEXT NOT NULL REFERENCES app_user(id),
  classroom_id  TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (school_id, user_id, classroom_id)
);

CREATE TABLE IF NOT EXISTS student (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  external_id   TEXT,
  display_name  TEXT NOT NULL,
  classroom_id  TEXT,
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  version       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS family (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  label         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS guardian_student_relationship (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  guardian_user_id TEXT NOT NULL REFERENCES app_user(id),
  student_id    TEXT NOT NULL REFERENCES student(id),
  source        TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to  TEXT,
  restriction_ref TEXT,
  UNIQUE (school_id, guardian_user_id, student_id, effective_from)
);

CREATE TABLE IF NOT EXISTS guardian_invitation (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  family_id     TEXT REFERENCES family(id),
  guardian_user_id TEXT NOT NULL REFERENCES app_user(id),
  student_id    TEXT NOT NULL REFERENCES student(id),
  issued_by_user_id TEXT NOT NULL REFERENCES app_user(id),
  state         TEXT NOT NULL CHECK (state IN (
    'proposed','pending_guardian_approval','pending_school_approval',
    'active','denied','revoked','expired'
  )),
  permissions_json TEXT NOT NULL,
  note          TEXT,
  accept_token_hash TEXT,
  expires_at    TEXT,
  accepted_at   TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  decided_at    TEXT,
  decided_by_user_id TEXT REFERENCES app_user(id),
  version       INTEGER NOT NULL DEFAULT 1
);

CREATE UNIQUE INDEX IF NOT EXISTS guardian_invitation_one_open
  ON guardian_invitation (school_id, guardian_user_id, student_id)
  WHERE state IN ('proposed','pending_guardian_approval','pending_school_approval');

CREATE UNIQUE INDEX IF NOT EXISTS guardian_invitation_accept_token_hash_uidx
  ON guardian_invitation (accept_token_hash)
  WHERE accept_token_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS pickup_plan (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  student_id    TEXT NOT NULL REFERENCES student(id),
  plan_date     TEXT NOT NULL,
  method        TEXT NOT NULL CHECK (method IN ('car', 'bus', 'walker')),
  window_start  TEXT,
  window_end    TEXT,
  version       INTEGER NOT NULL DEFAULT 1,
  UNIQUE (school_id, student_id, plan_date)
);

CREATE TABLE IF NOT EXISTS vehicle (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  plate_jurisdiction TEXT NOT NULL,
  plate_normalized TEXT NOT NULL,
  family_id     TEXT REFERENCES family(id),
  UNIQUE (school_id, plate_jurisdiction, plate_normalized)
);

CREATE TABLE IF NOT EXISTS rfid_credential (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  identifier    TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'active',
  vehicle_id    TEXT REFERENCES vehicle(id),
  assigned_from TEXT,
  assigned_to   TEXT,
  UNIQUE (school_id, identifier)
);

CREATE TABLE IF NOT EXISTS authorized_driver (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  person_ref    TEXT NOT NULL,
  student_id    TEXT NOT NULL REFERENCES student(id),
  status        TEXT NOT NULL DEFAULT 'active',
  version       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS dismissal_session (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  school_date   TEXT NOT NULL,
  mode          TEXT NOT NULL CHECK (mode IN ('STANDARD', 'ENHANCED_SECURITY')),
  policy_revision INTEGER NOT NULL,
  status        TEXT NOT NULL DEFAULT 'draft',
  version       INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (school_id, school_date, id)
);

CREATE TABLE IF NOT EXISTS lane (
  id            TEXT NOT NULL,
  school_id     TEXT NOT NULL REFERENCES school(id),
  session_id    TEXT NOT NULL REFERENCES dismissal_session(id),
  capacity      INTEGER NOT NULL DEFAULT 6,
  PRIMARY KEY (session_id, id)
);

CREATE TABLE IF NOT EXISTS vehicle_visit (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  session_id    TEXT NOT NULL REFERENCES dismissal_session(id),
  lane_id       TEXT,
  vehicle_id    TEXT REFERENCES vehicle(id),
  family_id     TEXT REFERENCES family(id),
  state         TEXT NOT NULL,
  version       INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  -- NO bay_id (PRD-004)
);

CREATE TABLE IF NOT EXISTS visit_student (
  visit_id      TEXT NOT NULL REFERENCES vehicle_visit(id),
  student_id    TEXT NOT NULL REFERENCES student(id),
  PRIMARY KEY (visit_id, student_id)
);

-- P2-059c: arriving party for Enhanced family match (no vehicle). Exactly one party column.
CREATE TABLE IF NOT EXISTS visit_party (
  id                TEXT PRIMARY KEY,
  tenant_id         TEXT NOT NULL REFERENCES tenant(id),
  school_id         TEXT NOT NULL REFERENCES school(id),
  visit_id          TEXT NOT NULL REFERENCES vehicle_visit(id),
  student_id        TEXT NOT NULL REFERENCES student(id),
  guardian_user_id  TEXT REFERENCES app_user(id),
  delegation_id     TEXT REFERENCES delegation(id),
  recorded_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actor_id          TEXT NOT NULL REFERENCES app_user(id),
  actor_role        TEXT,             -- P2-077 (0017) role confirmed through
  source            TEXT,             -- P2-077 (0017) 'checkpoint_confirm' | NULL (QR path unchanged)
  CHECK (
    (guardian_user_id IS NOT NULL AND delegation_id IS NULL)
    OR (guardian_user_id IS NULL AND delegation_id IS NOT NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS visit_party_visit_student ON visit_party (visit_id, student_id);
CREATE INDEX IF NOT EXISTS visit_party_school_visit ON visit_party (school_id, visit_id);

CREATE TABLE IF NOT EXISTS student_dismissal (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  session_id    TEXT NOT NULL REFERENCES dismissal_session(id),
  student_id    TEXT NOT NULL REFERENCES student(id),
  visit_id      TEXT REFERENCES vehicle_visit(id),
  state         TEXT NOT NULL,
  release_commit_id TEXT,
  version       INTEGER NOT NULL DEFAULT 1,
  held_responsible_staff_id TEXT, -- P2-042 named staff for a held student
  hold_disposition TEXT,        -- P2-050b 'held' | 'retained'; NULL = detail not recorded
  hold_reason   TEXT,           -- P2-050b operational reason as accepted by hold/retain (E1)
  retain_safe_disposition TEXT, -- P2-050b retain safeDisposition
  retain_responsible_staff_id TEXT, -- P2-050b staff named on retain
  other_method TEXT,            -- P2-131b ADR-014: bus|walker only on dismissed_other_method
  UNIQUE (session_id, student_id),
  CHECK (other_method IS NULL OR other_method IN ('bus', 'walker')),
  CHECK (other_method IS NULL OR state = 'dismissed_other_method'),
  CHECK (other_method IS NULL OR visit_id IS NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS student_dismissal_one_handoff
  ON student_dismissal (session_id, student_id)
  WHERE state = 'handed_over';

CREATE TABLE IF NOT EXISTS batch (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  session_id    TEXT NOT NULL REFERENCES dismissal_session(id),
  lane_id       TEXT NOT NULL,
  state         TEXT NOT NULL,
  version       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS batch_visit (
  batch_id      TEXT NOT NULL REFERENCES batch(id),
  visit_id      TEXT NOT NULL REFERENCES vehicle_visit(id),
  ordinal       INTEGER NOT NULL,
  PRIMARY KEY (batch_id, visit_id),
  UNIQUE (visit_id)
);

CREATE TABLE IF NOT EXISTS driver_verification (
  id            TEXT PRIMARY KEY,
  visit_id      TEXT NOT NULL REFERENCES vehicle_visit(id),
  verifier_user_id TEXT NOT NULL REFERENCES app_user(id),
  method        TEXT NOT NULL,
  person_ref    TEXT NOT NULL,
  authorization_revision INTEGER NOT NULL,
  recorded_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS observation (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  session_id    TEXT REFERENCES dismissal_session(id),
  device_id     TEXT NOT NULL,
  device_sequence INTEGER NOT NULL,
  observed_at   TEXT NOT NULL,
  received_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  lane_id       TEXT,
  observation_type TEXT NOT NULL,
  credential_ref TEXT,
  plate_normalized TEXT,
  plate_jurisdiction TEXT,
  quality       REAL,
  evidence_pointer TEXT,
  simulation_mode INTEGER NOT NULL DEFAULT 1,
  loop_occupied INTEGER,
  visit_id      TEXT REFERENCES vehicle_visit(id),
  association_conflict INTEGER NOT NULL DEFAULT 0,
  metadata_json TEXT,
  UNIQUE (school_id, device_id, device_sequence)
);

CREATE TABLE IF NOT EXISTS signal_command (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  session_id    TEXT NOT NULL REFERENCES dismissal_session(id),
  batch_id      TEXT NOT NULL REFERENCES batch(id),
  controller_epoch INTEGER NOT NULL,
  desired_movement TEXT NOT NULL CHECK (desired_movement IN ('hold', 'authorize_exit')),
  expected_state TEXT NOT NULL,
  interlock_evidence_ref TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  issuer        TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  state         TEXT NOT NULL DEFAULT 'proposed',
  UNIQUE (school_id, idempotency_key)
);

-- P2-031b exception cases. No bay columns. restriction_detail is not client-writable.
CREATE TABLE IF NOT EXISTS exception_case (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  session_id    TEXT REFERENCES dismissal_session(id),
  exception_type TEXT NOT NULL,
  severity      TEXT NOT NULL,
  owner_user_id TEXT,
  state         TEXT NOT NULL DEFAULT 'open',
  evidence      TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  reason        TEXT,
  version       INTEGER NOT NULL DEFAULT 1,
  student_id    TEXT,
  dismissal_id  TEXT,
  visit_id      TEXT,
  lane_id       TEXT,
  family_label  TEXT,
  restriction_detail TEXT,
  evidence_summary TEXT,
  policy_summary TEXT,
  prior_actions_json TEXT NOT NULL DEFAULT '[]',
  allowed_resolutions_json TEXT NOT NULL DEFAULT '[]',
  evidence_refs_json TEXT NOT NULL DEFAULT '[]',
  secondary_reviewer_required INTEGER NOT NULL DEFAULT 0,
  secondary_reviewer_user_id TEXT,
  resolution    TEXT,
  resolved_at   TEXT,
  opened_at     TEXT,
  actor_id      TEXT,
  actor_role    TEXT,
  delegation_id TEXT -- P2-042
);


-- P2-042 (parity with database/schema.sql and migration 0013). Insert-only; reopen does not update it.
CREATE TABLE IF NOT EXISTS session_closure_report (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  session_id    TEXT NOT NULL REFERENCES dismissal_session(id),
  closed_by     TEXT NOT NULL,
  session_version INTEGER NOT NULL,
  report_json   TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS session_closure_report_session
  ON session_closure_report (session_id, created_at);

-- P2-042 B1 secondary approval (authenticated reviewer; not a named reviewer).
CREATE TABLE IF NOT EXISTS exception_secondary_approval (
  id                  TEXT PRIMARY KEY,
  tenant_id           TEXT NOT NULL REFERENCES tenant(id),
  school_id           TEXT NOT NULL REFERENCES school(id),
  exception_id        TEXT NOT NULL REFERENCES exception_case(id),
  reviewer_user_id    TEXT NOT NULL,
  reviewer_role       TEXT NOT NULL,
  proposer_user_id    TEXT NOT NULL,
  proposed_resolution TEXT NOT NULL,
  evidence_revision   TEXT NOT NULL,
  proposal_digest     TEXT NOT NULL,
  valid               INTEGER NOT NULL DEFAULT 1,
  approved_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  invalidated_at      TEXT,
  audit_id            TEXT,
  proposal_id         TEXT,
  proposal_revision   INTEGER
);
CREATE INDEX IF NOT EXISTS exception_secondary_approval_case
  ON exception_secondary_approval (exception_id, approved_at);

-- P2-042d B1: server-stored resolution proposal (parity with migration 0014).
CREATE TABLE IF NOT EXISTS exception_resolution_proposal (
  id                  TEXT PRIMARY KEY,
  tenant_id           TEXT NOT NULL REFERENCES tenant(id),
  school_id           TEXT NOT NULL REFERENCES school(id),
  exception_id        TEXT NOT NULL REFERENCES exception_case(id),
  proposer_user_id    TEXT NOT NULL,
  proposed_resolution TEXT NOT NULL,
  evidence_ids_json   TEXT NOT NULL DEFAULT '[]',
  revision            INTEGER NOT NULL,
  evidence_revision   TEXT NOT NULL,
  proposal_digest     TEXT NOT NULL,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  superseded_at       TEXT,
  audit_id            TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS exception_resolution_proposal_revision
  ON exception_resolution_proposal (exception_id, revision);

-- P2-042 C3 visit disassociation (visit resolve unknown:true). Not an exception resolution.
CREATE TABLE IF NOT EXISTS visit_disassociation (
  id                TEXT PRIMARY KEY,
  tenant_id         TEXT NOT NULL REFERENCES tenant(id),
  school_id         TEXT NOT NULL REFERENCES school(id),
  session_id        TEXT NOT NULL REFERENCES dismissal_session(id),
  visit_id          TEXT NOT NULL REFERENCES vehicle_visit(id),
  actor_id          TEXT NOT NULL,
  prior_vehicle_id  TEXT,
  prior_family_id   TEXT,
  visit_version     INTEGER NOT NULL,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS visit_disassociation_visit
  ON visit_disassociation (visit_id, created_at);

CREATE TABLE IF NOT EXISTS audit_event (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL,
  school_id     TEXT NOT NULL,
  actor_id      TEXT NOT NULL,
  action        TEXT NOT NULL,
  entity_type   TEXT NOT NULL,
  entity_id     TEXT NOT NULL,
  reason        TEXT,
  state_version INTEGER,
  policy_revision INTEGER,
  request_id    TEXT,
  outcome       TEXT NOT NULL,
  recorded_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  before_state  TEXT,
  after_state   TEXT,
  session_id    TEXT
);

CREATE TABLE IF NOT EXISTS outbox_event (
  id            TEXT PRIMARY KEY,
  event_id      TEXT NOT NULL UNIQUE,
  tenant_id     TEXT NOT NULL,
  school_id     TEXT NOT NULL,
  session_id    TEXT,
  aggregate_id  TEXT NOT NULL,
  aggregate_version INTEGER NOT NULL,
  event_type    TEXT NOT NULL,
  payload_json  TEXT NOT NULL,
  recorded_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  published_at  TEXT
);

CREATE TABLE IF NOT EXISTS idempotency_record (
  actor_id      TEXT NOT NULL,
  route         TEXT NOT NULL,
  target        TEXT NOT NULL,
  key           TEXT NOT NULL,
  request_hash  TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_body TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (actor_id, route, target, key)
);


-- ========== Delegation / QR / Enhanced reservation (P2-004 / RG-011) ==========
CREATE TABLE IF NOT EXISTS delegation (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  student_id    TEXT NOT NULL REFERENCES student(id),
  delegate_name TEXT NOT NULL,
  delegate_contact TEXT NOT NULL,
  school_date   TEXT NOT NULL,
  window_start  TEXT NOT NULL,
  window_end    TEXT NOT NULL,
  creator_user_id TEXT NOT NULL REFERENCES app_user(id),
  authorization_revision INTEGER NOT NULL DEFAULT 1,
  state         TEXT NOT NULL CHECK (state IN (
    'proposed','pending_guardian_approval','pending_school_approval',
    'active','revoked','expired','consumed'
  )),
  consumption_release_commit_id TEXT,
  version       INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK ((state <> 'consumed') OR (consumption_release_commit_id IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS delegation_one_active_consumption
  ON delegation (id)
  WHERE state = 'consumed';

CREATE TABLE IF NOT EXISTS qr_presentation (
  id            TEXT PRIMARY KEY,
  delegation_id TEXT NOT NULL REFERENCES delegation(id),
  nonce_hash    TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  key_version   INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS delegation_claim (
  id                 TEXT PRIMARY KEY,
  tenant_id          TEXT NOT NULL REFERENCES tenant(id),
  school_id          TEXT NOT NULL REFERENCES school(id),
  delegation_id      TEXT NOT NULL REFERENCES delegation(id),
  token_hash         TEXT NOT NULL UNIQUE,
  expires_at         TEXT NOT NULL,
  access_approved_at TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS delegation_claim_delegation_id ON delegation_claim (delegation_id);

CREATE TABLE IF NOT EXISTS release_reservation (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  session_id    TEXT NOT NULL REFERENCES dismissal_session(id),
  delegation_id TEXT REFERENCES delegation(id),          -- P2-088 (0018): nullable; XOR guardian_user_id
  student_id    TEXT NOT NULL REFERENCES student(id),
  visit_id      TEXT REFERENCES vehicle_visit(id),
  guardian_user_id TEXT REFERENCES app_user(id),         -- P2-088 (0018)
  visit_party_id   TEXT REFERENCES visit_party(id),      -- P2-088 (0018)
  authorization_revision INTEGER NOT NULL,
  edge_epoch    INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  release_commit_id TEXT,
  invalidated_release_commit_id TEXT,
  invalidated_at TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (school_id, idempotency_key),
  CONSTRAINT release_reservation_exactly_one_party CHECK (
    (delegation_id IS NOT NULL AND guardian_user_id IS NULL)
    OR (delegation_id IS NULL AND guardian_user_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS release_reservation_one_commit
  ON release_reservation (release_commit_id)
  WHERE release_commit_id IS NOT NULL;
-- P2-088 (0018): one committed consumption per (session, student, visit).
CREATE UNIQUE INDEX IF NOT EXISTS release_reservation_one_commit_per_visit_student
  ON release_reservation (session_id, student_id, visit_id)
  WHERE release_commit_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS edge_controller_epoch (
  school_id     TEXT PRIMARY KEY REFERENCES school(id),
  epoch         INTEGER NOT NULL DEFAULT 1,
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ========== Synthetic CSV roster/guardian import (P2-017 / SEC-005) ==========
CREATE TABLE IF NOT EXISTS import_job (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  created_by_user_id TEXT NOT NULL REFERENCES app_user(id),
  source_filename TEXT,
  checksum_sha256 TEXT NOT NULL,
  importer_version TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN (
    'uploaded','validated','rejected','previewed','committed','failed'
  )),
  csv_text      TEXT NOT NULL,
  preview_json  TEXT,
  commit_result_json TEXT,
  error_code    TEXT,
  error_message TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  validated_at  TEXT,
  committed_at  TEXT,
  version       INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS import_job_school_checksum_idx
  ON import_job (school_id, checksum_sha256);

CREATE UNIQUE INDEX IF NOT EXISTS import_job_committed_checksum_uidx
  ON import_job (school_id, checksum_sha256)
  WHERE status = 'committed';

CREATE TABLE IF NOT EXISTS import_row (
  id            TEXT PRIMARY KEY,
  import_job_id TEXT NOT NULL REFERENCES import_job(id) ON DELETE CASCADE,
  row_number    INTEGER NOT NULL,
  raw_json      TEXT NOT NULL,
  outcome       TEXT NOT NULL CHECK (outcome IN (
    'student_create','student_update','relationship_review','noop','conflict','error','skip'
  )),
  detail_json   TEXT,
  invitation_id TEXT REFERENCES guardian_invitation(id),
  UNIQUE (import_job_id, row_number)
);

-- ========== Parent pickup-plan change requests (P2-020a) ==========
CREATE TABLE IF NOT EXISTS pickup_plan_change_request (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenant(id),
  school_id     TEXT NOT NULL REFERENCES school(id),
  student_id    TEXT NOT NULL REFERENCES student(id),
  plan_date     TEXT NOT NULL,
  requested_by_user_id TEXT NOT NULL REFERENCES app_user(id),
  from_method   TEXT,
  to_method     TEXT NOT NULL CHECK (to_method IN ('car', 'bus', 'walker')),
  disposition   TEXT NOT NULL CHECK (disposition IN (
    'applied', 'pending_school_review', 'approved', 'rejected', 'cancelled'
  )),
  cutoff_class  TEXT NOT NULL CHECK (cutoff_class IN (
    'within-cutoff', 'cutoff-passed-school-review'
  )),
  reason        TEXT,
  cancel_reason TEXT,
  decided_by_user_id TEXT REFERENCES app_user(id),
  decided_at    TEXT,
  version       INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS pickup_plan_change_request_student_date_idx
  ON pickup_plan_change_request (school_id, student_id, plan_date);

-- P2-123d operational slot (reopened sessions remain operational).
CREATE UNIQUE INDEX IF NOT EXISTS dismissal_session_one_operational_date
 ON dismissal_session (school_id, school_date) WHERE status IN ('active', 'reopened');
