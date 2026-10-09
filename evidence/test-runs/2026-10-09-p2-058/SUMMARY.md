# P2-058 test outputs (2026-10-09)

Branch `task/P2-058-dismissal-row-count`, parent main `3165a8e0d6e9b0b05d2c6e82e15354e10e384e2c`.
Impl commit `90e91f8b5ff58dd901e5e9bb5701b400a1fb9f50`. All runs on the impl commit unless stated. Saved as .txt (`*.log` is gitignored).

| File | What | Result |
|------|------|--------|
| npm-test-sqljs.txt | cloud-api `npm test` (sql.js) | 482/482 |
| npm-test-pglite.txt | cloud-api `CLOUD_DB_DRIVER=pglite npm test` | 482/482 |
| new-tests-p2-058.txt | `test/dismissal-row-count-p2-058.test.ts` (18 tests x sql.js + PGlite in one file) | 36/36 |
| prefix-new-tests-on-base-3165a8e.txt | same file on base 3165a8e (temp detached worktree, removed after) | 9 pass / 27 fail |
| tsc-cloud-api.txt | cloud-api `tsc --noEmit` | exit 0 |
| contracts.txt | packages/contracts `npm test` | 102/102 |
| rcc-realapi.txt | `npx vitest run realapi --root apps/rcc` | 32/32 |
| teacher-web-unit.txt | apps/teacher-web `npm test` | 62/62 |
| teacher-web-integration.txt | apps/teacher-web `test:integration` against a temp cloud-api on 127.0.0.1:4758 (fresh sql.js file in /tmp; server stopped and file deleted after) | 6/6 |

Baseline at 3165a8e was 446/446 per driver (P2-057s); +36 = the new file (it runs both drivers itself).

Pre-fix: the 9 that pass on base are the non-discriminating controls (parallel holds and parallel locks,
which happen to serialize on the single-connection drivers; "success response matches list"; "stage vs
stage", which base already refused via the per-student INVALID_TRANSITION; and sql.js non-uuid, since D-4
was PGlite-only). Every hook-based race repro (Security 5c/5d), the lock/stage/exit 0-row cases, D-2,
D-3 and PGlite D-4 fail on base.

Not exercised: the pg (TCP Postgres) driver; `rowCount` is wired in pg-store.ts but there is no pg run here.
Shared demo not restarted; ports 4000/4100/3002/5173 not touched; no seed --force/--reset; no live
migration; apps unchanged. RG-016 open, SEC-004 open.
