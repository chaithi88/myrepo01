# TASK-P2-082 — Restricted delegation creator must not satisfy Enhanced family match (Security N-1, N-2; P2-081s)

- **Base:** main `1f631716fb47ce65a16ab7bb1cef4231cb2dd529` (verified). It contains P2-081 `359459e` and the P2-081s Security evidence `4c301fb` (merged at `4678658`). The work started on `b4fc7d1` and was fast-forwarded to `1f63171` before any commit.
- **Impl:** `b01bd1d`. The evidence commit follows. Branch `task/P2-082-restricted-creator`, local only. No migration, no seed change, no contract change. RG-016 and SEC-004 stay open.

## Fix (N-1)
- `authorizationProtocolService.assertVisitFamilyMatch` (c2): the delegation creator must now satisfy `guardianEligibility(db, schoolId, creator, studentId, now) === 'eligible'`. This is the same shared helper (guardianService.ts) used by c1 (P2-081), POST guardian-arrival and GET list-guardians. A creator who is restricted, unlinked or expired → no match → existing fail-closed 409 `VISIT_MISMATCH`, with no restriction data in the body.
- It runs through `assertEnhancedVisitBinding`: reserve-release checks before and inside its transaction, and commit-consumption checks inside its transaction. A denial writes nothing; the reservation, the delegation (state/version unchanged; **no voiding**), visit_party, audit, outbox and idempotency are all unchanged.
- `guardianActiveForStudent` (interval-only, `db.get` of one row) had no remaining callers, so it was removed, along with the now-unused `isActiveInterval` import in that file.
- Code: 409 `VISIT_MISMATCH` (the contract's family-match fail-closed code). No conflict.
- Whether a restricted creator's delegations should also be voided is not decided here (Security flagged it for Q2). The match simply fails closed.

## N-2 — fixed (cheap, deterministic, in the shared helper)
`guardianEligibility` already evaluates **all** active rows: eligible only if ≥1 row is active and no active row is restricted; restricted if any active row is restricted; ineligible if none is active. N-2 came only from `guardianActiveForStudent`'s single arbitrary `db.get` row, and that function is gone. The helper itself is unchanged, so GET list-guardians and POST guardian-arrival behaviour is unchanged; their P2-077/077b/081 tests pass in the full suites.

## Other callers / similar single-row relationship checks (left unchanged; not named by Security)
- `guardianActiveForStudent`: the only caller was c2 at authorizationProtocolService.ts about line 200 (now replaced). QR validate and delegation creation never called it.
- `delegationService.requireLinkedWithCreatePerm` (delegation creation): a `db.get` single row checking interval + `create_delegation` permission. It ignores `restriction_ref` and also picks one row when several exist (N-2-like). Not changed.
- `guardianService.requireActiveRelationship` (pickup-plan routes in pickupPlanService): a `db.get` single row, interval only. Not changed.
- `guardianService.listGuardianRelationships`: filters all rows by interval. Not changed.
- QR validate (`validateQrPresentation`) relies on delegation state/window/token, not on the creator's relationship. Not changed.
These are listed for Security/Architect; they are guardian self-service paths, not the Enhanced family match.

## Tests `services/cloud-api/test/restricted-creator-p2-082.test.ts` — 10 per driver (20)
- creator restricted / expired / unlinked after QR validate → reserve 409 VISIT_MISMATCH, snapshot (incl. delegation rows) unchanged (3)
- creator restricted / expired / unlinked between reserve and commit → commit 409, reservation lock and delegation unchanged (3)
- N-2: active unrestricted + active restricted rows, in both insertion orders → 409 (2); expired restricted row + active unrestricted row → 200 (1)
- unrestricted creator control: QR validate → reserve 200 → commit 200

| Run | sql.js (CLOUD_DB_DRIVER unset) | PGlite |
|---|---|---|
| New tests pre-fix on base 1f63171 (src stashed) | 5 fail / 10 | 5 fail / 10 (10 total) |
| New tests on impl | 10/10 | 10/10 |
| Full cloud-api npm test (impl) | 691/691 pass | 691/691 pass |

The pre-fix failures were: restricted reserve, restricted commit, both N-2 mixed-row cases, and the N-2 expired+active case (the old single-row read picked the expired row and wrongly denied). Expired and unlinked creators already failed closed before the fix.
tsc (cloud-api): exit 0. packages/contracts test: 145 passed, exit 0.
Outputs: `evidence/test-runs/2026-10-15-p2-082/*.txt`.
