# P2-126c — d0d25eb5 versus a2227ecb

Recorded from the local worktree after a fast-forward of `task/P2-126-qa` 994d36e4 → d0d25eb5484a4c008ad4c602c97b30c107790f42. a2227ecb and 994d36e4 are ancestors of d0d25eb5. No product files were edited in this task.

## Does the SHA match the description?

The Coordinator description is: integrated code SHA `d0d25eb5` = `a2227ecb` + Backend P2-123e fix in `pickupPersonBinding.ts` + docs/contracts/test fixtures.

**Runtime product source:** the only change under `services/cloud-api/src` (and the only change under `services/**/src`, `apps/**/src`, `database/`, `infra/`, domain/ui packages) is:

- `services/cloud-api/src/services/pickupPersonBinding.ts` — after `recordedPickupEligible(..., true)` for a party with `delegation_id`, if the grant is `consumed`, require a live committed reservation (`release_commit_id IS NOT NULL AND invalidated_at IS NULL`); otherwise continue as matched-but-ineligible. Matches P2-120e ruling (b) / TASK-P2-123e.

**Test fixtures / contracts / docs also on the tip** (as described), plus additional already-merged main history between a2227ecb and this merge. That larger tree is recorded honestly and was not silently reduced to a one-file patch.

### Unique versus previously reviewed main 5e4537d1

- `packages/contracts/openapi/openapi.yaml` and `packages/contracts/scripts/validate-schemas.mjs` — P2-120e contract prose for consumed-grant verification (plus earlier P2-120c prose already on 5e4537d1 relative to a2227ecb).
- `services/cloud-api/src/services/pickupPersonBinding.ts` — P2-123e fix above.
- `services/cloud-api/test/consumed-verification-p2-123e.test.ts` — Backend three-driver / pg race tests (added).

### Also present in a2227ecb..d0d25eb5 (already on main before P2-123e)

- `apps/rcc/realapi/p2048c.realapi.test.ts`, `p2096.realapi.test.ts`, `p2118r.realapi.test.ts`, `p2118r2.realapi.test.ts` — P2-124b fixture repairs (2ffe0a2a / ac4fdb22). These are the RCC fixtures used in this task ("test fixtures at d0d25eb5").
- P2-120c/d/e docs and handoffs, board/status, P2-126/126b QA evidence and tests (this branch was merged to main at f7a4780d), P2-129r restore evidence, and Backend P2-123e evidence under `evidence/test-runs/2026-11-12-P2-123e/`.
- No new `database/` migrations after 0019; `migrate.mjs` through d0d25eb5 still applies through `0019_p2_123d_session_release_recovery.sql`.

Parents of the merge commit: `c0bd7f40` (main after P2-120e board) and `51b86682` (task/P2-123e-consumed-verification).
