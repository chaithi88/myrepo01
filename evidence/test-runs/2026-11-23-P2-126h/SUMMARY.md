# P2-126h official3 oracle alignment — SUMMARY

Written 2026-11-23, America/Chicago (CST, UTC-6).
Worktree `/workspace/rideguard-wt-qa-p2126h`, branch `task/P2-126h-qa` from local main `7be6c7ba34f7431b284d3556772021c1754b4437`.
QA oracle commit `9890e9fa0634752c3ed151b6f22ecb3245cdc224`. QA paths only. No product edits. Local commits, no push.

SHA / contract / runtime verification: `diff/PRODUCT-DIFF.md` (checked in `/workspace/rideguard`, not taken from Coordinator claims).

## SHA and diff findings

- `7be6c7ba` is current `main`. `c15fe1a6`, `ecca0663`, `6de37649`, and `903e70e3` all resolve and are ancestors of `7be6c7ba`.
- **ADR-013** (`docs/architecture/DECISIONS.md:181`): 409 `STALE_AUTHORIZATION` on `recordDriverVerification` when a sent `authorizationRevision` is not the matched delegate grant's current `authorization_revision`; nothing written; checked last after `AUTHORIZATION_INVALID`.
- **`ecca0663`** is the P2-120f merge that added that ADR row and the OpenAPI `recordDriverVerification` contract (same 409 / nothing written).
- **`903e70e3..7be6c7ba`:** 149 files, +15254/−356, all `docs/delivery/tasks.csv` + P2-126g evidence/handoff. Blob compare of every non-test file under `apps/`, `packages/`, `services/`, `infra/`, and `database/`: **0 added, removed, or changed**. Runtime-identical to `903e70e3`.

## J2.06R / J2S.06R oracle update

Shared `delegateFlow` step in `tests/e2e-journeys/p2-091/journeys/j2-delegate-enhanced.ts` (covers both prefixes). Documented in `tests/e2e-journeys/p2-091/README.md`.

After the delegate commit, the step still POSTs `/v1/visits/{visitId}/driver-verifications` with `authorizationRevision = (authRev ?? 1) + 97`, then now asserts:

- HTTP **409** with code **`STALE_AUTHORIZATION`**
- **0 new `driver_verification` rows** (`SELECT * FROM driver_verification WHERE visit_id = ? ORDER BY id` before vs after; count and row snapshot)
- **`student_dismissal` row unchanged** (`SELECT * FROM student_dismissal WHERE id = ?` before vs after; all fields including state / version / timestamps)
- Reads only (refuse-only; no fixture mutation)

Supersedes the prior TASK-P2-101 NF-10 expectation of 201 on the write and a later handoff naming that row returning 403 `DRIVER_VERIFICATION_REQUIRED`. Downstream J2 / J2S steps (`.07`–`.12`, plus J2S.07b/07c) were not weakened.

## Closed-port fail-loud control

- Port **55931** (confirmed not listening; not 55921).
- Command: `CLOUD_DB_DRIVER=pg RG_QA_PG_ADMIN_URL=postgresql://rg_qa_p2126h:REDACTED@127.0.0.1:55931/postgres node --import tsx --test tests/acceptance/t01-standard-single-child.test.ts`
- **21:13:27 – 21:13:28 CST**, exit **1**.
- Result: `ECONNREFUSED 127.0.0.1:55931`; ℹ tests 1, pass 0, fail 0, cancelled 1. No sqljs / PGlite success path.

## Official3 journeys (`run-p2091.sh`)

Product SHA `7be6c7ba`; harness from this QA tree at `9890e9fa` (updated J2.06R/J2S.06R oracles; all other oracles unmodified). `RG_QA_PG_*` unset except `RG_QA_PG_NATIVE` and unique `RG_QA_PG_ROOT=/tmp/rg-qa-p2126h-official3`. Throwaway TCP PostgreSQL **18.4** on `127.0.0.1:55480`. `AUTH_MODE=signed-synthetic`. One fresh DB per journey. Migrations applied through **`0019_p2_123d_session_release_recovery.sql`**. `/health` persistence=pg.

A first invoke at 21:13:39–21:13:40 CST exited 2: inode exhaustion (`df -i` 6792 free) during `git worktree add --detach 7be6c7ba` ("No space left on device"; bytes were not exhausted). After removing `node_modules` only from completed prior QA worktrees `p2126`, `p2126d`, `p2126e`, `p2126f`, `p2126g` (git evidence kept; `/workspace/rideguard`, `p2126h`, other agents, and :55921 untouched), official3 was rerun. First-attempt log: `logs/official3-setup-fail-inodes/`.

| run | product SHA | harness | passed | failed | skipped | not-run | total | start – end (America/Chicago, UTC-6) | exit |
|---|---|---|---|---|---|---|---|---|---|
| official3 (rerun after inode recovery) | `7be6c7ba` | `9890e9fa` | **138** | **0** | **5** | **0** | 143 | 21:15:04 – 21:15:50 | 0 |

Journey window (after PG/API setup): 21:15:25–21:15:48 CST.

**HEAD holds 138/0/5/0.** J2.06R and J2S.06R passed. Previously not-run downstream steps all passed: J2.07–J2.12 and J2S.07, J2S.07b, J2S.07c, J2S.08–J2S.12 (14). Skipped IDs (open Chandra items, unchanged): **J1.15, J4.19, J5.10, J5.11, J8.09**.

## Canonical TCP pg 121 — not-run

`903e70e3..7be6c7ba` has **0 runtime changes** (blob-identical). Canonical 121 was not rerun. Citation: P2-126g tip `1c8e7b3a26aac4baf1a2c3f85856e338c2a82cee` on runtime-identical `903e70e3`, **121/0/0/0**, 2026-11-23 21:05:24–21:05:36 CST, TCP PostgreSQL 18.4 `:55910`, migrate through `0019` (`evidence/test-runs/2026-11-20-P2-126g/` is dated 2026-11-23 under `2026-11-23-P2-126g/`).

## Hygiene

Demo PIDs recorded read-only before (21:12:26 CST) and after (21:16:10 CST). Demo ports 5432/4000/3002/3003/5173 (and 4100/3004) were free both times and were never touched. Other-agent postgres on `127.0.0.1:55921` (pid 512089, `/tmp/pg-p2123l`, already present at start) was left unchanged. Our throwaway ports 55480/4185/3185/55931 were free after teardown; `/tmp/rg-qa-p2126h*` and scratch worktrees removed. Secret scan with live-password positive control: canary caught in scratch, scratch deleted, pass 2 had 0 live passwords (32 already-redacted URLs). Logs are `.txt`. No next-env / p2048b / old p2-045 / p2-054 churn. Disk matches `git ls-files` at the evidence commit.
