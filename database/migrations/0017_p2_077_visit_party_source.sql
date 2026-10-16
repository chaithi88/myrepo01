-- P2-077 (ADR-012 / P2-076 guardian arrival, Option A; local synthetic). Additive only.
-- visit_party.actor_role: role the actor confirmed through (GuardianArrivalResponse.visitParty.actorRole,
--   required by the contract; pickup_staff | enhanced_verifier on guardian-arrival rows).
-- visit_party.source: 'checkpoint_confirm' on guardian-arrival rows (contract's optional `source`).
-- Both nullable; existing rows and the QR-validate delegate path (recordDelegateVisitParty) are
-- unchanged and leave them NULL (Q3 open). Safe to apply twice. Not applied to the live demo.
ALTER TABLE visit_party ADD COLUMN IF NOT EXISTS actor_role TEXT;
ALTER TABLE visit_party ADD COLUMN IF NOT EXISTS source TEXT;
