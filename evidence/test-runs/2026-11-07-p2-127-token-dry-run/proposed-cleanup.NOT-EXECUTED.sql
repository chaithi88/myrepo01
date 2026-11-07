-- P2-127 REVIEW ONLY. Never executed. Snapshot has ZERO matched rows in either DB.
-- Intended DB: rideguard_cloud. Intended table: public.idempotency_record.
-- Exact approved row-ID set at snapshot: empty. No UPDATE is needed.
-- FALSE guards deliberately forbid touching newly appearing rows without a new reviewed inventory.
-- Preservation: only the named JSON key; no DELETE, hashes/history/expiry/status/other columns unchanged.
BEGIN;
UPDATE public.idempotency_record
SET response_body = response_body - 'acceptToken'
WHERE FALSE -- exact guarded row-ID set is empty
  AND route = 'POST /v1/invitations'
  AND response_body IS NOT NULL AND (response_body -> 'acceptToken') IS NOT NULL;
UPDATE public.idempotency_record
SET response_body = response_body - 'claimToken'
WHERE FALSE -- exact guarded row-ID set is empty
  AND route = 'POST /v1/delegations'
  AND response_body IS NOT NULL AND (response_body -> 'claimToken') IS NOT NULL;
ROLLBACK; -- text only; no execution authorized in P2-127
