# Item 2 — main 2ffe0a2a and 5e4537d1 versus product a2227ecb

Compared read-only from `/workspace/rideguard` (main tip 5e4537d1). No files were copied into the product tree for this check. a2227ecb is an ancestor of both later SHAs. 2ffe0a2a is an ancestor of 5e4537d1.

## 5e4537d1 vs 2ffe0a2a

Only `docs/delivery/tasks.csv` (board note "P2-124b merged").

## Product / runtime paths

No differences in `services/`, `database/`, `infra/`, `apps/**/src/**`, `packages/domain`, `packages/api-client`, `packages/device-adapters`, `packages/ui`, or cloud-api implementation. Item 4d may overlay RCC *test* fixtures only; product SHA under test remains a2227ecb.

## All paths in a2227ecb..2ffe0a2a / a2227ecb..5e4537d1

Non-product (docs / evidence / tests), plus two contract-package files from P2-120c (see exception below):

- tests: `apps/rcc/realapi/p2048c.realapi.test.ts`, `p2096.realapi.test.ts`, `p2118r.realapi.test.ts`, `p2118r2.realapi.test.ts` — P2-124b fixture repairs (2ffe0a2a: "test setup only"; originating commit ac4fdb22).
- docs: `docs/architecture/ARCHITECTURE_STATUS.md`, `docs/architecture/P2-120d_QA_P2-126_RULINGS.md` (added), `docs/delivery/OPEN_DECISIONS.md`, `docs/delivery/tasks.csv`.
- evidence: `evidence/handoffs/TASK-P2-120c.md`, `TASK-P2-120d.md`, `TASK-P2-124b.md`, `evidence/status/DAILY_STATUS.md`, and `evidence/test-runs/2026-11-07-p2-124b-rcc/**`.

## Contract-package exception (not silent "tests/docs only")

`packages/contracts/openapi/openapi.yaml` and `packages/contracts/scripts/validate-schemas.mjs` differ. They come from `d43b1ac1` / merge `880c6f1d` ("P2-120c: contract prose follow-ups ... docs/contracts only, no behavior change"). The OpenAPI diff is prose around fail-closed by-id get/revoke, invitation approve lazy-sweep placement, and related validator assertions. These are not Backend/API runtime sources, but they are not generic docs/evidence/tests either.

This item is therefore **reported, not treated as a clean tests/docs-only tip**. The a2227ecb product tree in this worktree is left unchanged: OpenAPI and validate-schemas.mjs are NOT overlaid. P2-124b real-API test files remain eligible for a recorded test-only overlay in item 4d.
