# TASK-P2-126i-qa QA handoff

Local branch `task/P2-126i-qa` in worktree `/workspace/rideguard-wt-qa-p2126i`, branched from local main `3c6051847d0a1f6c27ff5ec007563b40573bceb1` (board: P2-125s6 merged `3b42f35c`; assign QA P2-126i and Backend P2-123m, 2026-11-23 22:11:26 -0600). Written 2026-11-23, America/Chicago (CST, UTC-6). QA paths only, local commits, no push, no product or oracle changes.

Evidence commit: `2bbad59595e712ad09b8aca2b3f68c7bebbd52db` (2026-11-23, after official3 + canonical 121).
Main evidence: `evidence/test-runs/2026-11-23-P2-126i/`. Diff proof: `diff/PRODUCT-DIFF.md`.

## Verification (not assumed)

- SHAs `3c605184`, `3b42f35c`, `c5874ffa`, `9fb79935` all resolve in `/workspace/rideguard`. The last three are ancestors of `3c605184`. `9fb79935` is an ancestor of `c5874ffa`. `3c605184` is `main`.
- **`git diff --stat c5874ffa..3c605184`:** 366 files, +40021/−1 (P2-125s6 Security tests + docs/evidence). Blob compare of all non-test files under `apps/`, `packages/`, `services/`, `infra/`, `database/`: **identical**. Runtime- and migration-identical to `c5874ffa`. Ceiling remains **0019** (blob unchanged; no 0020). Coordinator GO (`c5874ffa + 0019`, board `3c605184`) holds for runtime files.
- **`git diff --stat 9fb79935..3c605184`:** 503 files, +49587/−363. Runtime: 13 files, all P2-123l s5 hardening under `services/cloud-api/src/` (including new `util/rawAudit.ts`). Product tests: 2. Migration / schema: **0**. Remainder is P2-125s6 tests/evidence plus board/merges.

## Counts (passed / failed / skipped / not-run)

Times are America/Chicago (CST, UTC-6). Official3 windows are wrapper `step-meta` times.

| suite | SHA | passed | failed | skipped | not-run | start – end | exit |
|---|---|---|---|---|---|---|---|
| official3 journeys (`run-p2091.sh`, TCP pg `:55480`) | `3c605184` | **138** | **0** | **5** | **0** | 22:14:02 – 22:14:48 | 0 |
| canonical TCP pg 121 (`:55940`) | `3c605184` | **121** | **0** | **0** | **0** | 22:16:03 – 22:16:16 | 0 |
| closed-port control (`:55941`) | `3c605184` | 0 | 0 (cancelled 1; ECONNREFUSED; no fallback) | 0 | 0 | 22:13:56 – 22:13:57 | 1 |

DB: TCP PostgreSQL **18.4**, `CLOUD_DB_DRIVER=pg`, migrations through **`0019_p2_123d_session_release_recovery.sql`** (official3 per-journey DBs and explicit canonical `infra/tcp-postgres/migrate.mjs`). Official3 used hardcoded harness port **55480** (free; unique ROOT `/tmp/rg-qa-p2126i-official3`). Canonical used **55940** (`/tmp/rg-qa-p2126i-canonical-pg`).

Skipped IDs: **J1.15, J4.19, J5.10, J5.11, J8.09**. **`3c605184` holds 138/0/5/0 and 121/0/0/0.** Because official3 was clean, a fresh `9fb79935` control was not rerun. Citation baseline: P2-126h tip `038aff94` / merge `9fb79935`, **138/0/5/0**, 2026-11-23 21:15:04–21:15:50 CST, harness `9890e9fa`, migrate through 0019 (`evidence/test-runs/2026-11-23-P2-126h/`).

## Hygiene

QA paths only (`evidence/test-runs/2026-11-23-P2-126i/`, `evidence/handoffs/TASK-P2-126i-qa.md`). Local commits, no push, no merge to main, no history rewrite, no product or oracle changes. Demo PIDs read-only before (22:13:16 CST) and after (22:16:59 CST); demo ports never touched (free both times). Other-agent postgres appeared during the window on `127.0.0.1:55933` (pid 586593, `/tmp/pg-p2123m`) and was left unchanged. Secret scan with a live-password positive control: scratch canary detected, then removed; pass 2 found 0 live passwords. Logs are `.txt`. p2048b default-path churn reverted; historical `p2-045`/`p2-054` and `next-env.d.ts` left clean. Throwaway PG and scratch worktrees removed. Disk matches `git ls-files` at the evidence commit. `git diff --name-only 3c605184..HEAD` is QA paths only. After the final local commit, `node_modules` in this worktree is removed (git evidence kept).
