# P2-126d QA regression — SUMMARY

- Product commit under test: `86c7b76f9e61f7648e06a7ce968057c59bbf6bbb` (local `main`; Merge P2-123i — NF-20 lock order, NF-21 same-key idempotency, NF-19 path-id validation)
- Previous main (control): `e07165b2db99489ae482ef2e46de228b3cf499d9`
- P2-123g merge: `3b92211c`. Prior integrated product `d0d25eb5`.
- QA branch: `task/P2-126d-qa` in worktree `/workspace/rideguard-wt-qa-p2126d`
- Time zone: America/Chicago (UTC-6). Timestamps below are in that zone.
- Official throwaway TCP PostgreSQL 18.4: `127.0.0.1:55780` (user `rg_qa_p2126d`, root `/tmp/rg-qa-p2126d-pg`). Closed-port control: `55781`. Never 5432 / demo ports (4000, 3002, 3003, 5173, also 4100/3004). Journeys used their own throwaway on `55480` via `run-p2091.sh`.
- migrate.mjs on 55780 applied through `0019_p2_123d_session_release_recovery.sql` (exit 0, 18:51:55–18:51:55 CT). Closed-port migrate on 55781: exit 1 `ECONNREFUSED`, no sql.js/PGlite fallback (18:51:55 CT).
- No product edits. P2-123h-pending date-dependent tests (`t01-standard-single-child`, `p2-045/disassociation-bypass`, `priority-failures`, `ab-pd-12-csrf-delegation`) were not modified. No date-dependent failures were observed on 2026-11-12 (those files passed inside canonical sqljs/pg 121/0).
- Oracles were not weakened.
- Demo PIDs: read-only capture before (18:50:56 CT) and after teardown. Demo ports were not listening at start and were never touched.
- SHA diff (product files): `MAIN-SHA-DIFF.md`. Runtime `src` vs both `d0d25eb5` and `e07165b2` is only the six P2-123i files: `register.ts`, `authorizationProtocolService.ts`, `dismissalService.ts`, `guardianArrivalService.ts`, `sessionService.ts`, `visitService.ts`. No new migrations after 0019. Apps/packages `src` unchanged.

## Verdict

No product regression vs previous main `e07165b2`. Failures that occurred are pre-existing or test/env, confirmed by control runs where required.

## Official counts (commit `86c7b76f`, America/Chicago UTC-6)

Format: passed / failed / skipped / not-run (or cancelled, called out).

### In-process packages and apps

| Suite | Driver / DB | Passed | Failed | Skipped | Not-run | Exit | Start CT | End CT |
|---|---|---:|---:|---:|---:|---:|---|---|
| domain | in-process | 25 | 0 | 0 | 0 | 0 | 2026-11-12T18:51:02-06:00 | 2026-11-12T18:51:02-06:00 |
| contracts | in-process | 253 | 0 | 0 | 0 | 0 | 2026-11-12T18:51:02-06:00 | 2026-11-12T18:51:03-06:00 |
| device-adapters | in-process | 19 | 0 | 0 | 0 | 0 | 2026-11-12T18:51:03-06:00 | 2026-11-12T18:51:03-06:00 |
| api-client | in-process | 1 | 0 | 0 | 0 | 0 | 2026-11-12T18:51:04-06:00 | 2026-11-12T18:51:05-06:00 |
| parent-web | in-process | 79 | 0 | 0 | 0 | 0 | 2026-11-12T18:51:05-06:00 | 2026-11-12T18:51:05-06:00 |
| parent-mobile | in-process | 20 | 0 | 0 | 0 | 0 | 2026-11-12T18:51:05-06:00 | 2026-11-12T18:51:06-06:00 |
| delegate-web | in-process | 53 | 0 | 0 | 0 | 0 | 2026-11-12T18:51:06-06:00 | 2026-11-12T18:51:06-06:00 |
| teacher-web official script | in-process | 284 | 1 | 0 | 0 | 1 | 2026-11-12T18:51:06-06:00 | 2026-11-12T18:51:08-06:00 |
| rcc-unit (`vitest run src`) | in-process | 261 | 0 | 0 | 0 | 0 | 2026-11-12T18:51:08-06:00 | 2026-11-12T18:51:11-06:00 |
| edge-unit | in-process | 25 | 0 | 0 | 0 | 0 | 2026-11-12T18:51:11-06:00 | 2026-11-12T18:51:12-06:00 |
| cloud-api default (multi-driver loop) | sql.js + PGlite | 1485 | 0 | 1 | 0 | 0 | 2026-11-12T18:51:49-06:00 | 2026-11-12T18:52:58-06:00 |

