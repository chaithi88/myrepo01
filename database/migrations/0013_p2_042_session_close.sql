-- P2-042 (RG-016 A2/B1/C3 server work). Contract: P2-041 on main (ea499f8, merged 03a396f).
-- Additive only: ADD COLUMN IF NOT EXISTS (nullable, no default rewrite) and
-- CREATE TABLE / INDEX IF NOT EXISTS. No DROP, no UPDATE/DELETE of existing rows,
-- no NOT NULL column on an existing table. Safe to apply twice.
-- Does not grant exception_operator. Does not add a custody narrative column.
-- Does not add an evidence registry. migrate:false is the TCP default; DevOps applies.

-- Link used only so a case can name the delegation it concerns (contract field delegationId).
ALTER TABLE exception_case
  ADD COLUMN IF NOT EXISTS delegation_id UUID;

-- A2: named responsible staff for a held student (set by POST /v1/dismissals/{id}/hold).
ALTER TABLE student_dismissal
  ADD COLUMN IF NOT EXISTS held_responsible_staff_id UUID;

-- A2: immutable closure report. Insert-only. Reopen never updates or deletes these rows.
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
CREATE INDEX IF NOT EXISTS session_closure_report_session
  ON session_closure_report (session_id, created_at);

-- B1: authenticated secondary approval bound to proposedResolution + evidenceRevision.
-- valid flips to 0 when a later approval with a different proposal digest is recorded.
CREATE TABLE IF NOT EXISTS exception_secondary_approval (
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
  audit_id            UUID
);
CREATE INDEX IF NOT EXISTS exception_secondary_approval_case
  ON exception_secondary_approval (exception_id, approved_at);

-- C3 mismatched_tag_plate: POST /v1/visits/{id}/resolve with unknown:true records a
-- disassociation of the false observation. It is not an exception resolution.
CREATE TABLE IF NOT EXISTS visit_disassociation (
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
CREATE INDEX IF NOT EXISTS visit_disassociation_visit
  ON visit_disassociation (visit_id, created_at);
