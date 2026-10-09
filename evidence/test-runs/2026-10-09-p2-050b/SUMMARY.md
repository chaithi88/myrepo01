# P2-050b test runs (2026-10-09, CT)

Worktree `/workspace/rideguard-wt-backend-p2050b`, branch `task/P2-050b-dismissal-hold-detail`,
parent `a505fece8634a7dff10830d40f7bece8bb8f161c`, impl `42d19186531866ba4455b1cf02c197f160353c23`.

| Run | Command | Result |
| --- | --- | --- |
| cloud-api sql.js | `npm test` (services/cloud-api) | 357/357 pass (baseline on parent: 334/334) — `cloud-api-sqljs.txt` |
| cloud-api PGlite | `CLOUD_DB_DRIVER=pglite npm test` | 357/357 pass (baseline on parent: 334/334) — `cloud-api-pglite.txt` |
| new file only | `test/dismissal-hold-detail-p2-050b.test.ts` | 23 tests (10 per driver + 3 migration), all pass; included above |
| tsc | `tsc -p services/cloud-api/tsconfig.json --noEmit` | exit 0 — `tsc-cloud-api.txt` |
| root typecheck | `npm run typecheck` | exit 0 — `typecheck-root.txt` |
| contracts | `npm test -w @rideguard/contracts` | 90/90 (incl. P2-050c toDto/hold/retain name cross-check) — `contracts.txt` |
| RCC real API | `npx vitest run realapi --root apps/rcc` | 12/12 — `rcc-realapi.txt` |
| Teacher unit | `npm test` (apps/teacher-web) | 62/62 — `teacher-web-unit.txt` |
| Teacher live | `npm run test:integration` (apps/teacher-web) against an isolated cloud-api from this worktree on 127.0.0.1:4251, temp sql.js file `/tmp/p2050b/teacher-it.sqlite` (deleted after) | 6/6, 0 skipped — `teacher-web-integration-4251.txt` |

Shared demo (ports 4000/4100/3002/5173) not touched. No apps changed.