cloud-api: 1486 tests, 1485 passed, 0 failed, 1 skipped (matches P2-123f baseline). The Node 24 reporter did not print the skipped test name; pre-existing skip, not investigated as a new failure.

RCC unit: 261 passed in 26 `src` files. Coordinator baseline 305 was not reproduced on this tree. Official `npm test` in `apps/rcc` is `vitest run` (would also pick up `realapi/`). Real-API was run separately (77/0). 261+77 = 338. `apps/rcc` is unchanged vs `e07165b2`. Recorded as baseline drift, not a product regression.

### Canonical acceptance (same file list as P2-126c)

| Suite | Driver / DB | Passed | Failed | Skipped | Not-run / cancelled | Exit | Start CT | End CT |
|---|---|---:|---:|---:|---:|---:|---|---|
| canonical | TCP pg 127.0.0.1:55780 | 121 | 0 | 0 | 0 | 0 | 2026-11-12T18:53:26-06:00 | 2026-11-12T18:53:39-06:00 |
| canonical | sql.js | 121 | 0 | 0 | 0 | 0 | 2026-11-12T18:54:20-06:00 | 2026-11-12T18:54:29-06:00 |
| canonical | PGlite | 82 | 0 | 0 | 39 cancelled | 1 | 2026-11-12T18:54:29-06:00 | 2026-11-12T18:54:45-06:00 |

canonical-pglite: hook error — P2-049 harness refuses `CLOUD_DB_DRIVER=pglite` (`sqljs\|pg` only) for hold-retain, parent-enhanced, priority-failures, t01, t08, etc. p2-045 files that use their own harness passed. Test/env limitation, not a product regression. sqljs and TCP pg 121/0 stand.

### Race / concurrency

| Suite | Driver / DB | Passed | Failed | Skipped | Not-run | Exit | Start CT | End CT | Notes |
|---|---|---:|---:|---:|---:|---:|---|---|---|
| P2-088 race (`release-commit-race-p2-088.test.ts`) | TCP pg 55780 | 7 | 0 | 0 | 0 | 0 | 2026-11-12T18:53:39-06:00 | 2026-11-12T18:53:42-06:00 | NF-4/5/7/8, 25 rounds, separate connections |
| P2-088 race | sql.js and PGlite | 7+7 (in cloud-api default) | 0 | 0 | 0 | 0 | (inside cloud-api 18:51:49–18:52:58) | | included in the 1485; `separateConnections=false` |
| race-rtc-first (first attempt) | TCP pg 55780 | — | — | — | — | 1 | 2026-11-12T18:53:42-06:00 | (non-official) | test/env 429 RATE_LIMITED; also wrote into tracked P2-126c evidence (copied to `run-churn/`, restored) |
| race-rtc-first official | TCP pg 55780 | forced 24/24 | 0 | 0 | 0 | 0 | 2026-11-12T18:53:59-06:00 | 2026-11-12T18:54:03-06:00 | `P2126_OUT` set; rate-limit raised; forcedWait 24, forced403 24, unconstrained refused 8 / accepted 16 / other 0 |

### Security probes (PROBE_EXPECT=fixed) — 10 suites × 3 drivers

NF-18 verbatim, NF-18, NF-20 delegate, NF-21 repro, same-key, races, r2-races, p2123e-races, recheck, uuidcase (NF-19 path-id / UUID related; no separate `nf19` file in `tests/security`). Combined 309 passed / 0 failed / 0 skipped. All exit 0. Per-driver counts are identical:

| Probe | sql.js | PGlite | TCP pg 55780 |
|---|---:|---:|---:|
| nf18-verbatim | 24/0/0/0 | 24/0/0/0 | 24/0/0/0 |
| nf18 | 8/0/0/0 | 8/0/0/0 | 8/0/0/0 |
| nf20-delegate | 2/0/0/0 | 2/0/0/0 | 2/0/0/0 |
| nf21-repro | 1/0/0/0 | 1/0/0/0 | 1/0/0/0 |
| samekey | 8/0/0/0 | 8/0/0/0 | 8/0/0/0 |
| races | 8/0/0/0 | 8/0/0/0 | 8/0/0/0 |
| r2-races | 16/0/0/0 | 16/0/0/0 | 16/0/0/0 |
| p2123e-races | 5/0/0/0 | 5/0/0/0 | 5/0/0/0 |
| recheck | 12/0/0/0 | 12/0/0/0 | 12/0/0/0 |
| uuidcase | 19/0/0/0 | 19/0/0/0 | 19/0/0/0 |
| **subtotal** | **103/0** | **103/0** | **103/0** |

