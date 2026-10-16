# TASK-P2-084b — One guardian no-link code: RELATIONSHIP_REQUIRED (contract P2-084a)

- **Base:** main `8df8c54` (verified). It contains P2-084a `efdafb2` (merged during the wait, about 4 minutes after the first check) and P2-084 `9c68055`. The worktree was created on `2175aa9` and fast-forwarded to `8df8c54` before the commit. 2175aa9→8df8c54 changed no `services/` or `apps/` files.
- **Impl:** `a3e6aab`. The evidence commit follows. Branch `task/P2-084b-relationship-required`, local only. No migration, no seed change, no contract change. RG-016 and SEC-004 stay open.

## Changes (P2-084a "Backend delta" 1–3)
1. `guardianService.requireActiveRelationship`: both 403s (no active row; restricted on read paths) now return `RELATIONSHIP_REQUIRED` with the message `No active guardian-student relationship`. This fixes getPickupPlan, listPickupPlanChangeRequests and createPickupPlanChangeRequest. Check order is unchanged: relationship → PERMISSION_DENIED → PICKUP_RESTRICTED (writes).
2. `pickupPlanService.cancelChangeRequest`: the dead DENIED→REQUIRED try/catch translation was removed. Behaviour is identical (still 403 RELATIONSHIP_REQUIRED).
3. Tests: `test/parent-apis-p2-020a.test.ts` "unrelated student denied" and the P2-083 RF-2 read asserts (`restricted-guardian-routes-p2-083.test.ts`) now expect `RELATIONSHIP_REQUIRED`.
- Not changed: by-id delegation read and revoke (OPEN-A, with Chandra).

## Other RELATIONSHIP_DENIED uses (listed; not changed — the contract does not ask Backend to)
- `services/cloud-api/src`: none remain emitted (only a doc comment noting the deprecated alias).
- `packages/contracts`: `validate-schemas.mjs` and fixture `guardian-no-link.relationship-denied-deprecated.error.json`. These are Architect's deprecated-alias checks, so they stay.
- `tests/security/parent-delegate-authz.mjs` (lines 55, 248, 268, 293, 313): Security's standalone model test. It models its own code and does not call cloud-api.
- `docs/security/security-test-plan.md` AB-PD-01 and `docs/security/parent-delegate-threat-slice.md` AB-PD-01: P2-084a says Security updates these on re-check.
- `docs/architecture/*`, `docs/delivery/tasks.csv`: historical/Architect docs.
- Clients: parent-web has no code-specific handling for either code (generic GuardianApiError). No change.

## Tests
| Run | sql.js (CLOUD_DB_DRIVER unset) | PGlite |
|---|---|---|
| Updated tests pre-fix (src at base) | 2 fail (parent-apis "unrelated student denied"; RF-2 reads) | 2 fail (same) |
| Full cloud-api npm test (impl) | 723/723 pass | 723/723 pass |

Pre-fix raw files: `prefix-updated-tests-sqljs.txt` and `prefix-updated-tests-pglite.txt`. Each shows 3 failures because the P2-083 test file runs both drivers internally, so its RF-2 test appears twice per file. There are 4 unique failures in total.
Post-fix: updated test files (parent-apis, P2-083, P2-029a cancel) 43/43 (`new-tests-postfix.txt`). tsc (cloud-api): exit 0. packages/contracts: 155 passed (P2-084a validators included), exit 0. parent-web unit tests: 29/30. The known setup failure in `planChangeCancel.test.ts` (`@rideguard/api-client` not resolvable from the shared symlinked node_modules; same as P2-083/P2-084) is unrelated.
Outputs: `evidence/test-runs/2026-10-16-p2-084b/*.txt`.
