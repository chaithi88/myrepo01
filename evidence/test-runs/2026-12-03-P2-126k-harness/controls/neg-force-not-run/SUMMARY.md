# TASK-P2-091 e2e journey run

- Commit under test: `d19d222266572378c16db4451591f2d8b2b4ce43` (worktree HEAD `d19d222266572378c16db4451591f2d8b2b4ce43`)
- DB driver: pg (cloud-api /health persistence=pg)
- PostgreSQL: PostgreSQL 18.4 on x86_64-pc-linux-gnu on 127.0.0.1:55480
- cloud-api: http://127.0.0.1:4185 (AUTH_MODE=signed-synthetic, real HTTP)
- Teacher web: not started
- Started: 12/03/2026, 19:48:07 CST; ended: 12/03/2026, 19:48:08 CST
- Command: `bash tests/e2e-journeys/p2-091/run-p2091.sh d19d222266572378c16db4451591f2d8b2b4ce43 J6`
- Setup: ok
- DB isolation: one fresh DB per journey (all unique): rg_qa_p2091_j6_mx8bqweq

## Totals

| passed | failed | skipped | not-run | total |
|---|---|---|---|---|
| 1 | 1 | 0 | 6 | 8 |

## passed (1)

| step | title | note |
|---|---|---|
| J6.01 | school_admin creates + starts a STANDARD session (next CT day) | OpenAPI createSession/startSession |

## failed (1)

| step | title | error | classification |
|---|---|---|---|
| J6.08 | Standard session exposes no Enhanced reservation: reserve-release on Standard -> 409 MODE_NOT_ENHANCED | TypeError: Cannot read properties of undefined (reading 'visitId') \|     at Object.fn (/tmp/p2091-run-d19d222-339687/tests/e2e-journeys/p2-091/journeys/j6-standard.ts:42:90) \|     at runJourney (/tmp/p2091-run-d19d222-339687/tests/e2e-journeys/p2-091/lib/run | unclassified |

## skipped (0)

_none_

## not-run (6)

| step | title | note |
|---|---|---|
| J6.02 | Stage Jordan (visit -> batch lock/stage -> Teacher acknowledge -> ready_for_pickup) | injected by P2091_QA_FORCE_NOT_RUN=J6.02 |
| J6.03 | Stage Riley on a second visit (for association check) | depends on failed step J6.02 |
| J6.04 | Handoff Jordan under Riley's visit -> 409 NOT_ASSOCIATED, nothing written | depends on failed step J6.02 |
| J6.05 | HANDOFF (Standard, eligible recorded guardian, no verification/reservation) -> 200 release_authorized | depends on failed step J6.02 |
| J6.06 | PHYSICAL HANDOFF -> 200 handed_over | depends on failed step J6.02 |
| J6.07 | Consistent reads: Parent Today (schoolDate) handed_over; Teacher list/snapshot = RCC snapshot; Riley still ready | depends on failed step J6.02 |

## Per journey

- J6: db `rg_qa_p2091_j6_mx8bqweq`, API log `logs/api-J6.txt`, 12/03/2026, 19:48:07 CST → 12/03/2026, 19:48:08 CST

## Evidence

- `results.json` (machine-readable, all steps)
- `http-bodies.jsonl` (every request/response; tokens redacted)
- `logs/api-*.txt` (cloud-api stdout/stderr per journey)
- `logs/migrate.txt` (real infra/tcp-postgres/migrate.mjs output per journey DB; strict, nothing swallowed)
- `logs/teacher-web.txt`, `logs/browser-J1B.txt`, `screens/J1B-*.png`, `logs/browser-J2B.txt`, `screens/J2B-*.png` (Teacher UI journeys)