sql.js/PGlite windows: 18:55:15–18:58:04 CT and 18:59:21–18:59:27 CT. TCP pg: 18:58:04–18:59:21 CT and uuidcase 18:59:27 CT. This is not a claim of a full security catalog sweep; additional `tests/security` files (e.g. p2-125s-e18-matrix, r2-elines, r2-nf14, strand, p2-125s2) were not-run, time-boxed.

### RCC real-API

| Suite | Driver / DB | Passed | Failed | Skipped | Not-run | Exit | Start CT | End CT |
|---|---|---:|---:|---:|---:|---:|---|---|
| rcc-realapi (11 files) | TCP pg 55780 | 77 | 0 | 0 | 0 | 0 | 2026-11-12T19:00:37-06:00 | 2026-11-12T19:00:55-06:00 |

Fixtures already on `86c7b76f`; no overlay; `apps/` left clean.

### Journeys J1–J8

Self-tests on the official run (official3): 8/8 passed, including fail-loud closed-port 55499 (no sql.js/PGlite fallback) and migrate.mjs through 0019.

| Run | SHA | Passed | Failed | Skipped | Not-run | Exit | Start CT | End CT | Class |
|---|---|---:|---:|---:|---:|---:|---|---|---|
| journeys (relative evidence path) | 86c7b76f | — | — | — | — | 2 | 2026-11-12T18:54:17-06:00 | 2026-11-12T18:54:18-06:00 | test/env setup (cwd becomes scratch worktree) |
| journeys-official (abs path; NATIVE unset) | 86c7b76f | 0 | 0 | 5 | 138 | 2 | 2026-11-12T18:55:08-06:00 | 2026-11-12T18:55:27-06:00 | test/env: `throwaway-pg.sh env` aborted at SRC glob (no `RG_QA_PG_NATIVE`, worktree native glob empty) so `RG_QA_PG_ADMIN_URL` unset; leftover 55480 stopped with NATIVE |
| journeys-official2 (NATIVE still unset) | 86c7b76f | 0 | 0 | 5 | 138 | 2 | 2026-11-12T19:00:34-06:00 | 2026-11-12T19:00:53-06:00 | same test/env; leftover 55480 stopped |
| **journeys-official3 (official)** | **86c7b76f** | **111** | **5** | **5** | **22** | 1 | 2026-11-12T19:02:36-06:00 | 2026-11-12T19:03:34-06:00 | see classification |
| journeys-control-e07165b2 | e07165b2 | 111 | 5 | 5 | 22 | 1 | 2026-11-12T19:03:52-06:00 | 2026-11-12T19:04:48-06:00 | same 5 failures |

Official J1–J8 baseline cited as 138/0/5/0 is stale vs current oracles + product (P2-123e `assertDriverPersonBound` already on `e07165b2` / `d0d25eb5`). Official result on `86c7b76f`: **111 / 5 / 5 / 22**. The 5 skipped steps are the long-standing Q-C / OPEN items (J1.15, J5.10, J5.11, J8.09, plus one in J4). The 22 not-run steps are cascades of the 5 failures.

Official3 failures (oracle unmodified):

1. J1.06 staff driver verification after commit: expected 201, got 422 `DRIVER_PERSON_MISMATCH` (`driverPersonId must match the recorded pickup person on this visit`). Helper default `driverPersonId=p2091-synthetic-driver`.
2. J1B.08 same 422 on the API verify used by the teacher-UI journey.
3. J2B.06 Playwright timeout 15s waiting for button `/^Driver verified$/` (cascade of the verification refusal).
4. J5.04 same 422 after commit.
5. J5R.04 same 422 after commit.

Control on previous main `e07165b2` reproduced the same 111/5/5/22 and the same five steps. **Pre-existing, not a P2-123i product regression.** (`pickupPersonBinding.ts` is unchanged in 123i; the check already existed from P2-123e.)

