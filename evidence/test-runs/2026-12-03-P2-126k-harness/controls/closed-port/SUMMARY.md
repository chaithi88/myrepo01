# TASK-P2-091 e2e journey run

- Commit under test: `d19d222266572378c16db4451591f2d8b2b4ce43` (worktree HEAD `d19d222266572378c16db4451591f2d8b2b4ce43`)
- DB driver: pg (cloud-api /health persistence=n/a)
- PostgreSQL: UNREACHABLE
- cloud-api: http://127.0.0.1:4185 (AUTH_MODE=signed-synthetic, real HTTP)
- Teacher web: not started
- Started: 12/03/2026, 19:46:49 CST; ended: 12/03/2026, 19:46:49 CST
- Command: `node --import tsx tests/e2e-journeys/p2-091/main.ts --sha d19d222266572378c16db4451591f2d8b2b4ce43 --out /workspace/rideguard-wt-qa-harness/evidence/test-runs/2026-12-03-P2-126k-harness/controls/closed-port --journeys J6`
- **SETUP FAILED:** P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55971 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55971). No fallback to sql.js/PGlite.
- DB isolation: one fresh DB per journey (all unique): 

## Totals

| passed | failed | skipped | not-run | total |
|---|---|---|---|---|
| 0 | 0 | 0 | 8 | 8 |

## passed (0)

_none_

## failed (0)

_none_

## skipped (0)

_none_

## not-run (8)

| step | title | note |
|---|---|---|
| J6.01 | school_admin creates + starts a STANDARD session (next CT day) | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55971 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55971). No fallback to sql.js/PGlite. |
| J6.02 | Stage Jordan (visit -> batch lock/stage -> Teacher acknowledge -> ready_for_pickup) | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55971 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55971). No fallback to sql.js/PGlite. |
| J6.03 | Stage Riley on a second visit (for association check) | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55971 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55971). No fallback to sql.js/PGlite. |
| J6.04 | Handoff Jordan under Riley's visit -> 409 NOT_ASSOCIATED, nothing written | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55971 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55971). No fallback to sql.js/PGlite. |
| J6.05 | HANDOFF (Standard, eligible recorded guardian, no verification/reservation) -> 200 release_authorized | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55971 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55971). No fallback to sql.js/PGlite. |
| J6.06 | PHYSICAL HANDOFF -> 200 handed_over | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55971 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55971). No fallback to sql.js/PGlite. |
| J6.07 | Consistent reads: Parent Today (schoolDate) handed_over; Teacher list/snapshot = RCC snapshot; Riley still ready | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55971 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55971). No fallback to sql.js/PGlite. |
| J6.08 | Standard session exposes no Enhanced reservation: reserve-release on Standard -> 409 MODE_NOT_ENHANCED | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55971 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55971). No fallback to sql.js/PGlite. |

## Per journey


## Evidence

- `results.json` (machine-readable, all steps)
- `http-bodies.jsonl` (every request/response; tokens redacted)
- `logs/api-*.txt` (cloud-api stdout/stderr per journey)
- `logs/migrate.txt` (real infra/tcp-postgres/migrate.mjs output per journey DB; strict, nothing swallowed)
- `logs/teacher-web.txt`, `logs/browser-J1B.txt`, `screens/J1B-*.png`, `logs/browser-J2B.txt`, `screens/J2B-*.png` (Teacher UI journeys)
