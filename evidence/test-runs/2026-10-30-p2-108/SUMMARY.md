# TASK-P2-108 — final integrated regression on main 1db6e61 (QA)

- Commit under test: `1db6e61` (main); QA branch `task/P2-108q-rerun` (worktree `/workspace/rideguard-wt-qa-p2108q`), local commits only, no push and no merge.
- Run window: 2026-10-30 13:51:02 – 14:04:45 CDT. All times are America/Chicago (CDT).
- Setup: npm ci (exit 0); tcp-pg hydrate (postgres 18.4); prebuilds domain → api-client → device-adapters → ui → edge → cloud-api, all rc=0 (13:51:56–13:52:04). Evidence: `npm-ci.txt` and `setup/`.
- TCP Postgres comes only from `tests/acceptance/p2-085/throwaway-pg.sh` (PostgreSQL 18.4 on 127.0.0.1):
  - **55480**: owned and torn down by `run-p2091.sh` (journeys).
  - **55580 (alt set)**: `RG_QA_PG_ROOT=/tmp/rg-qa-p2108-pg`, `RG_QA_PG_USER=rg_qa_p2108`. It served every other pg run. It was started while 55480 was busy with the journeys, which ran in parallel. It was stopped and removed at 14:04:45.
  - Every QA DB was migrated with the real `infra/tcp-postgres/migrate.mjs`. The in-process suites used the harness. There was no fallback to sql.js or PGlite: pg-guard JSONL shows PgStore on 55580, and `/health` returns `persistence=pg`.
- Closed-port proof: `setup/closed-port-55499-proof.txt` shows 55499 with no listener, `make-migrated-db.ts` failing with ECONNREFUSED (exit 1), and the cloud-api P2-105 suite's pg cases failing with ECONNREFUSED (exit 1). Nothing fell back.
- QA ports: api 4185, teacher 3185, parent 3186, delegate 3187, rcc 5185. AUTH_MODE=signed-synthetic. NEXT_PUBLIC_API_BASE_URL and VITE_CLOUD_API_URL were set explicitly. Playwright ran with DISPLAY=:12 (chrome channel).
- Demo was not touched. PIDs before (13:51:02) and after (14:04:45) are identical: 5432=38233, 4000=40516, 5173=40465, 3002=40548, 3003=40558. These differ from the brief's expected 34180/36168/36143/36212/36213 because of today's box restart; actual values recorded, nothing was touched. Files: `demo-pids-before.txt`, `demo-pids-after.txt`.

## Results per item (statuses counted separately)

| # | item | driver / DB | passed | failed | skipped | not-run | baseline | delta |
|---|---|---|---|---|---|---|---|---|
| 1a | P2-014 invitation/guardian acceptance (asserts INVITATION_EXPIRED) | sqljs / pglite / pg 55580 (`rg_qa_p2108_p2014`, migrate.mjs, 18 migrations) | 15 / 15 / 15 | 0 | 0 | 0 | 15/15 | 0 |
| 1b | P2-107 invitation-decide-atomic (X1–X4, L1, C1–C4; 11 tests per driver) | sqljs + pglite + pg 55580 | 33 | 0 | 0 | 0 | 11×3 | new |
| 1c | p2-088q guardian reserve-commit | sqljs / pglite / pg | 11 / 11 / 11 | 0 | 0 | 0 | 11 | 0 |
| 1d | handoff-r1-r2 (p2-085) | sqljs / pglite / pg | 7 / 7 / 7 | 0 | 0 | 0 | 7 | 0 |
| 2a | P2-105 invitation-token-idempotency | 3 drivers | 9 | 0 | 0 | 0 | 3×3 | new |
| 2b | P2-105b delegation-claim-token-idempotency | 3 drivers | 9 | 0 | 0 | 0 | 3×3 | new |
| 2c | P2-105 / P2-105b cleanup scripts (dry-run by default) | 3 drivers | 3 + 3 | 0 | 0 | 0 | 1×3 each | new |
| 2d | **QA black box** `tests/acceptance/p2-108/invitation-delegation-blackbox.test.ts` (real HTTP, API :4185, TCP pg 55580) | pg | 17 (run 1 with no self-check; then runs 2–4 with oracle self-check, 17 each) | 0 | 0 | 0 | — | new |
| 3a | Canonical acceptance (12 files) | sqljs (`P2080_DRIVERS=sqljs`) | 128 | 0 | 0 | 0 | 128 | 0 |
| 3b | Canonical acceptance (11 files) | TCP pg 55580 | 121 | 0 | 0 | 0 | 121 | 0 |
| 4a | Journeys J1–J8, `run-p2091.sh 1db6e61 "" <evid>` | TCP pg 55480, 13 fresh DBs | 138 | 0 | 5 | 0 | 138/0/5/0 | 0 |
| 4b | p2-035 delegate journey (Parent → Delegate → Teacher → RCC, plus revoked and expired) | sqljs / pglite / pg 55580 | 3 / 3 / 3 | 0 | 0 | 0 | 3 | 0 |
| 5 | Parent suites | parent-web / parent-mobile / delegate-web | 73 / 20 / 53 | 0 | 0 | 0 | 68 / 20 / 53 | +5 parent-web (P2-095c `multiDayWindow.test.ts`) |
| 6 | RCC smoke (steering d): cloud-api and rcc built, QA API on TCP pg | pg 55580 (`rg_qa_p2108_rcc_*`) | S1 smoke-live 30 PASS; S2 UI 8/8 checks | 0 | 0 | 0 | — | new |

