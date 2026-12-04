# TASK-P2-091 e2e journey run

- Commit under test: `d19d222266572378c16db4451591f2d8b2b4ce43` (worktree HEAD `d19d222266572378c16db4451591f2d8b2b4ce43`)
- DB driver: pg (cloud-api /health persistence=n/a)
- PostgreSQL: UNREACHABLE
- cloud-api: http://127.0.0.1:4185 (AUTH_MODE=signed-synthetic, real HTTP)
- Teacher web: not started
- Started: 12/03/2026, 19:50:47 CST; ended: 12/03/2026, 19:50:47 CST
- Command: `node --import tsx tests/e2e-journeys/p2-091/main.ts --sha d19d222266572378c16db4451591f2d8b2b4ce43 --out /workspace/rideguard-wt-qa-harness/evidence/test-runs/2026-12-03-P2-126k-harness/controls/unknown-journey-id --journeys NOSUCH`
- **SETUP FAILED:** P2-091 SETUP FAILED: unknown journey id(s): NOSUCH. Known: J1, J1B, J2, J2B, J2S, J3, J4, J4D, J5, J5R, J6, J7, J8. Use official3 / official / all / '' for the full official suite.
- DB isolation: one fresh DB per journey (all unique): 

## Totals

| passed | failed | skipped | not-run | total |
|---|---|---|---|---|
| 0 | 0 | 0 | 0 | 0 |

## passed (0)

_none_

## failed (0)

_none_

## skipped (0)

_none_

## not-run (0)

_none_

## Per journey


## Evidence

- `results.json` (machine-readable, all steps)
- `http-bodies.jsonl` (every request/response; tokens redacted)
- `logs/api-*.txt` (cloud-api stdout/stderr per journey)
- `logs/migrate.txt` (real infra/tcp-postgres/migrate.mjs output per journey DB; strict, nothing swallowed)
- `logs/teacher-web.txt`, `logs/browser-J1B.txt`, `screens/J1B-*.png`, `logs/browser-J2B.txt`, `screens/J2B-*.png` (Teacher UI journeys)
