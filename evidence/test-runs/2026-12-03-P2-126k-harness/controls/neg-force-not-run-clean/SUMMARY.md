# TASK-P2-091 e2e journey run

- Commit under test: `d19d222266572378c16db4451591f2d8b2b4ce43` (worktree HEAD `d19d222266572378c16db4451591f2d8b2b4ce43`)
- DB driver: pg (cloud-api /health persistence=pg)
- PostgreSQL: PostgreSQL 18.4 on x86_64-pc-linux-gnu on 127.0.0.1:55480
- cloud-api: http://127.0.0.1:4185 (AUTH_MODE=signed-synthetic, real HTTP)
- Teacher web: not started
- Started: 12/03/2026, 19:48:43 CST; ended: 12/03/2026, 19:48:44 CST
- Command: `bash tests/e2e-journeys/p2-091/run-p2091.sh d19d222266572378c16db4451591f2d8b2b4ce43 J6`
- Setup: ok
- DB isolation: one fresh DB per journey (all unique): rg_qa_p2091_j6_mx8bro0f

## Totals

| passed | failed | skipped | not-run | total |
|---|---|---|---|---|
| 7 | 0 | 0 | 1 | 8 |

## passed (7)

| step | title | note |
|---|---|---|
| J6.01 | school_admin creates + starts a STANDARD session (next CT day) | OpenAPI createSession/startSession |
| J6.02 | Stage Jordan (visit -> batch lock/stage -> Teacher acknowledge -> ready_for_pickup) | specs/03; OpenAPI createVisit/batches/acknowledge-staging/ready |
| J6.03 | Stage Riley on a second visit (for association check) | specs/03 |
| J6.04 | Handoff Jordan under Riley's visit -> 409 NOT_ASSOCIATED, nothing written | OpenAPI authorizeHandoff P2-086a R-2 |
| J6.05 | HANDOFF (Standard, eligible recorded guardian, no verification/reservation) -> 200 release_authorized | OpenAPI authorizeHandoff (Standard current recorded-party checks, no mandatory ID/QR); specs/03 |
| J6.06 | PHYSICAL HANDOFF -> 200 handed_over | OpenAPI confirmPhysicalHandoff |
| J6.07 | Consistent reads: Parent Today (schoolDate) handed_over; Teacher list/snapshot = RCC snapshot; Riley still ready | specs/08/09/07/13 |

## failed (0)

_none_

## skipped (0)

_none_

## not-run (1)

| step | title | note |
|---|---|---|
| J6.08 | Standard session exposes no Enhanced reservation: reserve-release on Standard -> 409 MODE_NOT_ENHANCED | injected by P2091_QA_FORCE_NOT_RUN=J6.08 |

## Per journey

- J6: db `rg_qa_p2091_j6_mx8bro0f`, API log `logs/api-J6.txt`, 12/03/2026, 19:48:43 CST → 12/03/2026, 19:48:44 CST

## Evidence

- `results.json` (machine-readable, all steps)
- `http-bodies.jsonl` (every request/response; tokens redacted)
- `logs/api-*.txt` (cloud-api stdout/stderr per journey)
- `logs/migrate.txt` (real infra/tcp-postgres/migrate.mjs output per journey DB; strict, nothing swallowed)
- `logs/teacher-web.txt`, `logs/browser-J1B.txt`, `screens/J1B-*.png`, `logs/browser-J2B.txt`, `screens/J2B-*.png` (Teacher UI journeys)
