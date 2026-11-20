# TASK-P2-126d-qa QA handoff

Local branch `task/P2-126d-qa` in worktree `/workspace/rideguard-wt-qa-p2126d`. Product `86c7b76f9e61f7648e06a7ce968057c59bbf6bbb` (local main, Merge P2-123i). Previous main `e07165b2db99489ae482ef2e46de228b3cf499d9`. P2-123g merged at `3b92211c`. Handoff written 2026-11-12 after official runs (America/Chicago, UTC-6); see the commit that adds this file.

Main evidence: `evidence/test-runs/2026-11-12-P2-126d/SUMMARY.md`. SHA comparison: `MAIN-SHA-DIFF.md`. Commands: `commands.jsonl`.

## Verdict

No product regression vs `e07165b2`. P2-123i product delta is the six cloud-api service/route files listed in MAIN-SHA-DIFF.md (advisory lock order, same-key idempotency, path-id validation). No new migrations. Apps/packages src unchanged.

## Official counts on 86c7b76f

- domain 25/0, contracts 253/0, device-adapters 19/0, api-client 1/0
- parent-web 79/0, parent-mobile 20/0, delegate-web 53/0, edge-unit 25/0
- teacher-web official script 284 pass / 1 fail (seed-guard `/# pass 0/` vs Node 24 `ℹ pass 0`); control on e07165b2 same 284/1 — test/env, pre-existing. Oracle unmodified.
- RCC unit `vitest run src` 261/0 (26 files; cited baseline 305 not reproduced; apps/rcc unchanged vs e07165b2). RCC real-API 77/0 on TCP pg 55780.
- cloud-api default sql.js+PGlite 1485 pass / 0 fail / 1 skip (pre-existing skip; 1486 tests)
- canonical TCP pg 121/0; canonical sql.js 121/0; canonical PGlite 82 pass / 0 fail / 39 cancelled (P2-049 harness refuses pglite) — test/env, not a product regression
- P2-088 race TCP pg 7/0 (also passed sql.js+PGlite inside cloud-api)
- forced RTC-first official 24/24 403 no write; unconstrained 8 refused / 16 accepted / 0 other (first attempt 429 RATE_LIMITED, non-official)
- Security probes 30 suites (10 × sql.js/PGlite/pg) 309/0 including NF-18 one-release, NF-20, NF-21, same-key, uuidcase (NF-19-related). Not a full security catalog sweep.
- Journeys official3 (RG_QA_PG_NATIVE set, other RG_QA_PG_* unset, abs evidence path, own PG 55480, self-tests 8/8): **111 passed / 5 failed / 5 skipped / 22 not-run**. Failures: J1.06, J1B.08, J5.04, J5R.04 `422 DRIVER_PERSON_MISMATCH`; J2B.06 UI timeout cascade. Control on e07165b2: same 111/5/5/22 — **pre-existing**, not a 123i regression. Cited baseline 138/0/5/0 is stale vs P2-123e binding vs journey default `p2091-synthetic-driver`. Oracles unmodified.
- Two earlier journey attempts exit 2 were test/env (relative evidence path; then `throwaway-pg.sh env` abort without NATIVE when the worktree native glob is empty).

No date-dependent failures recorded. P2-123h-pending tests were not modified.

## Hygiene

QA paths only, local commits, no push, no product changes. Demo PIDs read-only before/after; demo ports never touched. Secret scan with positive control before teardown of 55780. p2048b / 126c tracked churn restored. Disk matches git ls-files at commit. Logs are `.txt`.

---

## POST-OUTAGE resume (2026-11-20, America/Chicago UTC-6)

Recorded 2026-11-20T02:52:24.989153-06:00. HEAD remains `86c7b76f` (still exists). Current local main, not tested: `e5b5bc3f`. The Nov 12 official counts and classifications above stand. The campaign had not been committed when the Nov 13 outage hit; this resume commits the untracked QA evidence and tests without rerunning completed legs. See `evidence/test-runs/2026-11-12-P2-126d/RESUME-2026-11-20.md`. No product changes, no push.
