# TASK-P2-081 — Restricted guardian must not satisfy Enhanced family match (Security F-1, P2-079s)

- **Base:** main `06184a061e54c9df1fc26682138b1039a03939aa` (verified). It contains P2-077/077b tip `6bdb430` and the P2-079s Security evidence `d6b4fd3` (merged at `14859ab`). The branch was first cut from `14859ab` and then rebased onto `06184a0`.
- **Impl:** `8be0285`. The evidence commit follows. Branch `task/P2-081-restricted-family-match`, local only, not pushed. No migration, no seed change, no contract change. RG-016 and SEC-004 stay open.

## Fix
- `guardianEligibility()` and its helpers (`activeRelationships`, `isRestrictedRef`) moved **unchanged** from `guardianArrivalService.ts` into `guardianService.ts`, which avoids an import cycle with authorizationProtocolService. `guardianArrivalService` imports and re-exports it. POST guardian-arrival, GET list-guardians and the family match now call the **same** function, so they cannot disagree.
- `authorizationProtocolService.assertVisitFamilyMatch` (c1): a guardian `visit_party` row matches only if `guardianEligibility(...) === 'eligible'`. Previously it used `guardianActiveForStudent`, an interval-only check that ignored `restriction_ref`. A guardian who is now restricted, unlinked or expired falls through to the existing fail-closed 409 `VISIT_MISMATCH`.
- Both paths are covered by the same function, `assertEnhancedVisitBinding`:
  - reserve-release runs it before the transaction and again inside it;
  - commit-consumption runs it inside its transaction (in-tx re-check).
  - A denial throws before any write, so the reservation, grant (delegation state/version), dismissals, visit_party, audit, outbox and idempotency are all unchanged.
- **Code:** 409 `VISIT_MISMATCH`, the contract's family-match fail-closed code (openapi.yaml, P2-059c family-match text, about lines 2207–2253). There is no conflict and no new code. The denial body carries no restriction data.
- **Delegate rows (c2): unchanged.** They still use `guardianActiveForStudent` on the delegation creator (interval only). Note for Security/Architect: c2 therefore still does not consider a creator's `restriction_ref`. It is pre-existing and was out of scope, so it was not changed.
- Side effect (expected): with the shared helper, a stale restricted guardian row now behaves consistently with GET list-guardians (P2-079s noted the inconsistency).

## F-2 (low) — NOT changed (open question for Chandra)
QR overwrite (`recordDelegateVisitParty` UPDATE, authorizationProtocolService.ts about lines 261-268) still leaves the arrival's `actor_role` / `source` on the delegate row. A trivial clear would be to add `actor_role = NULL, source = NULL` to that UPDATE's SET list (one line, no migration). The row would then match a fresh QR-inserted delegate row, which leaves both NULL. Not applied.

## Tests `services/cloud-api/test/restricted-family-match-p2-081.test.ts` — 8 per driver (16)
- restricted / expired / unlinked after arrival → reserve 409 VISIT_MISMATCH, snapshot unchanged (3)
- restricted / expired / unlinked between reserve and commit → commit 409 VISIT_MISMATCH, reservation (no release_commit_id) and grant unchanged (3)
- delegate path unchanged: QR-validated delegate row → reserve 200; revoked delegation row → VISIT_MISMATCH, nothing written
- unrestricted control: arrival → reserve 200 → commit 200

| Run | sql.js (CLOUD_DB_DRIVER unset) | PGlite |
|---|---|---|
| New tests pre-fix on base 06184a0 (src stashed) | 2 fail / 8 | 2 fail / 8 (4 total: restricted reserve and restricted commit) |
| New tests on impl | 8/8 | 8/8 |
| Full cloud-api npm test (impl) | 671/671 pass | 671/671 pass |

Expired and unlinked already failed closed before the fix (the interval check). They are kept as regression guards.
tsc (cloud-api): exit 0. packages/contracts test: 145 passed, exit 0.
Outputs: `evidence/test-runs/2026-10-15-p2-081/*.txt`.
