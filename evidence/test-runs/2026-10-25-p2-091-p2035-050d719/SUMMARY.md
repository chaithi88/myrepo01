# P2-091: p2-035 delegate journey at 050d719 (P2-101 NF-10)

- Commit under test: `050d7192bd964cebdbfabaf831e46e14d5fb4017` (QA worktree fast-forwarded to it; spec change below on top).
- Spec: `tests/e2e/specs/p2-035-delegate-journey.spec.ts`. Runner: `tests/e2e-journeys/p2-091/p2035/run-p2035.sh` (fresh store per driver; api :4185, teacher :3185, parent :3186, delegate :3187, RCC :5185). NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS never set.

## Why it was re-run
P2-101 (NF-10) changed the Teacher/delegate flow: Enhanced handoff counts a driver verification only if it is on the
visit, names the committed party and was recorded at/after that party. The seeded verification predates the party.

## Results (CT)
| driver | run | result |
|---|---|---|
| sqljs (unchanged spec) | 15:49:00–15:49:58 | 2 passed / 1 failed: the journey test's Physical button never enabled after Authorize (`:371 toBeEnabled`), because Authorize was refused with only the stale seeded verification. Spec gap, not a product defect. Log overwritten by the re-run; noted here. |
| sqljs | 15:50:25–15:51:10 | **3/3 passed** |
| PGlite | 15:51:23–15:52:08 | **3/3 passed** |
| pg | 15:52:13–15:52:54 | **3/3 passed** |

## Spec change (test only)
After the staff commit and before the ready-card Authorize, the enhanced_verifier page (which validated the token) clicks
the verifier panel's "Record driver verification" and waits for "Driver verified" (contracted order: commit -> verify -> handoff;
P2-101 handoff demo note; P2-092c runbook §7b). No other assertion changed.

## Evidence
`logs/E-p2035-<driver>.txt|json`, `logs/api-p2035-<driver>.txt`, `logs/run-<driver>.txt`, `logs/apps-up.txt`, app logs, `logs/migrate-p2035-pg.txt`.
Playwright `.last-run.json` output dirs were removed (no evidence value). Demo PIDs identical before/after (`demo-pids-*.txt`).
Secret scan + git integrity: `EVIDENCE-CHECK.txt`.