The 5 journey skips are the expected open questions for Chandra, all kept:
- J1.15 and J5.10: Q-C (refusal audit rows)
- J4.19: OPEN-RETAIN-HELD
- J5.11: OPEN-A
- J8.09: Q3

**There were no failures.** So no owner or repro is needed for a product failure.

Two QA-script attempts at the RCC smoke failed before it ran cleanly. Both were my own script bugs, not product findings, and both are kept:
1. `item6-rcc-smoke/attempt1-cjs-toplevel-await.txt`: the script used top-level await in a .ts file, which tsx compiles as cjs. Fixed by renaming it to .mts.
2. `attempt2-no-headless-shell.txt`: the bundled headless_shell is not installed. Fixed by using the chrome channel on :12. S1 had already passed 30/30 on that attempt.

### Deltas vs baseline
- Acceptance 128/121 and journeys 138/0/5/0 are unchanged. The new P2-105, P2-105b and P2-107 tests live in `services/cloud-api/test/`, outside the canonical 12-file set, so the canonical counts do not move.
- parent-web went from 68 to 73. P2-095c (6e95e91) added `apps/parent-web/test/multiDayWindow.test.ts` (5 tests). The 67/68 failure recorded before P2-095c ("dateDisplay copies stay in sync") now passes.

## Commands and evidence

| run | exact command | start → end (CDT) | evidence |
|---|---|---|---|
| journeys | `bash tests/e2e-journeys/p2-091/run-p2091.sh 1db6e61 "" <evid>/journeys` | 13:51:55 → 13:52:52 (steps 13:52:19–13:52:50) | `journeys/SUMMARY.md`, `results.json`, `http-bodies.jsonl`, `logs/`, screens |
| P2-107 / P2-105 / P2-105b / cleanup | `cd services/cloud-api && RG_TEST_TCP_PG=1 RG_QA_PG_ADMIN_URL=<55580> node --import tsx --test --test-reporter=spec --test-concurrency=1 test/<file>.test.ts` | 13:52:35 → 13:52:56 | `item1-2-invitation-idempotency/*-3drivers.txt`, `pg-guard-*.jsonl.txt` |
| P2-014 ×3 | see `item1-2-invitation-idempotency/times.txt` (pg DB from `tests/acceptance/p2-108/make-migrated-db.ts`) | 13:53:26 → 13:53:30 | `P2014-*.txt`, `p2014-migrate.txt`, `P2014-pg-db-proof.txt` |
| p2-088q / handoff-r1-r2 ×3 | `P2088Q_DRIVER=<d>` or `P2085_DRIVER=<d> node --import tsx --test --test-reporter=spec <file>` | 13:54:00 → 13:54:45 | `P2088Q-*.txt`, `P2085-*.txt` |
| acceptance | see `item3-acceptance/times.txt` (12-file list in `file-list.txt`) | sqljs 13:54:54 → 13:55:01; pg 13:55:01 → 13:55:08 | `A-acceptance-*.txt`, `pg-guard-acceptance.jsonl.txt` (11 PgStore entries, 55580) |
| black box | `P2108_OUT=<runN> P2091_API_PORT=4185 RG_QA_PG_ADMIN_URL=<55580> node --import tsx --test --test-reporter=spec --test-concurrency=1 tests/acceptance/p2-108/invitation-delegation-blackbox.test.ts` | 13:57:49 → 13:58:14 (4 runs) | `item2-blackbox/run*/` (BB-run, stack.json, race-tally, http-bodies, api, migrate) |
| closed port | `RG_QA_PG_ADMIN_URL=<…:55499…> node --import tsx tests/acceptance/p2-108/make-migrated-db.ts rg_qa_p2108_closedport`, plus the P2-105 suite | 13:59:32 → 13:59:35 | `setup/closed-port-55499-proof.txt` |
| Parent | `npm test -w @rideguard/{parent-web,parent-mobile,delegate-web}` | 13:59:05 → 13:59:08 | `item5-parent/*-test.txt`, `dateDisplay-check.txt` |
| p2-035 | `run-p2035.sh apps-up <evid>/p2035`, then `run sqljs\|pglite\|pg <evid>/p2035`, then `apps-down` | 14:00:30 → 14:03:11 | `p2035/` (`run-*.txt`, `logs/E-p2035-*.{txt,json}`) |
| RCC smoke | `npm run build -w @rideguard/rcc` and `-w @rideguard/cloud-api`; rcc vite :5185 with `VITE_CLOUD_API_URL=http://127.0.0.1:4185`; `E2E_RCC_URL=http://127.0.0.1:5185 DISPLAY=:12 RG_QA_PG_ADMIN_URL=<55580> node --import tsx tests/acceptance/p2-108/rcc-smoke.mts` | 14:03:24 → 14:04:01 | `item6-rcc-smoke/` (`rcc-smoke-result.txt`, `S1-smoke-live.txt`, `S2-rcc-api-calls.txt`, `S2-rcc.png`) |

