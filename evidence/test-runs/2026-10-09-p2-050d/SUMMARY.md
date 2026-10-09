# P2-050d test runs (2026-10-09, CT)

Worktree `/workspace/rideguard-wt-backend-p2050d`, branch `task/P2-050d-retain-staff-audit-txn`,
parent `d47c967f91884948b4c34ba1149f682dfc4e6269` (main; contains P2-050b b8abe87 and P2-048d 74cf63a),
impl `1244ebd1a108599cda5ceadbc530c24b81c5b5ce`.

| Run | Command | Result |
| --- | --- | --- |
| cloud-api sql.js | `npm test` (services/cloud-api) | 407/407 pass (baseline on parent: 391/391 — `baseline-parent-sqljs.txt`) — `cloud-api-sqljs.txt` |
| cloud-api PGlite | `CLOUD_DB_DRIVER=pglite npm test` | 407/407 pass (baseline on parent: 391/391 — `baseline-parent-pglite.txt`) — `cloud-api-pglite.txt` |
| new file only | `test/retain-staff-audit-txn-p2-050d.test.ts` | 16 tests (8 per driver), all pass; included above |
| new file vs parent service code | same file with parent `dismissalService.ts` | 8/16 fail as expected (staff 422 x2, forced-failure (a) x2, per driver); (b) passes on parent too because the parent wrote audit after the transaction (see handoff) |
| tsc | `tsc -p services/cloud-api/tsconfig.json --noEmit` | exit 0 — `tsc-cloud-api.txt` |
| root typecheck | `npm run typecheck` | exit 0 — `typecheck-root.txt` |
| contracts | `npm test -w @rideguard/contracts` | 95/95 — `contracts.txt` |
| RCC real API | `npx vitest run realapi --root apps/rcc` | 21/21 — `rcc-realapi.txt` |
| Teacher unit | `npm test` (apps/teacher-web) | 62/62 — `teacher-web-unit.txt` |
| Teacher live | `npm run test:integration` (apps/teacher-web) against an isolated cloud-api from this worktree on 127.0.0.1:4252, temp sql.js file `/tmp/p2050d/teacher-it.sqlite` (server stopped, file deleted after) | 6/6, 0 skipped — `teacher-web-integration-4252.txt` |

Shared demo (ports 4000/4100/3002/5173) not touched. No apps changed. No migration. No seed change.
