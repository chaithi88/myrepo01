# TASK-P2-073 — session close/reopen row-count guards (D-1 pattern)

- **Base:** main `549cb87e42ee2dd8ae3ba02045e78b6f270bda3a` (P2-065/066 merge `06939da`). Impl: `0385a191ae7cd3132d9bad5ee653d186850785e4`. Branch `task/P2-073-close-session-rowcount`. Local only.
- No migration, schema, seed, contracts or new codes. RG-016 / SEC-004 open. No guardian-arrival work.

## Changes (`sessionService.ts`, P2-073 comments at lines 123 581 760 )
| Write | Before | Now |
|---|---|---|
| closeSessionInTransaction `UPDATE dismissal_session SET status='closed'` | ignored row count; version/status read-back passed when a concurrent close won | `changes !== 1` → 409 `STALE_VERSION`. The throw rolls back the whole close: no closure report, audit, outbox or idempotency record. The WHERE clause also pins the pre-checked status. |
| reopenSession `UPDATE ... SET status='reopened'` | same read-back pattern | `changes !== 1` → 409 `STALE_VERSION`, full rollback |
| startSession `UPDATE ... SET status='active'` | row count ignored, returned 200 with the other writer's row | `changes !== 1` → 409 `STALE_VERSION`; WHERE pins `status IN ('draft','ready')`. It is a single statement, so there is nothing else to roll back. |
| createSession (INSERT session + lane), insertSessionOutbox (INSERT) | inserts, not guarded updates | unchanged |

The later read-back checks are kept as integrity checks. There are no other UPDATEs in sessionService.

## Tests
`test/session-rowcount-p2-073.test.ts`, 5 per driver:
- Forced 0-row runs for close, reopen and start: a competing write lands on the row right before the guarded UPDATE.
- A start → close → reopen control: one report, unique audit versions.
- The sequential stale pre-check is unchanged.

| Run | sql.js | PGlite |
|---|---|---|
| New test pre-fix (src at 42c921b; services identical to 549cb87, verified with git diff) | 3 fail / 5 | 3 fail / 5 (6 of 10 total) |
| Full cloud-api `npm test` (`CLOUD_DB_DRIVER` unset for sql.js) | 601/601 | 601/601 |
| `tsc --noEmit` | exit 0 | |

## Throwaway pg probe (12 rounds per pair, `pg-session-race.mts`)
"Violating" means ≠1 winner, an extra closure report, a duplicate audit `state_version`, or a 5xx.
| Pair | pre-fix (549cb87) | post-fix |
|---|---|---|
| close \| close (active v2) | 11/12 violating (double 200, 2 reports, dup audit) | 0 (200 + 409 STALE_VERSION) |
| reopen \| reopen (closed v3) | 12/12 violating (double 200, dup audit) | 0 |
| close \| close after reopen (v4) | 12/12 violating (extra report) | 0 |

A close|reopen race in the same state cannot happen, because each pre-check requires a different status. Reopen|reopen and close-after-reopen cover the reopen path instead.
pg: initdb/pg_ctl at 127.0.0.1:55964, QA harness guard (`pg-guard.jsonl.txt`, credentials masked), DBs `rg_be_p2073_*`. Stopped and deleted (`pg-teardown.txt`). 5432 / rideguard_cloud were never targeted.
Both runs ended with a harmless `database is being accessed by other users` error. It came from the probe not closing its pool before dropping the DB, after all results were printed. The probe now closes the pool first; the cluster was deleted regardless.

Evidence `evidence/test-runs/2026-10-15-p2-073/`: prefix-new-tests-42c921b.txt, npm-test-{sqljs,pglite}.txt, tsc-cloud-api.txt, pg-race-{prefix-549cb87,postfix}.txt, pg-session-race.mts, probe-db.mts, pg-guard.jsonl.txt, pg-teardown.txt.