## Item 2d — independent black box (oracles: OpenAPI createInvitation / approve / deny / accept / createDelegation, and spec NF-13/15/16)

| id | assertion |
|---|---|
| BB-I1 | Create invitation Avery→Bob with Idempotency-Key K returns 201 with acceptToken. The DB stores only a hash that differs from the token. |
| BB-I2 | Replaying the same K and body returns 201, deep-equal to the first response minus acceptToken, with no replay flag and no new row. |
| BB-I3 | Same K with a different body (Alice) returns 409 IDEMPOTENCY_KEY_REUSE and writes nothing. |
| BB-I4 | `idempotency_record` holds no plaintext token or acceptToken key. Self-check: the same query does find the stored invitationId. |
| BB-I5 | Accept returns 200 with no acceptToken; acceptedAt is set, the invitation stays open, and no relationship exists yet. |
| BB-I6 | Reusing the token returns 409 INVITATION_TOKEN_CONSUMED. A replay still omits the token. |
| BB-I7 | Approve returns 200 active and exactly 1 relationship. A second approve returns 409 INVITATION_NOT_OPEN. |
| BB-I8 | Deny (Casey→Bob) returns 200 denied. Accept or approve afterwards returns 409 INVITATION_NOT_OPEN. |
| BB-I9 | Expire (fixture sets `expires_at` in the past): accept, approve and deny each return 409 INVITATION_EXPIRED. State becomes expired, accepted_at is null, and no relationship exists. |
| BB-R1 | NF-16 race, approve ∥ deny over HTTP: exactly one 200; the loser gets 409 INVITATION_NOT_OPEN or VERSION_CONFLICT; never 5xx; a relationship exists iff approve won. In all 4 runs approve won in round 1. The deny-wins interleaving is covered in-process by P2-107 C1–C4 on pg. |
| BB-R2 | NF-16 race, approve ×3 in parallel: exactly one 200 and two 409 INVITATION_NOT_OPEN; exactly 1 relationship. |
| BB-D1 / D2 / D3 / D4 | Create delegation returns 201 with claimToken. A replay returns 201 with the same delegationId, no claimToken and no new row. A different body returns 409 IDEMPOTENCY_KEY_REUSE. No claimToken is stored at rest (with self-check). |
| BB-D5 / D6 | The claimToken **from the first 201**, used after the replay omitted it, works: GET claim returns 200, approve-access returns 200, and presentations returns 200 with a presentation. A replay after the claim still omits the token, and nothing leaks. |

## Steering (b): flow → journey step mapping (TCP pg 55480, all passed except the listed skips)

