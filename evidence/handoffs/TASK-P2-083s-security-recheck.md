# TASK-P2-083s — Security re-check of RF-1/RF-2/RF-3 (P2-083)

- **Reviewed:** `019955acc3db1f8082febaac9cb9fcfe9df7bac2` (branch `task/P2-083-restricted-guardian-routes`, base `14185691`). Main did not yet contain it at review time.
- **Evidence branch:** `task/P2-083s-security-recheck` (worktree /workspace/rideguard-wt-security-p2083s). Evidence only; no product change; no push.
- **RG-016 and SEC-004 are NOT closed.** SEC-004.md unchanged. Demo 5432/rideguard_cloud untouched. No migration in P2-083 (additive check trivially OK).

## Results (sql.js and PGlite identical)
| # | Item | Result | Where |
|---|---|---|---|
| 1a | /v1/relationships + /parent/today never return raw restrictionRef (single, multi-row, seed Casey) | PASS | guardianService.ts:121-137 (always null), 198-227 |
| 1b | Restricted link omitted (active+restricted both orders → 0 entries; expired+active → 1, ref null) | PASS | guardianService.ts:216-224 |
| 1c | No other route/serializer returns restriction_ref (rg over src) | PASS | only guardianEligibility read (guardianService.ts:846-873), arrival comment |
| 1d | Response shape reveals nothing beyond absence (restricted ≡ never-linked ≡ expired; Today differs only in generatedAt) | PASS | probe RF-1 shape |
| 2a | Plan-change create restricted (single + multi-row both orders) → 409 PICKUP_RESTRICTED, full snapshot unchanged | PASS | pickupPlanService.ts:216-224; guardianService.ts:156-191 |
| 2b | Guardian cancel restricted → 409, nothing written; lift → 200 | PASS | pickupPlanService.ts:684-696 |
| 2c | GET /pickup-plans/:id and /:id/change-requests → 403 RELATIONSHIP_DENIED, generic | PASS | pickupPlanService.ts:342, 414 |
| 2d | **GET /v1/pickup-plans (list, ?studentId) still returns Jordan's plan to restricted AND expired-only guardian (200, plans=1)** | **FAIL (new RF-4, medium)** | pickupPlanService.ts:371-389 (unchanged; scopes by any relationship row, no eligibility/interval); register.ts:1080 |
| 2e | Error bodies leak no restriction detail | PASS | generic "Not available for this student; see the office" |
| 3a | Delegation create restricted → 409, nothing written | PASS | delegationService.ts:167-196 |
| 3b | expired+active both orders → 201, row inserted | PASS | |
| 3c | active+restricted both orders → 409 | PASS | |
| 3d | Existing delegation + visit_party untouched; delegate still 409 VISIT_MISMATCH at reserve | PASS | |
| 4a | Eligible guardian all routes OK; restrict→lift restores | PASS | |
| 4b | P2-082s 17/17, P2-081s 12/12, P2-079s 19/19 per driver | PASS | |
| 4c | cloud-api 711/711 both drivers; tsc 0; teacher 99/99; parent-web 33/33 | PASS | |

## Open — code defects
- **RF-4 (medium, privacy; new):** `listPickupPlans` (GET /v1/pickup-plans) was not moved to guardianEligibility. Restricted guardian and expired-only guardian still read the child's pickup plan (studentId filter passes for any row; no active-interval or restriction check). Inconsistent with 2c (403). Fix: filter allowed students by guardianEligibility === 'eligible' (403 RELATIONSHIP_REQUIRED for ?studentId).
- Low/NOTE: listDelegations still scopes by any relationship row (Backend item 5) — restricted guardian probe returned 200 with no rows seen; not asserted.

## Open — Chandra decisions (not defects)
- Wording: restricted guardian gets 409 PICKUP_RESTRICTED on writes vs 403 for no link, so they can tell they are restricted; reads give 403 RELATIONSHIP_DENIED (indistinguishable). Only the guardian themselves sees this; no third-party leak. Contract lists no 409 on these routes (Backend Architect items 1-3).
- Permission-before-restriction order: restricted guardian lacking the permission gets 403 PERMISSION_DENIED (no restriction signal) — acceptable.
- Whether restricted links should show a "See office" hint instead of being omitted; whether a restricted guardian's existing delegations are voided (Q2/Q3).
