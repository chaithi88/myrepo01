# P2-126i independent regression on `3c605184` — SUMMARY

Written 2026-11-23, America/Chicago (CST, UTC-6).
Worktree `/workspace/rideguard-wt-qa-p2126i`, branch `task/P2-126i-qa` from local main `3c6051847d0a1f6c27ff5ec007563b40573bceb1`.
QA paths only. No product or oracle edits. Local commits, no push.

SHA / runtime / migration verification: `diff/PRODUCT-DIFF.md` (checked in `/workspace/rideguard`, not taken from Coordinator claims).

## SHA and diff findings

- `3c605184` is current `main`. `3b42f35c`, `c5874ffa`, and `9fb79935` all resolve and are ancestors of `3c605184`. `9fb79935` is an ancestor of `c5874ffa`.
- **`c5874ffa..3c605184`:** 366 files, +40021/−1, all P2-125s6 Security tests (13 under `tests/security/p2-125s6/`) and docs/evidence (353). Blob compare of every non-test file under `apps/`, `packages/`, `services/`, `infra/`, and `database/`: **0 added, removed, or changed**. Runtime- and migration-identical to `c5874ffa`. Ceiling remains **0019** (blob unchanged; no 0020). The Coordinator GO claim (`c5874ffa + 0019`, board `3c605184`) holds for runtime files.
- **`9fb79935..3c605184`:** 503 files, +49587/−363. Runtime: **13** files, all P2-123l s5 hardening (`dfb8deea`, plus `rawAudit.ts` typings in `c776806e`) under `services/cloud-api/src/`. Product tests: 2 (`p2-123l-s5-hardening.test.ts` new, `ar-au-obs-p2-123k.test.ts` modified). Migration / schema: **0** (0019 already on `9fb79935`; `database/schema.sql` and `infra/tcp-postgres/migrate.mjs` blobs unchanged). Remainder is P2-125s6 tests/evidence plus board/merge commits.

## Closed-port fail-loud control

- Port **55941** (confirmed not listening; not 5432 / demo / 55933).
- Command: `CLOUD_DB_DRIVER=pg RG_QA_PG_ADMIN_URL=postgresql://rg_qa_p2126i:REDACTED@127.0.0.1:55941/postgres node --import tsx --test tests/acceptance/t01-standard-single-child.test.ts`
- **22:13:56 – 22:13:57 CST**, exit **1**.
- Result: `ECONNREFUSED 127.0.0.1:55941`; ℹ tests 1, pass 0, fail 0, cancelled 1. No sqljs / PGlite success path (`fallback_detected=no`).

## Official3 journeys (`run-p2091.sh`)

Product SHA `3c605184`; harness from this QA tree at the same SHA (P2-126h J2.06R/J2S.06R oracles already on `9fb79935` / `3c605184`; no oracle edits in this task). `RG_QA_PG_*` unset except `RG_QA_PG_NATIVE` and unique `RG_QA_PG_ROOT=/tmp/rg-qa-p2126i-official3`. Throwaway TCP PostgreSQL **18.4** on `127.0.0.1:55480` (port was free). `AUTH_MODE=signed-synthetic`. One fresh DB per journey. Migrations applied through **`0019_p2_123d_session_release_recovery.sql`**. `/health` persistence=pg.

| run | product SHA | harness | passed | failed | skipped | not-run | total | start – end (America/Chicago, UTC-6) | exit |
|---|---|---|---|---|---|---|---|---|---|
| official3 | `3c605184` | `3c605184` (P2-126h oracles already on tree) | **138** | **0** | **5** | **0** | 143 | 22:14:02 – 22:14:48 | 0 |

Journey window (after PG/API setup): 22:14:21–22:14:46 CST.

**`3c605184` holds 138/0/5/0.** Skipped IDs (open Chandra items, unchanged): **J1.15, J4.19, J5.10, J5.11, J8.09**. Because this run was clean, a fresh official3 control on `9fb79935` was **not rerun**. Citation baseline: P2-126h tip `038aff9440be9647f5b9a3a38c24488db4803892` / merge `9fb79935`, **138/0/5/0**, 2026-11-23 21:15:04–21:15:50 CST, harness `9890e9fa`, migrate through 0019 (`evidence/test-runs/2026-11-23-P2-126h/`).

## Canonical TCP pg 121 set

Throwaway TCP PostgreSQL 18.4 on `127.0.0.1:55940`, `RG_QA_PG_ROOT=/tmp/rg-qa-p2126i-canonical-pg`. Explicit `CLOUD_DATABASE_URL=$RG_QA_PG_ADMIN_URL node infra/tcp-postgres/migrate.mjs` first: exit 0, applied through **`0019_p2_123d_session_release_recovery.sql`**. Then `CLOUD_DB_DRIVER=pg` with `RG_QA_PG_ADMIN_URL` (CLOUD_DATABASE_URL unset for the tests), `node --import tsx --test --test-concurrency=1` on the same 11 files as P2-126g (`P2045_EVIDENCE_DIR` redirected; ports 45981/45983).

| run | product SHA | passed | failed | skipped | not-run | start – end (America/Chicago, UTC-6) | exit |
|---|---|---|---|---|---|---|---|
| canonical TCP pg 121 | `3c605184` | **121** | **0** | **0** | **0** | 22:16:03 – 22:16:16 | 0 |

Holds **121/0/0/0**. PG root removed after the run. A first migrate attempt without `CLOUD_DATABASE_URL` failed `[migrate] FAIL: cluster not running` (log kept as `logs/canonical-migrate-first-attempt-missing-CLOUD_DATABASE_URL.txt`); that cluster was torn down before the successful retry. p2048b default-path churn under `evidence/test-runs/2026-10-09-p2-054/logs/p2048b-api-results-pg.jsonl` was copied into `canonical-pg/p2048b/` and the tracked historical path was restored with `git checkout --`.

## Inodes / disk (pre-check and after legs)

- After removing only `node_modules` from completed `/workspace/rideguard-wt-qa-p2126h` (git evidence kept): 40G used / ~88G avail, `IUsed=1554657 IFree=493343` (76%), recorded 22:12:51 CST.
- After this worktree `npm ci` and the official3/canonical legs, at demo-after 22:16:59 CST: 42G used, 86G avail, 33%; `IUsed=1676349 IFree=371651` (82%).
- This worktree's `node_modules` is removed after the final local commit (see handoff).

## Hygiene

Demo PIDs recorded read-only before (22:13:16 CST) and after (22:16:59 CST). Demo ports 5432/4000/3002/3003/5173 (and 4100/3004) were free both times and were never touched. Other-agent postgres appeared during the window on `127.0.0.1:55933` (pid 586593, `/tmp/pg-p2123m`, absent at demo-before) and was left unchanged. Our throwaway ports 55480/4185/3185/55940/55941 were free after teardown; `/tmp/rg-qa-p2126i*` and official3 scratch worktrees removed. Secret scan with live-password positive control: canary caught in scratch, scratch deleted, pass 2 had 0 live passwords (already-redacted URL count in `logs/secret-scan.txt`). Logs are `.txt`. Historical `p2-045` / `p2-054` paths and `next-env.d.ts` / `package.json` were left clean (p2048b churn reverted as above). Disk matches `git ls-files` at the evidence commit.
