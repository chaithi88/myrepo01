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
  UNIQUE (school_id, user_id)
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
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  decided_at    TEXT,
  decided_by_user_id TEXT REFERENCES app_user(id),
  version       INTEGER NOT NULL DEFAULT 1
);

CREATE UNIQUE INDEX IF NOT EXISTS guardian_invitation_one_open
  ON guardian_invitation (school_id, guardian_user_id, student_id)
  WHERE state IN ('proposed','pending_guardian_approval','pending_school_approval');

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
  UNIQUE (session_id, student_id)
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
  recorded_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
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

CREATE TABLE IF NOT EXISTS edge_controller_epoch (
  school_id     TEXT PRIMARY KEY REFERENCES school(id),
  epoch         INTEGER NOT NULL DEFAULT 1,
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