| flow | steps (separate assertions) | result |
|---|---|---|
| Guardian arrival → reserve/commit → handoff with no delegation; Parent/Teacher/RCC views consistent | API: J1.00–J1.14 (arrival J1.01, reserve J1.02, commit J1.03–04, verification negatives J1.05/J1.05S/J1.07, authorize J1.08, physical J1.09, Parent J1.10, Teacher J1.11, RCC J1.12, cross-surface J1.13, audit J1.14). UI: J1B.00–J1B.11 (cross-surface J1B.11). Supporting: p2-088q 11×3 | 16+12 passed; J1.15 skipped (Q-C) |
| Delegation → QR → Teacher verify → handoff | API: J2.01–J2.12 (incl. J2.06R). UI: J2B.00–J2B.09. Staged Riley: J2S.00–J2S.12. Browser end to end: p2-035 ×3 drivers | 13+10+17 passed; p2-035 3/3 ×3 |
| Cancelling a pending request leaves the live plan unchanged | J3.01–J3.10 (BEFORE J3.01, pending J3.03, cancel J3.06, AFTER identical J3.09) | 10 passed |
| Session close/reopen, secondary review, exception ownership and permissions | J4.01–J4.18 (ownership J4.03–J4.07/J4.10; secondary review J4.08–J4.09; close J4.11–J4.13/J4.16; reopen J4.14–J4.15; cross-school and role J4.17–J4.18). Also J4D (6) | 18+6 passed; J4.19 skipped (OPEN-RETAIN-HELD) |
| Restriction after commit | J5.01–J5.09 (restriction J5.05; handoff 403 AUTHORIZATION_INVALID J5.06; history J5.07; Parent J5.08; Teacher/RCC J5.09) | 9 passed; J5.10 (Q-C) and J5.11 (OPEN-A) skipped |
| Concurrent pickup vs restriction change | J5R.01–J5R.07 (race J5R.05: this run's outcome was 403 AUTHORIZATION_INVALID, never 5xx; post-race reads J5R.06; fail-closed J5R.07) | 7 passed |

Caveats on the mapping:
- **Restriction write is a DB fixture.** J5.05 and J5R.05 add the restriction with a DB fixture because there is no product API for restrictions, per the oracle in results.json. The handoff side is real HTTP.
- **One race interleaving per run.** J5R.05 observes one interleaving per run; this run's was "restriction first".
- **No uncovered flows.** No flow is marked not-run.

## Findings (not failures)

1. **Architect (contract wording, doc only).**
   - OpenAPI `Delegation.claimToken` still says "returned only on create (hash stored)", and `createDelegation` does not say that a same-key replay omits `claimToken`. That replay behaviour is built and tested (P2-105b; BB-D2).
   - Proposed wording is in the TASK-P2-105b handoff; P2-107 proposal 2 also covers the stale line citations and the concurrent-409 wording.
   - Repro: `grep -n "claimToken" packages/contracts/openapi/openapi.yaml`.
2. **QA (harness hygiene).**
   - `tests/e2e-journeys/p2-091/lib/http.ts` redacts token *fields* but logs request *paths* verbatim, so `/v1/claims/<claimToken>` appeared in `http-bodies.jsonl`. The next dev and API logs did the same.
   - The values were synthetic and came from dropped throwaway DBs.
   - I redacted them to their first 4 chars in this run's evidence (commits fd8eeb8 and 50420dd). Commit 96d1052 (journeys) still holds the unredacted synthetic values in history; history was not rewritten.
   - The `evidence-check.sh` claim-token pattern only matches JSON fields, so it does not catch these.
   - Suggested follow-up: QA redacts path tokens in `lib/http.ts` and adds a path pattern to `evidence-check.sh`.
3. **QA (known HF-1).** The harness `applyProductSchema` swallows "already exists". To avoid it, the P2-108 pg DBs for P2-014, the black box and the RCC smoke use the real `migrate.mjs`, through `tests/acceptance/p2-108/make-migrated-db.ts`.

## Teardown and integrity
- Servers on 4185, 3185–3187 and 5185 are down. PG 55480 was stopped by `run-p2091.sh`. PG 55580 was stopped and its root removed at 14:04:45. No throwaway postgres processes remain (`teardown-ports.txt`).
- Run churn was reverted: `next-env.d.ts` and the `2026-10-09-p2-045` / `p2-054` evidence files rewritten by the acceptance runs. The untracked AGENTS.md and CLAUDE.md were left alone.
- `evidence-check.sh scan` and `git` results are recorded in `evidence-check.txt`.
