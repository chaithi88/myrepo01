# P2-131a4 parent (fixture-level) — Q2 revert + official walker fixture

Base: local main `d3c97391` (P2-131a4b contracts). Branch `task/P2-131p3-revert-fixtures`.
Scope: parent-web only. No live run — Backend Avery Synthetic (`211b90bc`) is unmerged; Coordinator will ping for a live recheck. Demo :5432 / :3003 / :4000 untouched. No throwaway servers started.

## Setup
    git worktree add -b task/P2-131p3-revert-fixtures /workspace/rideguard-wt-parent-p131p3 d3c97391
    npm ci --no-audit --no-fund
    npm run build -w @rideguard/{domain,api-client,ui,device-adapters}

## Official fixtures used (packages/contracts/fixtures/responses/)
- parent-today-child.absent.response.json
- parent-today-child.bus.response.json
- parent-today-child.walker.response.json          (P2-131a2, merge 3fb49100)
- parent-today-child.reverted-expected.response.json (P2-131a4; dismissalState expected, otherMethod null, broadStatus expected, pickupMethod null)

## Suites
`npm test -w @rideguard/<app>` and `npm run typecheck -w @rideguard/<app>`. See final-*.log on the merged commit.
Without the production change (`src/lib/dispositionStatus.ts` helpers + mapper wiring), 4 tests in `test/dispositionRevertFixtures.test.ts` fail. Official fixture UI assertions already matched the pre-change mapper (badge / Self-report behaviour was already correct); the new helpers and allowlist pick make that contract explicit.

## Final suites on merged commit 2ccf479a (8:08 PM CT, Thu 2026-12-03)
`npm test -w @rideguard/<app>` / `npm run typecheck -w @rideguard/<app>`:
parent-web 121/121 (0 fail, 0 skip), parent-mobile 20/20, delegate-web 53/53; tsc 0 errors for all three.
Logs added in an evidence-only commit after 2ccf479a (code tree identical).
