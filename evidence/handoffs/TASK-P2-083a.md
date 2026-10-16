# TASK-P2-083a — Restriction contracts (after Backend P2-083 RF-1/2/3)

- **Base:** main `c221b35` (contains P2-083 merge `2911034` → Backend tip `019955a`; verified with `git merge-base --is-ancestor`). Branch `task/P2-083a-restriction-contracts`. Local only (D02): no remotes, nothing pushed.
- **Approval:** Coordinator reports Chandra approved RF-1/2/3 at 11:29 PM CT 2026-10-15. Note: `TASK-P2-083.md` does not itself record that approval wording; cited here as reported by Coordinator.
- **Scope:** contracts/docs/fixtures/handoff only. No cloud-api, app, migration, seed or demo-port change. Synthetic only.

## Definition (current implementation, not policy)
Restricted = the guardian has an active relationship row to the student with a non-empty `restriction_ref` (P2-083 shared `guardianEligibility`). Q2 (which restriction values count) stays **OPEN** for Chandra.

## Codes
| Operation | Restricted guardian | Notes |
|---|---|---|
| `createPickupPlanChangeRequest` | 409 `PICKUP_RESTRICTED` | new on this op; after 403 relationship/permission; nothing written |
| `cancelPickupPlanChangeRequest` (guardian) | 409 `PICKUP_RESTRICTED` | added alongside STALE_VERSION/ALREADY_DECIDED/IDEMPOTENCY_CONFLICT; school_admin unaffected |
| `createDelegation` | 409 `PICKUP_RESTRICTED` | 403 RELATIONSHIP_REQUIRED / PERMISSION_DENIED first; existing delegations not changed |
| `getPickupPlan`, `listPickupPlanChangeRequests` | 403 `RELATIONSHIP_DENIED` | same as no link (fail closed); code was not in the contract before, added consistently with Backend |
| `listGuardianRelationships`, `getParentToday` | restricted student omitted | `restrictionRef` null-only (`type: 'null'`, optional) |

Generic messages only; no `restrictionDetail`, ref or custody text. `PICKUP_RESTRICTED` reuses the P2-076 code.

## Items
1. Omission kept. 'See office' hint: PROPOSAL only, `docs/architecture/GUARDIAN_RESTRICTED_LINK_HINT_PROPOSAL.md` (PROPOSED).
2. 409 added to the three ops with examples + fixtures.
3. 403 RELATIONSHIP_DENIED documented on both plan reads with examples + fixture.
4. `GuardianRelationship.restrictionRef` null-only (kept optional so Backend's `null` still validates). Event `guardian-linked` and staff schemas unchanged (not guardian-facing).

## Files
- `packages/contracts/openapi/openapi.yaml`
- `packages/contracts/scripts/validate-schemas.mjs` (P2-083a block, 5 tests)
- `packages/contracts/fixtures/responses/`: `relationship-list.{null-restriction-ref,omitted-restriction-ref,restricted-omitted}.response.json`, `relationship-list.{restriction-ref,restricted-status,see-office-hint}.invalid.json`, `{pickup-plan-change-create,cancel-plan-change,delegation-create}.pickup-restricted.error.json`, `pickup-plan-read.relationship-denied.error.json`, `pickup-restricted.restriction-detail.invalid.json`
- `docs/architecture/GUARDIAN_RESTRICTED_LINK_HINT_PROPOSAL.md`, `docs/architecture/ARCHITECTURE_STATUS.md`

## Tests
packages/contracts `npm test`: before 145 passed / 0 failed; after 150 passed / 0 failed.

## OPEN (not decided)
- **OPEN-1 (Q2):** which restriction values count as restricted.
- **OPEN-2:** delegate rows check only dates on the delegation creator's relationship, not its `restriction_ref`; unclear whether a restricted creator's delegate should be blocked. Needs Chandra; a follow-on contract is written only if she asks. Existing-delegation semantics are unchanged.
- From P2-083: read access for restricted guardians (403 vs some view, seed `view_today`) depends on Q2; `listDelegations` still scopes by any relationship row.
- Q1, Q3, Q4 from P2-076 unchanged. P2-076/076b semantics intact. RG-016 and SEC-004 stay open.
