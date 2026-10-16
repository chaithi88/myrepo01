# TASK-P2-083 — Restricted guardian on guardian-facing routes (Security RF-1, RF-2, RF-3; P2-082s)

- **Base:** main `14185691d3e6e8fd7f316c265dfdff8ee6565979` (verified; contains P2-082 `04e16ea`). Branch `task/P2-083-restricted-guardian-routes`, local only.
- **Impl:** `05eea7a`. The evidence commit follows. No migration, no seed change, no contract change, no app code change. RG-016 and SEC-004 stay open.
- Every decision goes through the shared `guardianEligibility` helper (guardianService.ts; same as guardian-arrival, list-guardians, family match c1/c2). It evaluates **all** rows deterministically: eligible = ≥1 active row and no active row restricted.

## Contract check
- `GuardianRelationship` (openapi.yaml about line 4224): `additionalProperties: false`, `restrictionRef: string|null`, `status` enum `[active, pending-school-approval]`. There is no restricted flag, status or hint field.
- `createPickupPlanChangeRequest`, `createDelegation`, and the pickup-plan reads list only 400/401/403/413/422. **No 409 and no PICKUP_RESTRICTED** for these routes. The contract is silent on restriction there. `PICKUP_RESTRICTED` (409) exists in the contract for guardian-arrival.

## RF-1 — GET /v1/relationships (`listGuardianRelationships`)
- `restrictionRef` is **always null** in the guardian response; the raw ref is never returned.
- A student whose link is restricted is **omitted** (not presented as active). Fail-closed choice: the contract cannot express "restricted", and a 'See office' hint would need a new field.
- One entry per student (most recent active row; permissions = union of active rows). It was previously one entry per raw row. Sorted by student name.
- Callers checked:
  - `GET /v1/relationships` (register.ts about line 886);
  - `GET /v1/parent/today` (guardianService `getParentToday` uses the same list), so a restricted child is now also not shown on Today;
  - staff/admin views (`/v1/relationships/pending`, invitations, imports) do not use this function and are unchanged.
- Seed impact: Casey's only active link (Jordan, `synthetic-restricted-visibility`) is now hidden, so Casey sees only pending Riley.

## RF-2 — pickup plans (`requireActiveRelationship`)
- Order: no active row → 403 `RELATIONSHIP_DENIED` (unchanged). Missing the required permission on all active rows → 403 `PERMISSION_DENIED` (unchanged code, checked before the restriction). Restricted:
  - change-request create and guardian cancel (`requirePlanChangePerm`) → **409 `PICKUP_RESTRICTED`**, generic message, before any write;
  - reads: GET `/v1/pickup-plans/{studentId}` and GET `/v1/pickup-plans/{studentId}/change-requests` → **403 `RELATIONSHIP_DENIED`**, the same as having no link (fail closed, consistent with RF-1 hiding the link). No restriction detail.
- Returned row: the most recent active row with `restrictionRef: null`; no single arbitrary `db.get` (N-2 class fixed).

## RF-3 — delegation create (`requireLinkedWithCreatePerm`)
- Ineligible → 403 `RELATIONSHIP_REQUIRED` (unchanged). Otherwise `create_delegation` is required on some **active** row → 403 `PERMISSION_DENIED` if missing. Restricted → **409 `PICKUP_RESTRICTED`**. All checks run before any write.
- Expired + active rows → allowed (the false 403 is fixed), in either insertion order.
- Existing delegations are **not** voided or changed (a test asserts state and version).

## Items for Architect (contract silent → fail-closed choices)
1. Add a contract way to show a restricted link to its guardian (e.g. `status: restricted` or a `displayHint: 'See office'`), or confirm omission. Today: omitted from /relationships and /parent/today.
2. Add 409 `PICKUP_RESTRICTED` to `createPickupPlanChangeRequest`, `cancelPickupPlanChangeRequest` (guardian) and `createDelegation`, or name another code.
3. Pickup-plan reads for a restricted guardian return 403 `RELATIONSHIP_DENIED`. Confirm, or allow reads (the seed names Casey's link "restricted-visibility" with `view_today`, which suggests some view was intended). This depends on Q2: what a restriction forbids.
4. `restrictionRef` in `GuardianRelationship`: it is now always null for guardians. Consider removing it from the guardian schema.
5. Delegate list (`listDelegations`) still scopes by any relationship row (not eligibility). Unchanged; not named by Security.
6. Existing delegations of a now-restricted guardian are not voided. They are refused at release (P2-082); Chandra decision.

## Existing tests updated (behaviour change, documented in-line with P2-083 comments)
- `guardian-apis-p2-002.test.ts`: Casey lists no children (Jordan restricted hidden); Today does not show Jordan; after the Riley approval only Riley is listed.
- `guardian-isolation-p2-014.test.ts`: Casey's relationship list is `[]` and Today does not show Jordan.
- `pickup-plan-cancel-p2-029a.test.ts`: with permission, restricted Casey's cancel is now 409 `PICKUP_RESTRICTED`. The test then clears the restriction to keep the original `NOT_REQUEST_OWNER` assertion, and restores it.
These pass on the base by design (they encoded the old behaviour).

## Tests `services/cloud-api/test/restricted-guardian-routes-p2-083.test.ts` — 10 per driver (20)
RF-1: unrestricted listed with null ref; restricted not listed and raw ref absent; expired not listed; expired + active gives one entry; seed Casey has no raw ref; staff pending view 200. RF-2: restricted (single and multi-row) → 409, nothing written; reads → 403; unrestricted control (expired + active) → 201 and read 200. RF-3: restricted → 409, nothing written, existing delegation untouched; expired + active (both orders) → 201; permission only on the expired row → 403 PERMISSION_DENIED; no active row → 403 RELATIONSHIP_REQUIRED.

| Run | sql.js (CLOUD_DB_DRIVER unset) | PGlite |
|---|---|---|
| New tests pre-fix on base 1418569 (src stashed) | 8 fail / 10 | 8 fail / 10 (16 total) |
| New tests on impl | 10/10 | 10/10 |
| Full cloud-api npm test (impl) | 711/711 pass | 711/711 pass |

tsc (cloud-api): exit 0. packages/contracts test: 145 passed, exit 0. parent-web unit tests: 29/30 pass. The 1 failure (`planChangeCancel.test.ts`) is environmental: `MODULE_NOT_FOUND @rideguard/api-client` from the shared symlinked node_modules. It fails identically on base 1418569 (`parent-web-test-base-1418569.txt`) and is unrelated to this change (parent-web unit tests do not call the backend).
**Client impact (no app code changed):** parent-web types `restrictionRef: string|null` and the `status` enum still match. It has no handling for `PICKUP_RESTRICTED` or `RELATIONSHIP_DENIED`, so these errors surface through its generic `GuardianApiError` (status + code). A restricted child no longer appears in the parent-web lists or Today.
Outputs: `evidence/test-runs/2026-10-15-p2-083/*.txt`.
