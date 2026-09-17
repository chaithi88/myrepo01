-- P2-014 / SEC-013: invitation accept-token hardening (entropy, expiry, one-time).
-- Store hash only — never raw accept token. Additive. Backend-serialized.

ALTER TABLE guardian_invitation
  ADD COLUMN IF NOT EXISTS accept_token_hash TEXT;

ALTER TABLE guardian_invitation
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

ALTER TABLE guardian_invitation
  ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS guardian_invitation_accept_token_hash_uidx
  ON guardian_invitation (accept_token_hash)
  WHERE accept_token_hash IS NOT NULL;
