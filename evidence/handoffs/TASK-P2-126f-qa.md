# TASK-P2-126f-qa QA handoff

Local branch `task/P2-126f-qa` in worktree `/workspace/rideguard-wt-qa-p2126f`, branched from local main `b1fca214903e5a6d95139c689324a0968d9938c4` (Merge P2-127t, 2026-11-20 03:24:19 -0600). Written 2026-11-20, America/Chicago (CST, UTC-6). QA paths only, local commits, no push, no product or oracle changes.

Main evidence: `evidence/test-runs/2026-11-20-P2-126f/`. Product diff: `diff/PRODUCT-DIFF.md`.

P2-123h is complete (tip `6ed5457d` merged via `fc269ab3`); it was not reopened.

## What was verified

Independent rerun of official3 journeys on `b1fca214` with the same harness (this QA tree; P2-126e Avery fixtures already on both SHAs) against throwaway TCP PostgreSQL 18.4, plus the `c2cc4f8e` control, teacher-web unit suite on both SHAs, and the canonical TCP pg 121 set on `b1fca214` only.

The Coordinator note that local main is P2-127t + P2-123h is the journey-relevant tip; `c2cc4f8e..b1fca214` also contains P2-123j (Backend AU audit) and P2-125s3 / P2-120f (Security evidence). Runtime product source: 10 files (teacher-web P2-127t panel + `driverVerification.ts`; cloud-api P2-123j audit helpers). No new migrations. Journey oracles were not changed.

## Counts (passed / failed / skipped / not-run)

Times are America/Chicago (CST, UTC-6). Suite windows are the wrapper `step-meta` times (include PG start/stop for official3 and canonical).

| suite | SHA | passed | failed | skipped | not-run | start – end | exit |
|---|---|---|---|---|---|---|---|
| official3 journeys | `b1fca214` | **138** | **0** | **5** | **0** | 03:26:43 – 03:27:23 | 0 |
| official3 journeys (control) | `c2cc4f8e` | **134** | **1** | **5** | **3** | 03:27:23 – 03:28:18 | 1 |
| teacher-web unit | `b1fca214` | **299** | **0** | **0** | **0** | 03:28:31 – 03:28:33 | 0 |
| teacher-web unit (control) | `c2cc4f8e` | **284** | **1** | **0** | **0** | 03:29:24 – 03:29:26 | 1 |
| canonical TCP pg 121 | `b1fca214` | **121** | **0** | **0** | **0** | 03:28:47 – 03:28:59 | 0 |

Closed-port control (t01 + `CLOUD_DB_DRIVER=pg` to `127.0.0.1:55791`, not listening): exit 1, `ECONNREFUSED`, no sqljs/PGlite success path, 03:26:42–03:26:43.

`run-p2091.sh` still hardcodes PG `55480`. That port was free and was used, with a unique `RG_QA_PG_ROOT` per official3 run (`/tmp/rg-qa-p2126f-official3-b1fca214` and `...-c2cc4f8e`). Canonical used a new free port `55790`. Never 5432, demo ports, or 55410.

## Classification

- **official3 `b1fca214`:** no failures. J2B.06 passed (results.json `status=passed`). The five skipped steps are the standing open-Chandra items (J1.15, J4.19, J5.10, J5.11, J8.09).
- **official3 `c2cc4f8e` J2B.06:** failed as expected — 15s timeout waiting for `/^Driver verified$/` after “Record driver verification”; J2B.07–09 not-run. Same class (a) defect recorded in P2-126e: `EnhancedVerifierPanel` posted hardcoded `delegate-pat-synthetic`, which P2-123b correctly rejects with 422 `DRIVER_PERSON_MISMATCH`. P2-127t (merged in `b1fca214`) posts the recorded delegation id and omits unknown `authorizationRevision`. Not a new regression, and not an oracle change.
- **teacher-web `b1fca214`:** all 299 passed. The known Node 24 seed-guard regex failure is not present (P2-127t already widened the assertion to `/(?:#|ℹ) pass 0\b/` and added `driver-verification-p2127t` tests, which is why the test count is 299 vs 285 on the control).
- **teacher-web `c2cc4f8e`:** 284/1/0/0 (285 tests). The one failure is `apps/teacher-web/test/seed-guard.test.ts` expecting `/# pass 0/` while Node 24’s spec reporter prints `ℹ pass 0`. Test/env, pre-existing on this SHA; not a product defect. The cancelled live-test text in the assertion input is the seed-guard’s intended subprocess (no cloud-api), not a second suite failure.

## Hygiene

QA paths only (`evidence/test-runs/2026-11-20-P2-126f/`, `evidence/handoffs/TASK-P2-126f-qa.md`). Local commits, no push, no merge to main, no history rewrite. Demo PIDs read-only before (03:25:17 CST) and after (03:29:49 CST); demo ports never touched (none listening). Pre-existing postgres on `127.0.0.1:55895` (pid 330135, `/tmp/pg-p2125s4-r`) was left alone. Secret scan with positive control before teardown; canary detected and not committed; throwaway PG URLs already `***`/`REDACTED`. Logs are `.txt`. p2048b default-path churn under `evidence/test-runs/2026-10-09-p2-054/` was copied into this evidence tree and reverted. Control worktree and throwaway PG roots removed. Disk matches `git ls-files` at the evidence commit.
