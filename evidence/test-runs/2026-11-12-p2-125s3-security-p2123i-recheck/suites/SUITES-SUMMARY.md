# P2-125s3 suites on 86c7b76f (Security worktree), Fri 2026-11-20 03:05–03:08 CST

| Suite | Result | Failures |
|---|---|---|
| build ui + api-client | exit 0 | — |
| tsc cloud-api | exit 0 | — |
| cloud-api tests (default drivers; files run sqljs + pglite blocks) | 1477 pass / 8 fail / 1 skip of 1486 | P2-042b session.closed/session.reopened (409 SESSION_DATE_ACTIVE) + strict-validator cascade (×2 drivers); P2-042g hold-then-close (×2 drivers) |
| cloud-api tests CLOUD_DB_DRIVER=pglite | 1477 / 8 / 1 — identical set | same |
| rcc typecheck | exit 0 | — |
| rcc tests | 337 pass / 1 fail | realapi/p2044 "maps a server 422 WORKFLOW_TARGET_MISSING" |
| teacher-web typecheck | exit 0 | — |
| teacher-web tests (TAP) | 284 / 1 fail of 285 | P2-085v seed-guard "integration-live exits non-zero against unused port" (regex /# pass 0/ vs child output) |
| parent-web typecheck + tests | exit 0 | — |
| contracts | 253 pass / 0 fail | — |

**Every failure reproduces identically on control 6d6d7da1** (`control-repro-failures.txt`): pre-existing, date/environment dependent
(SESSION_DATE_ACTIVE: an active seed session already exists for today's school date — Nov 20 vs Nov 12 run date), **not regressions of 86c7b76f**.
No new failure attributable to the P2-123i fix. Driver for pglite run asserted via test names "(pglite)" and /health "reports this driver".
