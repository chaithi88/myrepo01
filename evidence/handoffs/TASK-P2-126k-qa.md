# TASK-P2-126k — QA harness integrity fix (before P2-131q)

**Owner:** QA (local). **Opened:** 2026-12-03 19:41 America/Chicago (CST, UTC-6).
**Worktree:** `/workspace/rideguard-wt-qa-harness`. **Branch:** `task/P2-126k-qa-harness`.
**Base:** `d19d222266572378c16db4451591f2d8b2b4ce43` (then `/workspace/rideguard` main). At merge time main may be a descendant (P2-131s landed at `9eda4401` after this worktree was created; no p2-091 overlap).

## Result

Harness integrity fixed. Official3 on `d19d2222` is **138/0/5/0 exit 0**, headless Chrome, 22 browser-journey steps actually ran. Negative controls all exit non-zero. P2-126j **did** genuinely run headed browser journeys on `:12` (no 126j rerun).

## Root cause

Hardcoded `DISPLAY=:12` / headed-by-default in `p2-091/main.ts`. Browser-setup failure left 22 steps `not-run` but exit stayed 0 because exit ignored `not-run` unless `setupError` or `failed`. Teacher reproduction: `qa-be-display-failure-*.txt` in `/workspace/rideguard-wt-teacher-p2131t2/evidence/test-runs/2026-12-03-p2-131t2-teacher/` (19:38:01–19:38:32 CST, 8/0/0/22, exit 0, `DISPLAY=:12`).

## Fix

See `evidence/test-runs/2026-12-03-P2-126k-harness/SUMMARY.md`. Headless default; no hardcoded `:12`; `RG_QA_HEADED=1` + live display only. Exit derived from counts (and re-derived in `run-p2091.sh` from `results.json`). Declared skips J1.15, J4.19, J5.10, J5.11, J8.09 allowed; unexpected skip fails. Empty totals / unknown journey ids fail (exit 2). `official` / `official3` / `all` / `""` select the full suite. Hook `P2091_QA_FORCE_NOT_RUN` for controls. Oracles unchanged.

`p2035/run-p2035.sh` still has `DISPLAY=:12` (not official3; left as-is).

## P2-126j verdict

**Genuine headed browser run on `:12`.** `evidence/test-runs/2026-12-03-P2-126j/journeys-official3/results.json` lines 24–28: chrome 156.0.8078.47, `display:":12"`, `headless: false`. `logs/main.txt` lines 25–36 (J1B.00–11 passed) and 54–63 (J2B.00–09 passed). Totals 138/0/5/0. Journey window 19:03:13–19:03:39 CST. `:12` was down by 19:38 (teacher fail). No rerun.

## Controls (CST, UTC-6)

| # | result | exit | window |
|---|---|---|---|
| closed-port 55971, main.ts J6 | 0/0/0/8, ECONNREFUSED, no sql.js/PGlite fallback | 2 | 19:46:49–19:46:50 |
| headed, dead DISPLAY=:99, J1B,J2B,J6 | 8/0/0/22, BROWSER SETUP FAILED | 1 | 19:47:07–19:47:35 |
| FORCE_NOT_RUN=J6.02 (J6) | 1/1/0/6 (J6.08 independent step TypeError) | 1 | 19:47:47–19:48:10 |
| FORCE_NOT_RUN=J6.08 (J6, clean) | 7/0/0/1 — not-run alone fails the run | 1 | 19:48:24–19:48:46 |
| unknown id NOSUCH | 0/0/0/0, SETUP FAILED | 2 | 19:50:46–19:50:47 |
| official3 alias, DISPLAY unset, 55480, unique ROOT | **138/0/5/0**, headless chrome, 22 browser steps, 19 screenshots | 0 | 19:50:57–19:51:40 |

## Constraints honored

QA paths only (`tests/e2e-journeys/p2-091/**`, `evidence/test-runs/2026-12-03-P2-126k-harness/`, `evidence/handoffs/TASK-P2-126k-qa.md`). Local commits, no push, no history rewrite, no product or oracle changes. Demo PIDs read-only before (19:44:49 CST) and after (19:51:56 CST) and unchanged: 5432/58104, 4000/59218, 3002/59271, 3003/59270, 5173/59170, 4100/59217, 3004/59272. Secret scan with a live-password positive control: scratch canary detected, then removed; pass 2 found 0 live passwords. Logs are `.txt`. Throwaway PG and scratch worktrees removed. Disk matches `git ls-files` at the evidence commit. After the final local commit, `node_modules` in this worktree is removed (git evidence kept). A local `--no-ff` merge into `/workspace/rideguard` `main` is performed only if main's working tree is clean, the branch diff is QA paths only, and `d19d2222` is still an ancestor.