`run-p2091.sh` gotcha (test/env, recorded): with `set -euo pipefail`, `throwaway-pg.sh` computes `SRC` even for `env` and `stop`. When `RG_QA_PG_NATIVE` is unset and `/workspace/rideguard-wt-*/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native` matches nothing, `env`/`stop` exit 2 with empty stdout. Official3 set only `RG_QA_PG_NATIVE` to `/workspace/rideguard-tools/embedded-pg-18.4/node_modules/@embedded-postgres/linux-x64/native` and left PORT/ROOT/USER/ADMIN_URL unset so the script used its own 55480. Cleanup then stopped 55480.

### Teacher-web seed-guard (test/env, pre-existing)

Official teacher-web script on `86c7b76f`: 285 tests, 284 passed, 1 failed (`test/seed-guard.test.ts`: asserts `/# pass 0/` against `integration-live.test.ts` on an unused port). Node 24 prints `ℹ pass 0` and `ℹ cancelled 15` / `fail 0`. Oracle was not weakened.

Control on `e07165b2` (detached worktree, official `npm test -w @rideguard/teacher-web`, 19:01:12–19:01:13 CT): same 284 / 1 / 0, same AssertionError. `apps/teacher-web` is unchanged vs `e07165b2`. **test/env, pre-existing.**

## Failure classification

| Item | Class | Control | Notes |
|---|---|---|---|
| teacher-web seed-guard `/# pass 0/` vs Node 24 `ℹ pass 0` | test/env, pre-existing | e07165b2 same 284/1 | oracle unmodified |
| canonical-pglite 39 cancelled | test/env (harness refuses pglite) | n/a (known limitation) | sqljs+pg 121/0 stand |
| race-rtc-first first 429 | test/env | official rerun 24/24 | rate-limit; 126c path churn restored |
| journeys setup exit 2 (relative path; then missing ADMIN_URL) | test/env | official3 after NATIVE set | not a product issue |
| J1.06, J1B.08, J5.04, J5R.04 `422 DRIVER_PERSON_MISMATCH`; J2B.06 UI timeout | pre-existing (not 123i regression) | e07165b2 same 111/5/5/22 | journey default synthetic driverPersonId vs P2-123e binding; oracles unmodified |
| cloud-api 1 skip | pre-existing skip | matches prior 1485/0/1 baseline | name not printed |
| RCC unit 261 vs cited 305 | baseline drift, not a failure | apps/rcc unchanged vs e07165b2 | 261 src + 77 real-API = 338 |
| Date-dependent / P2-123h tests | none failed | not modified | t01, disassociation-bypass, priority-failures passed in canonical |

No new product failure vs `e07165b2`.

## Commands

Per-run command lines, exit codes, CT timestamps, commit, and DB: `commands.jsonl` (run.py entries plus appended journeys / teacher control / migrate). Logs are `*.txt`.

## Hygiene

- `RG_QA_PG_*` unset for `run-p2091.sh` except official3/`control` `RG_QA_PG_NATIVE` (required for env+stop; not a live cluster URL).
- p2048b and any 126c tracked churn copied under `run-churn/` then `git checkout --` restored.
- Secret scan with positive control against `/tmp/rg-qa-p2126d-pg/pw` before teardown (see scan log). Live password never written into evidence.
- Official 55780 stopped with `RG_QA_PG_NATIVE` set after the scan. 55480 stopped after each leftover and after official3/control cleanup.
- Disk vs `git ls-files` checked at commit time. Product `src` vs `86c7b76f` unchanged.

---

## POST-OUTAGE addendum (2026-11-20, America/Chicago UTC-6)

Resume recorded 2026-11-20T02:52:24.989153-06:00. Branch `task/P2-126d-qa` still at `86c7b76f` (commit exists). Current local main (not tested) is `e5b5bc3f`. See `RESUME-2026-11-20.md`.

The Nov 12 campaign had already finished official runs, classified failures, secret-scanned with a live-password positive control, and torn down 55780/55480. Evidence was left **untracked** — the "local commits" / "disk matches git ls-files at commit" lines in the hygiene section above were written before a commit existed and are corrected by this resume. Commits are made on 2026-11-20.

No incomplete official-scope leg remained, so **no suite was rerun** and **no new throwaway PG was started**. Interrupted setup attempts (journeys exit 2 × 3, first RTC-first 429) stay preserved as non-official. Date-dependent tests were not re-checked against today's seed date 2026-11-20.
