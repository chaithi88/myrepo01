# TASK-P2-126g-qa QA handoff

Local branch `task/P2-126g-qa` in worktree `/workspace/rideguard-wt-qa-p2126g`, branched from local main `903e70e3ec8a0e9c2dc03ae0a86b384042925066` (Board: sync Nov 20-23 deliveries through P2-125s5 GO; 2026-11-23 20:58:30 -0600). Written 2026-11-23, America/Chicago (CST, UTC-6). QA paths only, local commits, no push, no product or oracle changes.

Main evidence: `evidence/test-runs/2026-11-23-P2-126g/`. Product / SHA verification: `diff/PRODUCT-DIFF.md`.

## SHA and diff findings (verified in `/workspace/rideguard`)

- `903e70e3`, `a6827d11`, `09f76c63`, `8183ea51`, and `b1fca214` all resolve; the last four are ancestors of `903e70e3`; `903e70e3` is `main`.
- **`git diff a6827d11..903e70e3`:** 696 files, +110898/−500. Runtime and migration/schema: **0 files**. Blob compare of all non-test paths under `apps/`, `packages/`, `services/`, `infra/`, and `database/`: identical. The Coordinator claim that `903e70e3` is runtime-identical to `a6827d11` **holds**. The range is P2-123h remainder tests, P2-125s5 Security evidence/tools, merges `09f76c63` / `8183ea51`, and the board commit.
- **`git diff b1fca214..903e70e3`:** 1308 files, +187366/−764. **No migration changes** (0019 already on `b1fca214`, blob unchanged). **19 runtime/contracts files**, primarily P2-123k-a/b (`verificationService`, `pickupPersonBinding`, `auditEvent` C10, NF-19/NF-24/AU-3, register/session/guardian/dismissal/import/…) plus P2-120g contracts. `apps/teacher-web/package.json` only extends the unit-test script. No `tests/e2e-journeys/` changes.

## Counts (passed / failed / skipped / not-run)

Times are America/Chicago (CST, UTC-6). Official3 windows are wrapper `step-meta` times (include PG start/stop).

| suite | SHA | passed | failed | skipped | not-run | start – end | exit |
|---|---|---|---|---|---|---|---|
| official3 journeys | `903e70e3` | **122** | **2** | **5** | **14** | 21:02:54 – 21:03:40 | 1 |
| official3 control (fresh, same harness) | `b1fca214` | **138** | **0** | **5** | **0** | 21:04:10 – 21:04:54 | 0 |
| canonical TCP pg 121 | `903e70e3` | **121** | **0** | **0** | **0** | 21:05:24 – 21:05:36 | 0 |

Closed-port control: port **55911**, exit **1**, `ECONNREFUSED`, no sqljs/PGlite fallback, 21:02:37–21:02:38. Command recorded in `logs/closed-port-control-meta.txt`.

DB: TCP PostgreSQL **18.4**, `CLOUD_DB_DRIVER=pg`, migrations through **`0019_p2_123d_session_release_recovery.sql`** (official3 per-journey DBs and explicit canonical `infra/tcp-postgres/migrate.mjs`). Official3 used hardcoded harness port **55480** (free; unique ROOT `/tmp/rg-qa-p2126g-official3` and `...-b1fca214`). Canonical used **55910**.

Skipped IDs (both official3 runs, same as P2-126f): **J1.15, J4.19, J5.10, J5.11, J8.09**.

P2-126f `b1fca214` official3 citation: `evidence/test-runs/2026-11-20-P2-126f/` 138/0/5/0 on 2026-11-20 03:26:43–03:27:23 CST. Because `903e70e3` was not clean, a **fresh** `b1fca214` control was also run (table above) and reproduced 138/0/5/0.

## Classification

`903e70e3` does **not** close the HEAD journey gap at 138/0/5/0.

- **J2.06R** and **J2S.06R** failed: recording a driver verification with a wrong `authorizationRevision` expected **201**, got **409 `STALE_AUTHORIZATION`** ("Authorization revision mismatch"). Fourteen later J2/J2S steps were not-run. J2.06 and J2B.00–J2B.09 (including J2B.06) still passed.
- Same harness and machine produced 138/0/5/0 on `b1fca214`, and journey oracles did not change in `b1fca214..903e70e3`. This is a **product-vs-oracle mismatch** from P2-123k-a/b runtime revision handling, not an environment failure and not a QA-oracle defect we were allowed to patch. Oracles were left unmodified.
- Canonical 121/0/0/0 on the same SHA shows the acceptance set does not cover these two journey steps.
- The five skipped journeys remain the standing open-Chandra items.

## Hygiene

QA paths only (`evidence/test-runs/2026-11-23-P2-126g/`, `evidence/handoffs/TASK-P2-126g-qa.md`). Local commits, no push, no merge to main, no history rewrite. Demo PIDs read-only before (21:01:37 CST) and after (21:05:50 CST); demo ports never touched (free both times; no postgres processes). Secret scan with a live-password positive control: scratch canary was detected, then removed; pass 2 found 0 live passwords. Logs are `.txt`. p2048b default-path churn reverted. Throwaway PG roots and journey scratch worktrees removed. Disk matches `git ls-files` at the evidence commit. `git diff --name-only 903e70e3..HEAD` is QA paths only.
