-- P2-010 / SEC-014: opaque claim tokens for public resolve + presentation mint/renew.
-- Store hash only. Additive. No bay fields. Synthetic/local only.

CREATE TABLE IF NOT EXISTS delegation_claim (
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

CREATE INDEX IF NOT EXISTS delegation_claim_delegation_id ON delegation_claim (delegation_id);
