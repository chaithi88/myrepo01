# TASK-P2-091 e2e journey run

- Commit under test: `d19d222266572378c16db4451591f2d8b2b4ce43` (worktree HEAD `d19d222266572378c16db4451591f2d8b2b4ce43`)
- DB driver: pg (cloud-api /health persistence=n/a)
- PostgreSQL: UNREACHABLE
- cloud-api: http://127.0.0.1:4185 (AUTH_MODE=signed-synthetic, real HTTP)
- Teacher web: not started
- Started: 12/03/2026, 19:48:41 CST; ended: 12/03/2026, 19:48:41 CST
- Command: `node --import tsx tests/e2e-journeys/p2-091/main.ts --out /workspace/rideguard-wt-qa-harness/evidence/test-runs/2026-12-03-P2-126k-harness/controls/neg-force-not-run-clean/selftest/f1b-main-unreachable --journeys J1,J6`
- **SETUP FAILED:** P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite.
- DB isolation: one fresh DB per journey (all unique): 

## Totals

| passed | failed | skipped | not-run | total |
|---|---|---|---|---|
| 0 | 0 | 1 | 24 | 25 |

## passed (0)

_none_

## failed (0)

_none_

## skipped (1)

| step | title | note |
|---|---|---|
| J1.15 | Handoff refusals (J1.05/J1.07) write an audit row | Q-C (refusal audit rows) is open for Chandra |

## not-run (24)

| step | title | note |
|---|---|---|
| J1.00 | Precondition: Enhanced session, Jordan ready_for_pickup on the seeded visit; fixture: ACTIVE authorized_driver row for Jordan; the SEEDED driver verification is kept (recorded at seed time, before any party; P2-101 makes it stale) | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J1.01 | ARRIVAL: pickup_staff confirms guardian arrival -> 200 visitParty, grants no authority | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J1.02 | AUTHORIZATION: reserve on the visit route -> 200 partyType guardian, delegationId null, not committed | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J1.03 | COMMIT: commit-consumption -> 200 releaseCommitId, delegationState null, no delegation consumed | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J1.04 | Commit replay (same key) -> 200 replay true, same releaseCommitId; new key -> 409 ALREADY_CONSUMED | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J1.05 | NEGATIVE (no current driver verification): committed guardian; the only verification on the visit is the seeded one recorded BEFORE the party; handoff w/o verificationId -> 403 DRIVER_VERIFICATION_REQUIRED, nothing written | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J1.05S | NEGATIVE (stale verification named): handoff with verificationId = the SEEDED verification (on this visit, recorded before the committed party) -> 403 DRIVER_VERIFICATION_REQUIRED, nothing written | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J1.06 | Staff driver verification on the visit AFTER the commit (enhanced_verifier, product endpoint) -> 201 | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J1.07 | NEGATIVE (no active authorized_driver row): fixture sets Jordan's rows inactive; verified+committed handoff -> 403 AUTHORIZATION_INVALID, nothing written; row restored | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J1.08 | HANDOFF (electronic authorize): -> 200 release_authorized with releaseCommitId = commit (separate from physical) | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J1.09 | PHYSICAL HANDOFF: confirm-physical-handoff -> 200 handed_over | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J1.10 | Parent surface read (GET /v1/parent/today as Avery): Jordan handed_over / completed | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J1.11 | Teacher surface reads (classroom_staff: dismissals list + snapshot): handed_over, same releaseCommitId | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J1.12 | RCC surface read (rcc_operator snapshot + visits): handed_over, same version/releaseCommitId | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J1.13 | Cross-surface consistency: Teacher list = Teacher snapshot = RCC snapshot (state, version, releaseCommitId) and Parent state | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J1.14 | Audit: guardian_arrival_confirm, release.reserve, release.commit recorded for this flow | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J6.01 | school_admin creates + starts a STANDARD session (next CT day) | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J6.02 | Stage Jordan (visit -> batch lock/stage -> Teacher acknowledge -> ready_for_pickup) | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J6.03 | Stage Riley on a second visit (for association check) | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J6.04 | Handoff Jordan under Riley's visit -> 409 NOT_ASSOCIATED, nothing written | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J6.05 | HANDOFF (Standard, eligible recorded guardian, no verification/reservation) -> 200 release_authorized | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J6.06 | PHYSICAL HANDOFF -> 200 handed_over | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J6.07 | Consistent reads: Parent Today (schoolDate) handed_over; Teacher list/snapshot = RCC snapshot; Riley still ready | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| J6.08 | Standard session exposes no Enhanced reservation: reserve-release on Standard -> 409 MODE_NOT_ENHANCED | setup failed: P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |

## Per journey


## Evidence

- `results.json` (machine-readable, all steps)
- `http-bodies.jsonl` (every request/response; tokens redacted)
- `logs/api-*.txt` (cloud-api stdout/stderr per journey)
- `logs/migrate.txt` (real infra/tcp-postgres/migrate.mjs output per journey DB; strict, nothing swallowed)
- `logs/teacher-web.txt`, `logs/browser-J1B.txt`, `screens/J1B-*.png`, `logs/browser-J2B.txt`, `screens/J2B-*.png` (Teacher UI journeys)
