# P2-126j baseline regression on `ba009a1a` (2026-12-03) — SUMMARY

Written 2026-12-03, America/Chicago (CST, UTC-6).
Worktree `/workspace/rideguard-wt-qa-p2126j`, branch `task/P2-126j-qa` from local main `ba009a1a913a47fe307e9b757b754ca6d56ff481`.
QA paths only. No product or oracle edits. Local commits, no push (merge to local main is a separate step).

The Nov 23 P2-126j run (tip `d3ece920`) is not on this box; investigation is in `PRIOR-RUN.md`. This is a fresh run.

SHA / runtime / migration verification: `diff/PRODUCT-DIFF.md` (checked in `/workspace/rideguard`, not taken from Coordinator claims).

## SHA and diff findings

- `ba009a1a` is current `main`. `a826b8c1` and `449dffd1` resolve and are ancestors of `ba009a1a`. Also present as ancestors: P2-126i merge `c72f57fe`, board `5015e797`.
- **`a826b8c1..ba009a1a`:** 590 files, +60832/−4, all P2-125s7 Security tests/tools (10) and docs/evidence (580). Blob compare of every non-test file under `apps/`, `packages/`, `services/`, `infra/`, and `database/`: **0 added, removed, or changed**. Runtime- and migration-identical to `a826b8c1`. Ceiling remains **0019** (blob unchanged; no 0020). Official3 / canonical 121 on `ba009a1a` exercise the same runtime as Security GO `a826b8c1 + 0019`.
- **`449dffd1..ba009a1a`:** 2 files, +144, docs/evidence only (P2-131). Also runtime-identical.

## Closed-port fail-loud control

- Port **55961** (confirmed not listening; not 5432 / demo).
- Command: `CLOUD_DB_DRIVER=pg RG_QA_PG_ADMIN_URL=postgresql://rg_qa_p2126j:REDACTED@127.0.0.1:55961/postgres node --import tsx --test tests/acceptance/t01-standard-single-child.test.ts`
- **19:02:46 – 19:02:46 CST**, exit **1**.
- Result: `ECONNREFUSED 127.0.0.1:55961`; ℹ tests 1, pass 0, fail 0, cancelled 1. No sqljs / PGlite success path (`fallback_detected=no`).

## Official3 journeys (`run-p2091.sh`)

Product SHA `ba009a1a`; harness from this QA tree at the same SHA (oracles unmodified). `RG_QA_PG_*` unset except `RG_QA_PG_NATIVE` and unique `RG_QA_PG_ROOT=/tmp/rg-qa-p2126j-official3`. Throwaway TCP PostgreSQL **18.4** on `127.0.0.1:55480` (port was free). `AUTH_MODE=signed-synthetic`. One fresh DB per journey. Migrations applied through **`0019_p2_123d_session_release_recovery.sql`**. Demo `:5432` was never used.

| run | product SHA | harness | passed | failed | skipped | not-run | total | start – end (America/Chicago, UTC-6) | exit |
|---|---|---|---|---|---|---|---|---|---|
| official3 | `ba009a1a` | `ba009a1a` | **138** | **0** | **5** | **0** | 143 | 19:02:55 – 19:03:41 | 0 |

Journey window (after PG/API setup): 19:03:13–19:03:39 CST.

**`ba009a1a` holds 138/0/5/0.** Skipped IDs (open Chandra items, unchanged): **J1.15, J4.19, J5.10, J5.11, J8.09**. Because this run was clean, a fresh control on `a826b8c1` / `449dffd1` was **not rerun**. Those SHAs are runtime-identical to `ba009a1a` (see PRODUCT-DIFF).

## Canonical TCP pg 121 set

Throwaway TCP PostgreSQL 18.4 on `127.0.0.1:55960`, `RG_QA_PG_ROOT=/tmp/rg-qa-p2126j-canonical-pg`. Explicit `CLOUD_DATABASE_URL=$RG_QA_PG_ADMIN_URL node infra/tcp-postgres/migrate.mjs` first: exit 0, applied through **`0019_p2_123d_session_release_recovery.sql`**. Then `CLOUD_DB_DRIVER=pg` with `RG_QA_PG_ADMIN_URL` (`CLOUD_DATABASE_URL` unset for the tests), `node --import tsx --test --test-concurrency=1` on the same 11 files as prior P2-126i/j (`P2045_EVIDENCE_DIR` redirected; ports 45991/45993).

| run | product SHA | passed | failed | skipped | not-run | start – end (America/Chicago, UTC-6) | exit |
|---|---|---|---|---|---|---|---|
| canonical TCP pg 121 | `ba009a1a` | **121** | **0** | **0** | **0** | 19:03:54 – 19:04:07 | 0 |

Holds **121/0/0/0**. PG root removed after the run. p2048b default-path churn under `evidence/test-runs/2026-10-09-p2-054/logs/p2048b-api-results-pg.jsonl` was copied into `canonical-pg/p2048b/` and the tracked historical path was restored with `git checkout --`.

## Inodes / disk

Root (`/`, `/dev/vdc`) and `/workspace` (`/dev/vdb`) are separate filesystems on this box (unlike the Nov 23 layout).

- Task start / demo-before 19:01:44 CST: `/` 5.4G used, 123G avail, IFree=1971466 (4%); `/workspace` 26G used, 94G avail, IUsed=1056186 IFree=7332422 (13%).
- After `npm ci` and official3/canonical, demo-after 19:04:27 CST: `/` 5.4G used, 123G avail, IFree=1971332 (4%); `/workspace` 28G used, 92G avail, IUsed=1144335 IFree=7244273 (14%).
- This worktree's `node_modules` is removed after the final local commit (see handoff).

## Hygiene

Demo PIDs recorded read-only before (19:01:44 CST) and after (19:04:27 CST) and were **unchanged**: 5432/58104, 4000/59218, 3002/59271, 3003/59270, 5173/59170, 4100/59217, 3004/59272 (live demo in `/workspace/rideguard-wt-devops-p2129b-serve`, PGDATA under `/workspace/rideguard-wt-devops`; never touched). Our throwaway ports 55480/4185/3185/55960/55961 were free after teardown; `/tmp/rg-qa-p2126j*` and official3 scratch worktrees removed. Secret scan with live-password positive control: canary caught in scratch, scratch deleted, pass 2 had 0 live passwords (44 already-redacted URLs). Logs are `.txt`. Historical `p2-045` / `p2-054` paths and `next-env.d.ts` / `package.json` were left clean (p2048b churn reverted as above). Disk matches `git ls-files` at the evidence commit.
