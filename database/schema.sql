-- RideGuard core schema (M0) — synthetic-friendly PostgreSQL DDL
-- Grounded in specs/04_Data_Model_and_API.md
-- NO pickup-bay columns (PRD-004)
-- Not applied to any live school database from this workspace.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ========== Identity & tenancy ==========
CREATE TABLE tenant (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE school (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  name          TEXT NOT NULL,
  timezone      TEXT NOT NULL, -- IANA
  policy_revision INTEGER NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE TABLE app_user (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_oidc_sub TEXT,
  display_name  TEXT NOT NULL,
  email         TEXT,
  phone_e164    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deactivated_at TIMESTAMPTZ
);

CREATE TABLE membership (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  user_id       UUID NOT NULL REFERENCES app_user(id),
  roles         TEXT[] NOT NULL, -- e.g. classroom_staff, pickup_staff, rcc_operator
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deactivated_at TIMESTAMPTZ,
  version       INTEGER NOT NULL DEFAULT 1, -- P2-031b membership CAS
  UNIQUE (school_id, user_id)
);

-- Staff ↔ classroom for "assigned students" (specs/08, specs/18).
-- Presence is the assignment. No broader-role grant and no delegated-staff flag.
CREATE TABLE staff_classroom_assignment (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  user_id       UUID NOT NULL REFERENCES app_user(id),
  classroom_id  TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, user_id, classroom_id)
);

-- ========== Roster ==========
CREATE TABLE student (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  external_id   TEXT,
  display_name  TEXT NOT NULL,
  classroom_id  TEXT,
  active        BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  version       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE family (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  label         TEXT NOT NULL
  -- Family is grouping convenience, never an authorization grant
);

CREATE TABLE guardian_student_relationship (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  guardian_user_id UUID NOT NULL REFERENCES app_user(id),
  student_id    UUID NOT NULL REFERENCES student(id),
  source        TEXT NOT NULL,
  permissions   TEXT[] NOT NULL,
  effective_from TIMESTAMPTZ NOT NULL,
  effective_to  TIMESTAMPTZ,
  restriction_ref TEXT,
  UNIQUE (school_id, guardian_user_id, student_id, effective_from)
);

-- School-issued guardian link invitations (P2-002). Family is never an authz grant.
CREATE TABLE guardian_invitation (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  family_id     UUID REFERENCES family(id),
  guardian_user_id UUID NOT NULL REFERENCES app_user(id),
  student_id    UUID NOT NULL REFERENCES student(id),
  issued_by_user_id UUID NOT NULL REFERENCES app_user(id),
  state         TEXT NOT NULL CHECK (state IN (
    'proposed','pending_guardian_approval','pending_school_approval',
    'active','denied','revoked','expired'
  )),
  permissions   TEXT[] NOT NULL,
  note          TEXT,
  accept_token_hash TEXT,
  expires_at    TIMESTAMPTZ,
  accepted_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at    TIMESTAMPTZ,
  decided_by_user_id UUID REFERENCES app_user(id),
  version       INTEGER NOT NULL DEFAULT 1
);

CREATE UNIQUE INDEX guardian_invitation_one_open
  ON guardian_invitation (school_id, guardian_user_id, student_id)
  WHERE state IN ('proposed','pending_guardian_approval','pending_school_approval');

CREATE UNIQUE INDEX guardian_invitation_accept_token_hash_uidx
  ON guardian_invitation (accept_token_hash)
  WHERE accept_token_hash IS NOT NULL;

CREATE TABLE vehicle (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  plate_jurisdiction TEXT NOT NULL,
  plate_normalized TEXT NOT NULL,
  family_id     UUID REFERENCES family(id),
  UNIQUE (school_id, plate_jurisdiction, plate_normalized)
);

CREATE TABLE rfid_credential (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  identifier    TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'active',
  vehicle_id    UUID REFERENCES vehicle(id),
  assigned_from TIMESTAMPTZ,
  assigned_to   TIMESTAMPTZ,
  UNIQUE (school_id, identifier)
);

CREATE TABLE authorized_driver (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  person_ref    TEXT NOT NULL,
  student_id    UUID NOT NULL REFERENCES student(id),
  status        TEXT NOT NULL DEFAULT 'active',
  version       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE pickup_plan (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  student_id    UUID NOT NULL REFERENCES student(id),
  plan_date     DATE NOT NULL,
  method        TEXT NOT NULL CHECK (method IN ('car', 'bus', 'walker')),
  window_start  TIMESTAMPTZ,
  window_end    TIMESTAMPTZ,
  version       INTEGER NOT NULL DEFAULT 1,
  UNIQUE (school_id, student_id, plan_date)
);

-- Parent pickup-plan change requests (P2-020a) — additive
CREATE TABLE pickup_plan_change_request (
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
  cancel_reason TEXT,
  decided_by_user_id UUID REFERENCES app_user(id),
  decided_at    TIMESTAMPTZ,
  version       INTEGER NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX pickup_plan_change_request_student_date_idx
  ON pickup_plan_change_request (school_id, student_id, plan_date);


CREATE TABLE carpool (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  label         TEXT,
  status        TEXT NOT NULL DEFAULT 'proposed',
  version       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE carpool_participant (
  carpool_id    UUID NOT NULL REFERENCES carpool(id),
  student_id    UUID NOT NULL REFERENCES student(id),
  PRIMARY KEY (carpool_id, student_id)
);

CREATE TABLE carpool_approval (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  carpool_id    UUID NOT NULL REFERENCES carpool(id),
  student_id    UUID NOT NULL REFERENCES student(id),
  approver_kind TEXT NOT NULL CHECK (approver_kind IN ('guardian', 'school')),
  approver_id   UUID NOT NULL,
  decision      TEXT NOT NULL CHECK (decision IN ('approve', 'reject')),
  decided_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  version       INTEGER NOT NULL DEFAULT 1
);

-- ========== Delegation / QR ==========
CREATE TABLE delegation (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  student_id    UUID NOT NULL REFERENCES student(id),
  delegate_name TEXT NOT NULL,
  delegate_contact TEXT NOT NULL,
  school_date   DATE NOT NULL,
  window_start  TIMESTAMPTZ NOT NULL,
  window_end    TIMESTAMPTZ NOT NULL,
  creator_user_id UUID NOT NULL REFERENCES app_user(id),
  authorization_revision INTEGER NOT NULL DEFAULT 1,
  state         TEXT NOT NULL CHECK (state IN (
    'proposed','pending_guardian_approval','pending_school_approval',
    'active','revoked','expired','consumed'
  )),
  consumption_release_commit_id UUID,
  version       INTEGER NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- INV-02: at most one consumption
  CONSTRAINT delegation_one_consumption CHECK (
    (state <> 'consumed') OR (consumption_release_commit_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX delegation_one_active_consumption
  ON delegation (id)
  WHERE state = 'consumed';

CREATE TABLE qr_presentation (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delegation_id UUID NOT NULL REFERENCES delegation(id),
  nonce_hash    TEXT NOT NULL, -- never store raw token
  expires_at    TIMESTAMPTZ NOT NULL,
  key_version   INTEGER NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Opaque SMS/deep-link claim tokens (SEC-014). Store hash only — never raw claim or presentation secrets.
CREATE TABLE delegation_claim (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          UUID NOT NULL REFERENCES tenant(id),
  school_id          UUID NOT NULL REFERENCES school(id),
  delegation_id      UUID NOT NULL REFERENCES delegation(id),
  token_hash         TEXT NOT NULL,
  expires_at         TIMESTAMPTZ NOT NULL,
  access_approved_at TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (token_hash)
);

CREATE INDEX delegation_claim_delegation_id ON delegation_claim (delegation_id);


-- ========== Session & operations (no bay columns) ==========
CREATE TABLE dismissal_session (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  school_date   DATE NOT NULL,
  mode          TEXT NOT NULL CHECK (mode IN ('STANDARD', 'ENHANCED_SECURITY')),
  policy_revision INTEGER NOT NULL,
  status        TEXT NOT NULL DEFAULT 'draft',
  version       INTEGER NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, school_date, id)
);

CREATE TABLE lane (
  id            TEXT NOT NULL,
  school_id     UUID NOT NULL REFERENCES school(id),
  session_id    UUID NOT NULL REFERENCES dismissal_session(id),
  capacity      INTEGER NOT NULL DEFAULT 6,
  PRIMARY KEY (session_id, id)
);

CREATE TABLE vehicle_visit (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  session_id    UUID NOT NULL REFERENCES dismissal_session(id),
  lane_id       TEXT,
  vehicle_id    UUID REFERENCES vehicle(id),
  family_id     UUID REFERENCES family(id),
  state         TEXT NOT NULL,
  version       INTEGER NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
  -- NO bay_id column (PRD-004)
);

CREATE TABLE visit_student (
  visit_id      UUID NOT NULL REFERENCES vehicle_visit(id),
  student_id    UUID NOT NULL REFERENCES student(id),
  PRIMARY KEY (visit_id, student_id)
);

-- P2-059c: arriving party for Enhanced family match (guardians + active delegates; no vehicle).
-- Exactly one of guardian_user_id / delegation_id. Written by POST /qr-presentations/validate (c2).
CREATE TABLE visit_party (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES tenant(id),
  school_id         UUID NOT NULL REFERENCES school(id),
  visit_id          UUID NOT NULL REFERENCES vehicle_visit(id),
  student_id        UUID NOT NULL REFERENCES student(id),
  guardian_user_id  UUID REFERENCES app_user(id),
  delegation_id     UUID REFERENCES delegation(id),
  recorded_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_id          UUID NOT NULL REFERENCES app_user(id),
  actor_role        TEXT,             -- P2-077 (0017) role confirmed through
  source            TEXT,             -- P2-077 (0017) 'checkpoint_confirm' | NULL (QR path unchanged)
  CONSTRAINT visit_party_exactly_one_party CHECK (
    (guardian_user_id IS NOT NULL AND delegation_id IS NULL)
    OR (guardian_user_id IS NULL AND delegation_id IS NOT NULL)
  )
);
CREATE UNIQUE INDEX visit_party_visit_student ON visit_party (visit_id, student_id);
CREATE INDEX visit_party_school_visit ON visit_party (school_id, visit_id);

-- Enhanced release reservation (ADR-008 / RG-011). Reservation ≠ consumption.
CREATE TABLE release_reservation (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  session_id    UUID NOT NULL REFERENCES dismissal_session(id),
  delegation_id UUID REFERENCES delegation(id),          -- P2-088 (0018): nullable; XOR guardian_user_id
  student_id    UUID NOT NULL REFERENCES student(id),
  visit_id      UUID REFERENCES vehicle_visit(id),
  guardian_user_id UUID REFERENCES app_user(id),         -- P2-088 (0018) guardian path party
  visit_party_id   UUID REFERENCES visit_party(id),      -- P2-088 (0018) recorded party bound (NF-1)
  authorization_revision INTEGER NOT NULL,
  edge_epoch    INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL,
  expires_at    TIMESTAMPTZ NOT NULL,
  release_commit_id UUID,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, idempotency_key),
  CONSTRAINT release_reservation_exactly_one_party CHECK (
    (delegation_id IS NOT NULL AND guardian_user_id IS NULL)
    OR (delegation_id IS NULL AND guardian_user_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX release_reservation_one_commit
  ON release_reservation (release_commit_id)
  WHERE release_commit_id IS NOT NULL;
-- P2-088 (0018): one committed consumption per (session, student, visit).
CREATE UNIQUE INDEX release_reservation_one_commit_per_visit_student
  ON release_reservation (session_id, student_id, visit_id)
  WHERE release_commit_id IS NOT NULL;

CREATE TABLE student_dismissal (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  session_id    UUID NOT NULL REFERENCES dismissal_session(id),
  student_id    UUID NOT NULL REFERENCES student(id),
  visit_id      UUID REFERENCES vehicle_visit(id),
  state         TEXT NOT NULL,
  release_commit_id UUID,
  version       INTEGER NOT NULL DEFAULT 1,
  held_responsible_staff_id UUID, -- P2-042 named staff for a held student
  hold_disposition TEXT,        -- P2-050b 'held' | 'retained'; NULL = detail not recorded
  hold_reason   TEXT,           -- P2-050b operational reason as accepted by hold/retain (E1)
  retain_safe_disposition TEXT, -- P2-050b retain safeDisposition
  retain_responsible_staff_id UUID, -- P2-050b staff named on retain
  other_method TEXT,            -- P2-131b ADR-014: bus|walker only on dismissed_other_method
  -- INV-01: one active dismissal record per student per session
  UNIQUE (session_id, student_id),
  CONSTRAINT student_dismissal_other_method_values
    CHECK (other_method IS NULL OR other_method IN ('bus', 'walker')),
  CONSTRAINT student_dismissal_other_method_state
    CHECK (other_method IS NULL OR state = 'dismissed_other_method'),
  CONSTRAINT student_dismissal_other_method_unbound
    CHECK (other_method IS NULL OR visit_id IS NULL)
);

CREATE UNIQUE INDEX student_dismissal_one_handoff
  ON student_dismissal (session_id, student_id)
  WHERE state = 'handed_over';

CREATE TABLE batch (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  session_id    UUID NOT NULL REFERENCES dismissal_session(id),
  lane_id       TEXT NOT NULL,
  state         TEXT NOT NULL,
  version       INTEGER NOT NULL DEFAULT 1
  -- NO bay assignment
);

CREATE TABLE batch_visit (
  batch_id      UUID NOT NULL REFERENCES batch(id),
  visit_id      UUID NOT NULL REFERENCES vehicle_visit(id),
  ordinal       INTEGER NOT NULL,
  PRIMARY KEY (batch_id, visit_id),
  UNIQUE (visit_id) -- a visit in at most one locked batch membership row (app enforces lock timing)
);

CREATE TABLE driver_verification (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id      UUID NOT NULL REFERENCES vehicle_visit(id),
  verifier_user_id UUID NOT NULL REFERENCES app_user(id),
  method        TEXT NOT NULL,
  person_ref    TEXT NOT NULL,
  authorization_revision INTEGER NOT NULL,
  recorded_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE observation (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  session_id    UUID REFERENCES dismissal_session(id),
  device_id     TEXT NOT NULL,
  device_sequence BIGINT NOT NULL,
  observed_at   TIMESTAMPTZ NOT NULL,
  received_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  lane_id       TEXT,
  observation_type TEXT NOT NULL,
  credential_ref TEXT,
  plate_normalized TEXT,
  plate_jurisdiction TEXT,
  quality       DOUBLE PRECISION,
  evidence_pointer TEXT,
  simulation_mode BOOLEAN NOT NULL DEFAULT true,
  loop_occupied BOOLEAN,
  visit_id      UUID REFERENCES vehicle_visit(id),
  association_conflict BOOLEAN NOT NULL DEFAULT false,
  metadata_json JSONB,
  UNIQUE (school_id, device_id, device_sequence)
);

CREATE TABLE device (
  id            TEXT PRIMARY KEY,
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  device_type   TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'enrolled'
);

CREATE TABLE device_health (
  device_id     TEXT NOT NULL REFERENCES device(id),
  recorded_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  state         TEXT NOT NULL,
  detail        TEXT,
  PRIMARY KEY (device_id, recorded_at)
);

CREATE TABLE signal_command (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  session_id    UUID NOT NULL REFERENCES dismissal_session(id),
  batch_id      UUID NOT NULL REFERENCES batch(id),
  controller_epoch INTEGER NOT NULL,
  desired_movement TEXT NOT NULL CHECK (desired_movement IN ('hold', 'authorize_exit')),
  expected_state TEXT NOT NULL,
  interlock_evidence_ref TEXT NOT NULL,
  expires_at    TIMESTAMPTZ NOT NULL,
  issuer        TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  state         TEXT NOT NULL DEFAULT 'proposed',
  UNIQUE (school_id, idempotency_key)
);

CREATE TABLE signal_feedback (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  command_id    UUID NOT NULL REFERENCES signal_command(id),
  observed_at   TIMESTAMPTZ NOT NULL,
  observed_state TEXT NOT NULL
);

-- P2-031b exception case. No bay columns (PRD-004). restriction_detail is school-record
-- only (clients must not send it). allowed_resolutions_json is the specs/07 closed set
-- until a per-type map exists (see handoff). lane_id stays TEXT to match lane.id.
CREATE TABLE exception_case (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  session_id    UUID REFERENCES dismissal_session(id),
  exception_type TEXT NOT NULL,
  severity      TEXT NOT NULL,
  owner_user_id UUID,
  state         TEXT NOT NULL DEFAULT 'open',
  evidence      JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  reason        TEXT,
  version       INTEGER NOT NULL DEFAULT 1,
  student_id    UUID,
  dismissal_id  UUID,
  visit_id      UUID,
  lane_id       TEXT,
  family_label  TEXT,
  restriction_detail TEXT,
  evidence_summary TEXT,
  policy_summary TEXT,
  prior_actions_json TEXT NOT NULL DEFAULT '[]',
  allowed_resolutions_json TEXT NOT NULL DEFAULT '[]',
  evidence_refs_json TEXT NOT NULL DEFAULT '[]',
  secondary_reviewer_required INTEGER NOT NULL DEFAULT 0,
  secondary_reviewer_user_id UUID,
  resolution    TEXT,
  resolved_at   TIMESTAMPTZ,
  opened_at     TIMESTAMPTZ,
  actor_id      TEXT,
  actor_role    TEXT,
  delegation_id UUID -- P2-042
);


-- P2-042 (mirrors migration 0013). Insert-only closure report; reopen does not update it.
CREATE TABLE session_closure_report (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant(id),
  school_id     UUID NOT NULL REFERENCES school(id),
  session_id    UUID NOT NULL REFERENCES dismissal_session(id),
  closed_by     TEXT NOT NULL,
  session_version INTEGER NOT NULL,
  report_json   TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX session_closure_report_session
  ON session_closure_report (session_id, created_at);

-- P2-042 B1 secondary approval (authenticated reviewer; not a named reviewer).
CREATE TABLE exception_secondary_approval (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES tenant(id),
  school_id           UUID NOT NULL REFERENCES school(id),
  exception_id        UUID NOT NULL REFERENCES exception_case(id),
  reviewer_user_id    TEXT NOT NULL,
  reviewer_role       TEXT NOT NULL,
  proposer_user_id    TEXT NOT NULL,
  proposed_resolution TEXT NOT NULL,
  evidence_revision   TEXT NOT NULL,
  proposal_digest     TEXT NOT NULL,
  valid               INTEGER NOT NULL DEFAULT 1,
  approved_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  invalidated_at      TIMESTAMPTZ,
  audit_id            UUID,
  proposal_id         UUID,
  proposal_revision   INTEGER
);
CREATE INDEX exception_secondary_approval_case
  ON exception_secondary_approval (exception_id, approved_at);

-- P2-042d B1: server-stored resolution proposal (see migration 0014).
CREATE TABLE exception_resolution_proposal (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES tenant(id),
  school_id           UUID NOT NULL REFERENCES school(id),
  exception_id        UUID NOT NULL REFERENCES exception_case(id),
  proposer_user_id    TEXT NOT NULL,
  proposed_resolution TEXT NOT NULL,
  evidence_ids_json   TEXT NOT NULL DEFAULT '[]',
  revision            INTEGER NOT NULL,
  evidence_revision   TEXT NOT NULL,
  proposal_digest     TEXT NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  superseded_at       TIMESTAMPTZ,
  audit_id            UUID
);
CREATE UNIQUE INDEX exception_resolution_proposal_revision
  ON exception_resolution_proposal (exception_id, revision);

-- P2-042 C3 visit disassociation (visit resolve unknown:true). Not an exception resolution.
CREATE TABLE visit_disassociation (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES tenant(id),
  school_id         UUID NOT NULL REFERENCES school(id),
  session_id        UUID NOT NULL REFERENCES dismissal_session(id),
  visit_id          UUID NOT NULL REFERENCES vehicle_visit(id),
  actor_id          TEXT NOT NULL,
  prior_vehicle_id  UUID,
  prior_family_id   UUID,
  visit_version     INTEGER NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX visit_disassociation_visit
  ON visit_disassociation (visit_id, created_at);

CREATE TABLE audit_event (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL,
  school_id     UUID NOT NULL,
  actor_id      TEXT NOT NULL,
  action        TEXT NOT NULL,
  entity_type   TEXT NOT NULL,
  entity_id     TEXT NOT NULL,
  reason        TEXT,
  state_version INTEGER,
  policy_revision INTEGER,
  request_id    TEXT,
  outcome       TEXT NOT NULL,
  recorded_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  before_state  TEXT,
  after_state   TEXT,
  session_id    UUID
);

CREATE TABLE outbox_event (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id      UUID NOT NULL UNIQUE,
  tenant_id     UUID NOT NULL,
  school_id     UUID NOT NULL,
  session_id    UUID,
  aggregate_id  TEXT NOT NULL,
  aggregate_version INTEGER NOT NULL,
  event_type    TEXT NOT NULL,
  payload       JSONB NOT NULL,
  recorded_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at  TIMESTAMPTZ
);

CREATE TABLE inbox_receipt (
  event_id      UUID PRIMARY KEY,
  consumer      TEXT NOT NULL,
  processed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sync_checkpoint (
  consumer      TEXT NOT NULL,
  school_id     UUID NOT NULL,
  last_sequence BIGINT NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (consumer, school_id)
);

CREATE TABLE edge_controller_epoch (
  school_id     UUID PRIMARY KEY REFERENCES school(id),
  epoch         INTEGER NOT NULL DEFAULT 1,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE idempotency_record (
  actor_id      TEXT NOT NULL,
  route         TEXT NOT NULL,
  target        TEXT NOT NULL,
  key           TEXT NOT NULL,
  request_hash  TEXT NOT NULL,
  response_status INTEGER NOT NULL, -- P2-039; sqlite already NOT NULL. Migration 0012 backfills existing rows.
  response_body JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, route, target, key)
);

-- ========== Synthetic CSV roster/guardian import (P2-017 / SEC-005) ==========
-- Connector-shaped validate → preview → commit. Relationship/permission diffs
-- become pending school review (guardian_invitation); never silent guardianship.
-- Missing rows in a partial import are NOT deletions. Synthetic data only.

CREATE TABLE import_job (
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

CREATE INDEX import_job_school_checksum_idx
  ON import_job (school_id, checksum_sha256);

CREATE UNIQUE INDEX import_job_committed_checksum_uidx
  ON import_job (school_id, checksum_sha256)
  WHERE status = 'committed';

CREATE TABLE import_row (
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
