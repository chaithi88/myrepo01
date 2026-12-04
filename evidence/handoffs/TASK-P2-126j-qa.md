# TASK-P2-126j-qa QA handoff (2026-12-03 baseline)

Local branch `task/P2-126j-qa` in worktree `/workspace/rideguard-wt-qa-p2126j`, branched from local main `ba009a1a913a47fe307e9b757b754ca6d56ff481` (Merge P2-131 baseline timestamp fix, docs only, 2026-12-03 18:57:32 -0600). Written 2026-12-03, America/Chicago (CST, UTC-6). QA paths only, local commits, no product or oracle changes, never pushed.

This is a **fresh** run. The Nov 23 P2-126j tip `d3ece920` / worktree is gone from this box (see `evidence/test-runs/2026-12-03-P2-126j/PRIOR-RUN.md`). No stale `task/P2-126j-qa` ref existed, so this branch reuses that name.

Evidence commit: `fbf01a6a6c0baa440636d11b7c4262a28551d2e8`.
Main evidence: `evidence/test-runs/2026-12-03-P2-126j/`. Diff proof: `diff/PRODUCT-DIFF.md`.

## Verification (not assumed)

- SHAs `ba009a1a`, `a826b8c1`, `449dffd1` all resolve in `/workspace/rideguard`. `a826b8c1` and `449dffd1` are ancestors of `ba009a1a`. Also present as ancestors: P2-126i merge `c72f57fe`, board `5015e797`. `ba009a1a` is `main`.
- **`git diff --stat a826b8c1..ba009a1a`:** 590 files, +60832/−4 (P2-125s7 tests/tools + later docs/evidence). Blob compare of all non-test files under `apps/`, `packages/`, `services/`, `infra/`, `database/`: **identical**. Runtime- and migration-identical to `a826b8c1`. Ceiling remains **0019** (blob unchanged; no 0020).
- **`449dffd1..ba009a1a`:** 2 files, docs only; also runtime-identical.

## Counts (passed / failed / skipped / not-run)

Times are America/Chicago (CST, UTC-6). Official3 windows are wrapper `step-meta` times.

| suite | SHA | passed | failed | skipped | not-run | start – end | exit |
|---|---|---|---|---|---|---|---|
| official3 journeys (`run-p2091.sh`, TCP pg `:55480`) | `ba009a1a` | **138** | **0** | **5** | **0** | 19:02:55 – 19:03:41 | 0 |
| canonical TCP pg 121 (`:55960`) | `ba009a1a` | **121** | **0** | **0** | **0** | 19:03:54 – 19:04:07 | 0 |
| closed-port control (`:55961`) | `ba009a1a` | 0 | 0 (cancelled 1; ECONNREFUSED; no fallback) | 0 | 0 | 19:02:46 – 19:02:46 | 1 |

DB: TCP PostgreSQL **18.4**, `CLOUD_DB_DRIVER=pg`, migrations through **`0019_p2_123d_session_release_recovery.sql`** (official3 per-journey DBs and explicit canonical `infra/tcp-postgres/migrate.mjs` with `CLOUD_DATABASE_URL` set). Official3 used hardcoded harness port **55480** (free; unique ROOT `/tmp/rg-qa-p2126j-official3`). Canonical used **55960** (`/tmp/rg-qa-p2126j-canonical-pg`). Demo `:5432` was never used.

Skipped IDs: **J1.15, J4.19, J5.10, J5.11, J8.09**. **`ba009a1a` holds 138/0/5/0 and 121/0/0/0.** Because official3 was clean, a fresh `a826b8c1` / `449dffd1` control was not rerun (those SHAs are runtime-identical).

## Hygiene

QA paths only (`evidence/test-runs/2026-12-03-P2-126j/`, `evidence/handoffs/TASK-P2-126j-qa.md`). Local commits, no push, no history rewrite, no product or oracle changes. Demo PIDs read-only before (19:01:44 CST) and after (19:04:27 CST) and unchanged: 5432/58104, 4000/59218, 3002/59271, 3003/59270, 5173/59170, 4100/59217, 3004/59272. Secret scan with a live-password positive control: scratch canary detected, then removed; pass 2 found 0 live passwords. Logs are `.txt`. p2048b default-path churn reverted; historical `p2-045`/`p2-054` and `next-env.d.ts` left clean. Throwaway PG and scratch worktrees removed. Disk matches `git ls-files` at the evidence commit. `git diff --name-only ba009a1a..HEAD` is QA paths only. After the final local commit, `node_modules` in this worktree is removed (git evidence kept). A local `--no-ff` merge into `/workspace/rideguard` `main` is performed only if main is still `ba009a1a` (or a fast-forward descendant) with a clean working tree.
