-- P2-042d (RG-016 B1, Security P2-042c obs a/b). Contract base: P2-041/P2-041b on main (0198d6f).
-- Additive only: CREATE TABLE / INDEX IF NOT EXISTS and nullable ADD COLUMN IF NOT EXISTS.
-- No DROP, no UPDATE/DELETE of existing rows, no NOT NULL column on an existing table.
-- Safe to apply twice. migrate:false is the TCP default; DevOps applies. Not applied to the live demo.
-- Does not grant exception_operator. No custody narrative column. No evidence registry.

-- B1: the proposed resolution is stored server-side with its proposer. The reviewer approves a
-- proposal by id; the reviewer never authors or edits it. revision is server-owned: it increments
-- for every new proposal on a case (any change to resolution or evidence is a new proposal), and
-- a new proposal supersedes the prior one and invalidates its approvals.
CREATE TABLE IF NOT EXISTS exception_resolution_proposal (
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
CREATE UNIQUE INDEX IF NOT EXISTS exception_resolution_proposal_revision
  ON exception_resolution_proposal (exception_id, revision);

-- B1: bind each approval to the exact server-owned proposal and revision it approved.
ALTER TABLE exception_secondary_approval
  ADD COLUMN IF NOT EXISTS proposal_id UUID;
ALTER TABLE exception_secondary_approval
  ADD COLUMN IF NOT EXISTS proposal_revision INTEGER;
