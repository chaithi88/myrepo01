# TASK-P2-085d — Doc status fixes (Option A status; stale RELATIONSHIP_DENIED claims)

- **Base:** latest main `d4f4b38` (same as the SHA Coordinator first named). Branch `task/P2-085d-doc-status`. Local only: no remotes, nothing pushed. Docs/contracts only.

## Checks on main
- P2-077 merged: `fececc5 Merge branch 'task/P2-077-guardian-arrival'` (impl `6104a91`, P2-077b `326047b`; board `74b73d8`).
- `rg RELATIONSHIP_DENIED services/cloud-api/src`: only a comment (guardianService.ts:148) saying it is a deprecated alias and no longer emitted. No throw.

## Changes
- (a) `docs/architecture/RG016_GUARDIAN_ARRIVAL_PROPOSAL.md` line 3: approved ~9:30 PM CT Oct 15 (override, kept); implemented in P2-077 (merged `fececc5`) and later merges; not in the running demo.
- (b) Removed "Backend still emits DENIED" claims: `openapi.yaml` (getPickupPlan and listPickupPlanChangeRequests 403, ~1844/~1885; plus createPickupPlanChangeRequest 403 ~1928), `GUARDIAN_RELATIONSHIP_ERROR_CODES.md:8` (and line 17 tense), `ARCHITECTURE_STATUS.md:46`. DENIED stays a deprecated alias.

## Tests
packages/contracts `npm test`: before 155/0; after 155/0 (no test changes).

## Other stale spots found (not edited — outside the brief or other owners)
- `packages/contracts/openapi/openapi.yaml:21-22` (info description): P2-076 / P2-076b "Not yet implemented in cloud-api." — stale since P2-077/077b.
- `docs/architecture/ARCHITECTURE_STATUS.md:15` ADR-012 row: "Contracts only (P2-076); cloud-api pending." — stale.
- Security-owned: `tests/security/parent-delegate-authz.mjs` (model returns/asserts DENIED at 55, 248, 268, 293, 313), `docs/security/parent-delegate-threat-slice.md:171`, `docs/security/security-test-plan.md:62` (AB-PD-01).
- `docs/delivery/tasks.csv` rows P2-083/083a/083s mention DENIED as it was at the time (historical; not stale).
- RG-016 and SEC-004 stay open.
