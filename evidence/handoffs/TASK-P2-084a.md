# TASK-P2-084a — One guardian no-link code; list omission; delegation by-id OPEN

- **Base:** main `2175aa9` (verified; includes P2-084 merge `211c64f`). Branch `task/P2-084a-relationship-code`. Local only (D02): no remotes, nothing pushed. Synthetic only.
- **Scope:** contracts/docs/fixtures/handoff only. No product code, cloud-api, app, migration, seed or demo port change. P2-076/076b/083a semantics intact. RG-016 and SEC-004 stay open.
- Untracked `evidence/test-runs/2026-10-15-p2-083a-coord/` was already in the worktree (not mine); left untouched and not committed.

## 1. Chosen code: `RELATIONSHIP_REQUIRED` (403)
`RELATIONSHIP_DENIED` is documented as a **deprecated alias** (clients treat both the same). Rationale and registry: `docs/architecture/GUARDIAN_RELATIONSHIP_ERROR_CODES.md`.

Backend on main `2175aa9` today:
| Operation | Backend emits (no link) | Contract after P2-084a |
|---|---|---|
| `listPickupPlans` `?studentId` | `RELATIONSHIP_REQUIRED` | `RELATIONSHIP_REQUIRED` (403 now documented + example) |
| `createDelegation` | `RELATIONSHIP_REQUIRED` | unchanged |
| `cancelPickupPlanChangeRequest` (guardian) | `RELATIONSHIP_REQUIRED` (translated from DENIED) | unchanged |
| `getPickupPlan` | `RELATIONSHIP_DENIED` | `RELATIONSHIP_REQUIRED` (alias noted) |
| `listPickupPlanChangeRequests` | `RELATIONSHIP_DENIED` | `RELATIONSHIP_REQUIRED` (alias noted) |
| `createPickupPlanChangeRequest` | `RELATIONSHIP_DENIED` | `RELATIONSHIP_REQUIRED` (403 now documented) |

### Backend delta (needed; not done here)
1. `services/cloud-api/src/services/guardianService.ts` `requireActiveRelationship`: both `throw new ApiError(403, 'RELATIONSHIP_DENIED', …)` (about lines 175 and 187) → `'RELATIONSHIP_REQUIRED'`, message `'No active guardian-student relationship'`. Fixes getPickupPlan, listChangeRequests, createChangeRequest.
2. `pickupPlanService.ts` `cancelChangeRequest` (about lines 685–694): the DENIED→REQUIRED translation becomes dead; remove or leave (behavior identical).
3. Update tests asserting the old code: `test/parent-apis-p2-020a.test.ts:100`, `test/restricted-guardian-routes-p2-083.test.ts` (RF-2 read asserts). Order of checks unchanged (CROSS_SCHOOL/ROLE → relationship → PERMISSION_DENIED → PICKUP_RESTRICTED on writes).
4. Client: parent-web has no code-specific handling for either code (generic GuardianApiError) — no change needed.
5. Security docs `docs/security/parent-delegate-threat-slice.md` and `security-test-plan.md` (AB-PD-01) cite `RELATIONSHIP_DENIED`; Security to update on re-check (Architect did not edit Security files).

## 2. List omission (current behavior, documented)
`listPickupPlans` and `listDelegations` omit restricted and expired-only children (shared eligibility, P2-084). `listPickupPlans?studentId` for such a child → 403 `RELATIONSHIP_REQUIRED`; `listDelegations?studentId` → empty list (not 403). `listGuardianRelationships` / `getParentToday` omission from P2-083a unchanged. Visibility only; nothing voided.

## 3. OPEN (not decided; Chandra)
- **OPEN-A (Q2/Q3):** a restricted guardian's own delegations are hidden from `listDelegations` but `getDelegation` and `revokeDelegation` by id are creator-scoped and not gated by restriction. Unchanged. Should the list show them revoke-only, or by-id be gated?
- **listDelegations note (carried forward):** list returns empty rather than 403 for a non-eligible `?studentId`, unlike `listPickupPlans`; left as is.
- **Carried:** Q2 (which restriction values count); P2-083a OPEN-2 (delegate rows check only creator dates, not `restriction_ref`); 'See office' hint PROPOSED only; voiding existing delegations; Q1/Q3/Q4.

## Files
- `packages/contracts/openapi/openapi.yaml`
- `packages/contracts/scripts/validate-schemas.mjs` (P2-083a read check updated to canonical code; P2-084a block, 5 tests)
- fixtures/responses: renamed `pickup-plan-read.relationship-denied.error.json` → `pickup-plan-read.relationship-required.error.json`; new `guardian-no-link.relationship-denied-deprecated.error.json`, `pickup-plan-list.student-not-eligible.error.json`, `pickup-plan-list.restricted-and-expired-omitted.response.json`, `pickup-plan-list.all-ineligible.response.json`, `delegation-list.ineligible-omitted.response.json`, `guardian-no-link.restriction-ref-leak.invalid.json`
- `docs/architecture/GUARDIAN_RELATIONSHIP_ERROR_CODES.md` (new), `ARCHITECTURE_STATUS.md`, `GUARDIAN_RESTRICTED_LINK_HINT_PROPOSAL.md` (code reference)

## Tests
packages/contracts `npm test`: before 150 passed / 0 failed; after 155 passed / 0 failed (+5 P2-084a; P2-083a read check updated in place).
