# P2-126c — consumed-verification fix verification on d0d25eb5

Recorded 2026-11-12T17:30:52.336789-06:00 (America/Chicago, UTC-6). Product SHA `d0d25eb5484a4c008ad4c602c97b30c107790f42` (a2227ecb + P2-123e pickupPersonBinding.ts fix + docs/contracts/test fixtures, plus already-merged main history documented in MAIN-SHA-DIFF.md). Branch `task/P2-126-qa` was fast-forwarded from 994d36e4 to this SHA; no product files were edited in this task; no push.

Throwaway PostgreSQL 18.4 at 127.0.0.1:55740 (root `/tmp/rg-qa-p2126c-pg`). migrate.mjs applied through 0019 (no later migrations on this SHA). Closed-port control on 55741: exit 1, ECONNREFUSED, no sqljs/PGlite fallback. AUTH_MODE=signed-synthetic. Demo ports 5432/4000/3002/3003/5173 were not listening at start and were never touched.

## Results

Consumed-verification-fresh **passed** with the oracle **unmodified** (4xx and no business-table writes; the 201 diagnostic branch was not taken). All **21 required RF-5 cells passed**.

O2 (including P2-120d permitted lazy-expiry bookkeeping: takeover 200, old reserve 409 VISIT_MISMATCH, history kept, no revival) and RTC groups passed, including Q-RTC1 current fail-closed 409 VISIT_PARTY_CONFLICT (pending policy, not a product defect).

NF-14 and PF-2 verification groups: all executed as-built cases passed (NF-14 5, PF2-A 2, PF2-B 10). NF-14 Security closure remains prep-only and is recorded not-run as a gate. PF-2 final policy items remain not-run.

Regression: canonical-pg **121 passed / 0 failed** (17:29:38–17:29:49 CT). RCC real-API **11 files, 77 passed / 0 failed**, using test fixtures already on d0d25eb5 (P2-124b repairs included). disposition-unknown-state-r4-p2-094 was not in these suites and was not run; it stays a known P2-123f date-dependent issue, not a P2-126c regression.

## Race (RTC first vs fresh verification)

Official run 17:29:27–17:29:31 CT, 24 forced + 24 unconstrained iterations on pg.

**Forced ordering succeeded.** Protocol: `SELECT … FROM visit_party FOR UPDATE` in a holder transaction; start RTC (it later updates the same row and queued with `wait_event_type=Lock` in **24/24** rounds); start verification only after that wait was observed; then COMMIT the holder. Outcomes in all 24 forced rounds: RTC 200, verification **403 AUTHORIZATION_INVALID**, no new `driver_verification` rows, no new `driver_verification.recorded` audit rows, grant remains `consumed`, no live reservation.

Unconstrained client-barrier dispatch (not forced): 7 RTC-first 403 / no write; 17 verify-first 201 then RTC 200 (legal pre-RTC accept, consistent with P2-120e / P2-123e); 0 other outcomes.

Two initial official-path attempts failed in the **QA snapshot SQL** (uuid/text compare; nonexistent `visit_party.version`) before any complete race matrix was produced; those logs are preserved and are not product failures.

## Group counts

| Group | Passed | Failed | Skipped | Not-run |
|---|---:|---:|---:|---:|
| ENV | 2 | 0 | 0 | 0 |
| RF5 | 21 | 0 | 0 | 0 |
| O2-A | 7 | 0 | 0 | 1 |
| O2-B | 6 | 0 | 0 | 0 |
| RTC-A | 10 | 0 | 0 | 1 |
| RTC-B | 2 | 0 | 0 | 0 |
| NF14 | 5 | 0 | 0 | 1 |
| PF2-A | 2 | 0 | 0 | 1 |
| PF2-B | 10 | 0 | 0 | 1 |
| RACE | 1 | 0 | 0 | 0 |
| DISPOSITION | 0 | 0 | 0 | 1 |

Primary official rows (including explicit not-run blockers): **66 passed, 0 failed, 0 skipped, 6 not-run** (n=72).
Supplemental: canonical-pg 121 passed / 0 failed; RCC real-API 77 passed / 0 failed. Race initial harness failures are in attempts-matrix.json only.
http-matrix O2-expired was not run (obsolete strict oracle); official P2-120d O2-expired case passed in rulings.


## Still open

NF-14 Security closure gate; Q-RTC1 product decision; PF-2 guardian-on-foot and person-specific authorized_driver policy; P2-123f date-dependent p2094 test (not run here). See DEPENDENCIES.md and QUESTIONS.md. No peer messages sent.

Commands, CT timestamps with offset, DB proofs, and paths: commands.jsonl, setup-record.json, case-matrix.json.

## Cleanup and secret scan

Secret scan ran at 2026-11-12T17:31:19-06:00 (America/Chicago, UTC-6) **before teardown**, against the live throwaway password at `/tmp/rg-qa-p2126c-pg/pw` (value not stored). Positive controls (literal password in a throwaway tmp file, credential-url, jwt, usable-token-field) all fired. **0 live hits.** A closed-port migrate DSN in setup-record.json used the dummy password `closed-port-control` (not the live secret) and was redacted to `<closed-port-dummy>`. Reviewed placeholders remain in migrate/pg-guard logs and in `run.py` `{pw}` f-strings. See SECRET-SCAN.json.

Throwaway Postgres on 127.0.0.1:55740 (pid 119268) was stopped with `RG_QA_PG_NATIVE` set; root `/tmp/rg-qa-p2126c-pg` was removed (exit 0). Edge dir was not present. Demo ports 5432/4000/3002/3003/5173/4100/3004 were not listening before or after and were never touched. Other postgres listeners (55891, 55360) were left untouched. See CLEANUP.json and demo-after.txt.

run-p2091.sh was not invoked in this task. The p2048b canonical side-effect file was copied under run-churn and the tracked original was restored with `git checkout --`.
