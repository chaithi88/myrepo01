# P2-126g independent regression — SUMMARY

Written 2026-11-23, America/Chicago (CST, UTC-6).
Worktree `/workspace/rideguard-wt-qa-p2126g`, branch `task/P2-126g-qa` from local main `903e70e3ec8a0e9c2dc03ae0a86b384042925066`.
QA paths only. No product edits. Journey oracles unmodified. Local commits, no push.

Product / SHA verification: `diff/PRODUCT-DIFF.md` (checked in `/workspace/rideguard`, not taken from Coordinator claims).

## SHA and diff findings

- `903e70e3` is current `main`. `a6827d11`, `09f76c63`, `8183ea51`, and `b1fca214` are all ancestors.
- **`a6827d11..903e70e3` is runtime- and migration-identical.** `git diff --shortstat`: 696 files, +110898/−500, all tests / Security tools / docs / evidence. Blob compare of every non-test file under `apps/`, `packages/`, `services/`, `infra/`, and `database/`: zero added, removed, or changed. Exact `--stat` in `diff/stat-a6827d11-903e70e3.txt`.
- **`b1fca214..903e70e3`:** 1308 files, +187366/−764. **0 migration/schema changes** (ceiling already `0019_p2_123d_session_release_recovery.sql` on `b1fca214`; blob unchanged). **19 runtime/contracts files** (P2-123k-a/b cloud-api + P2-120g contracts; `apps/teacher-web/package.json` only adds two unit-test names to the `test` script). Exact `--stat` in `diff/stat-b1fca214-903e70e3.txt`. No `tests/e2e-journeys/` changes in this range.

## Closed-port fail-loud control

- Port **55911** (confirmed not listening).
- Command: `CLOUD_DB_DRIVER=pg RG_QA_PG_ADMIN_URL=postgresql://rg_qa_p2126g:REDACTED@127.0.0.1:55911/postgres node --import tsx --test tests/acceptance/t01-standard-single-child.test.ts`
- **21:02:37 – 21:02:38 CST**, exit **1**.
- Result: `ECONNREFUSED 127.0.0.1:55911`; ℹ tests 1, pass 0, fail 0, cancelled 1. No sqljs / PGlite success path (no fallback).

## Leg 1 — official3 journeys (`run-p2091.sh`, TCP pg)

Harness from this QA tree (HEAD `903e70e3`, oracles unmodified; same harness used for the fresh `b1fca214` control). `RG_QA_PG_*` unset except `RG_QA_PG_NATIVE` and a unique `RG_QA_PG_ROOT` per run. Throwaway TCP PostgreSQL **18.4** on `127.0.0.1:55480` (hardcoded by the harness; was free at each start). `AUTH_MODE=signed-synthetic`. One fresh DB per journey. Migrations applied through **`0019_p2_123d_session_release_recovery.sql`** (no 0020). `/health` persistence=pg. Fail-loud; no sqljs/PGlite fallback.

| run | product SHA | passed | failed | skipped | not-run | total | start – end (America/Chicago, UTC-6) | exit |
|---|---|---|---|---|---|---|---|---|
| official3 | `903e70e3` | **122** | **2** | **5** | **14** | 143 | 21:02:54 – 21:03:40 | 1 |
| official3 control (fresh, same harness) | `b1fca214` | **138** | **0** | **5** | **0** | 143 | 21:04:10 – 21:04:54 | 0 |

Journey windows (after PG/API setup): `903e70e3` 21:03:15–21:03:38 CST; `b1fca214` 21:04:30–21:04:52 CST.

**Skipped (same 5 on both SHAs; open Chandra items, unchanged vs P2-126f):** J1.15 (Q-C), J4.19 (OPEN-RETAIN-HELD), J5.10 (Q-C), J5.11 (OPEN-A), J8.09 (Q3).

**`903e70e3` does not hold 138/0/5/0.** Failures (oracles left unchanged):

- **J2.06R** and **J2S.06R**: `driver-verifications (wrong revision): expected 201, got 409 {"code":"STALE_AUTHORIZATION","message":"Authorization revision mismatch"}`. The journey records a verification whose `authorizationRevision` is not the committed delegate reservation revision, expecting 201 so a later handoff can assert 403 `DRIVER_VERIFICATION_REQUIRED`. On `903e70e3` the API now refuses that write with 409. Downstream **14 not-run** (J2.07–J2.12 and J2S.07, J2S.07b, J2S.07c, J2S.08–J2S.12) depend on those two steps.
- J2.06 (correct-revision verification) and the full J2B path including J2B.05/J2B.06 still passed on `903e70e3`.

**Isolation:** a fresh `b1fca214` official3 on this same machine, same calling harness, same port 55480 pattern, was **138/0/5/0** (exit 0). That matches the P2-126f verified run on `b1fca214` (`evidence/test-runs/2026-11-20-P2-126f/`, 2026-11-20 03:26:43–03:27:23 CST). This is a product-vs-oracle mismatch introduced in `b1fca214..903e70e3` (P2-123k-a/b runtime: `verificationService` / `pickupPersonBinding` / authorization revision), not an environment flake. Oracles were not edited.

## Leg 2 — canonical TCP pg 121 set (`903e70e3` only)

Throwaway TCP PostgreSQL 18.4 on `127.0.0.1:55910`, `RG_QA_PG_ROOT=/tmp/rg-qa-p2126g-canonical-pg`. Explicit `node infra/tcp-postgres/migrate.mjs` first: exit 0, applied through **`0019_p2_123d_session_release_recovery.sql`**. Then `CLOUD_DB_DRIVER=pg`, `node --import tsx --test --test-concurrency=1` on the same 11 files as P2-126f (`P2045_EVIDENCE_DIR` redirected; ports 45973/45975).

| SHA | passed | failed | skipped | cancelled / not-run | tests | start – end (America/Chicago, UTC-6) | exit |
|---|---|---|---|---|---|---|---|
| `903e70e3` | **121** | **0** | **0** | **0** | 121 | 21:05:24 – 21:05:36 | 0 |

Holds **121/0/0/0**. PG root removed after the run. p2048b default-path churn under `evidence/test-runs/2026-10-09-p2-054/` was copied into `canonical-pg/p2048b/` and the old path reverted.

## Hygiene

Demo PIDs recorded read-only before (21:01:37 CST) and after (21:05:50 CST). Demo ports 5432/4000/3002/3003/5173 (and 4100/3004) were free both times and were never touched. No postgres / `rideguard_cloud` / p2089 processes were present. Ports 55410 and 55895 were free and unused. Throwaway ports 55480, 4185, 3185, 55910, 55911, 45973, 45975 were free after teardown; `/tmp/rg-qa-p2126g*` removed. Secret scan with live-password positive control: canary caught in scratch, scratch deleted, pass 2 had 0 live passwords (75 already-redacted URLs). Logs are `.txt`. package.json / next-env / old p2-045 / p2-054 paths clean. Disk matches `git ls-files` for this evidence tree at the evidence commit.
