# TASK-P2-126h-qa QA handoff

Local branch `task/P2-126h-qa` in worktree `/workspace/rideguard-wt-qa-p2126h`, branched from local main `7be6c7ba34f7431b284d3556772021c1754b4437` (board: P2-126g merged; assign P2-126h oracle alignment, 2026-11-23 21:09:15 -0600). Written 2026-11-23, America/Chicago (CST, UTC-6). QA paths only, local commits, no push, no product changes.

Oracle commit: `9890e9fa0634752c3ed151b6f22ecb3245cdc224` (J2.06R/J2S.06R + README; 2026-11-23 21:13:01 -0600).
Main evidence: `evidence/test-runs/2026-11-23-P2-126h/`. Diff proof: `diff/PRODUCT-DIFF.md`.

## Verification (not assumed)

- SHAs `7be6c7ba`, `c15fe1a6`, `ecca0663`, `6de37649`, `903e70e3` all resolve in `/workspace/rideguard`. The last four are ancestors of `7be6c7ba`. `7be6c7ba` is `main`.
- **ADR-013** at `docs/architecture/DECISIONS.md:181`: 409 `STALE_AUTHORIZATION` on `recordDriverVerification` when the sent revision is not the matched delegate grant's current `authorization_revision`; nothing written; last after `AUTHORIZATION_INVALID`.
- **`ecca0663`** (P2-120f merge, 2026-11-12 18:54:03 -0600) added that ADR row and OpenAPI `recordDriverVerification` / `authorizationRevision` / `STALE_AUTHORIZATION` ("Authorization revision mismatch"; nothing written).
- **`git diff --stat 903e70e3..7be6c7ba`:** 149 files, +15254/−356 (`docs/delivery/tasks.csv` + P2-126g evidence). Blob compare of all non-test files under `apps/`, `packages/`, `services/`, `infra/`, `database/`: **identical**. Runtime-identical to `903e70e3`.

## Oracle change (refuse-only)

`tests/e2e-journeys/p2-091/journeys/j2-delegate-enhanced.ts` `delegateFlow` `.06R` (J2 and J2S) and `tests/e2e-journeys/p2-091/README.md`:

- Assert `POST /v1/visits/{visitId}/driver-verifications` with wrong `authorizationRevision` returns **409 `STALE_AUTHORIZATION`**.
- Assert **0 new `driver_verification` rows** (exact before/after `SELECT * … ORDER BY id` count and snapshot).
- Assert the **`student_dismissal` row is unchanged** (exact before/after `SELECT *` including state, version, and timestamps).
- DB access is read-only. Downstream J2 / J2S assertions (`.07`–`.12`, J2S.07b/07c) were not weakened. The superseded 201-then-403 `DRIVER_VERIFICATION_REQUIRED` handoff expectation is documented in the README.

## Counts (passed / failed / skipped / not-run)

Times are America/Chicago (CST, UTC-6). Official3 windows are wrapper `step-meta` times.

| suite | SHA | passed | failed | skipped | not-run | start – end | exit |
|---|---|---|---|---|---|---|---|
| official3 journeys | `7be6c7ba` + harness `9890e9fa` | **138** | **0** | **5** | **0** | 21:15:04 – 21:15:50 | 0 |
| closed-port control (:55931) | `9890e9fa` | 0 | 0 (cancelled 1; ECONNREFUSED; no fallback) | 0 | 0 | 21:13:27 – 21:13:28 | 1 |
| canonical TCP pg 121 | — | — | — | — | **not-run** | — | — |

Canonical 121 **not-run**: 0 runtime changes in `903e70e3..7be6c7ba`. Citation: P2-126g tip `1c8e7b3a` on runtime-identical `903e70e3`, **121/0/0/0**, 2026-11-23 21:05:24–21:05:36 CST, migrate through 0019 (`evidence/test-runs/2026-11-23-P2-126g/`).

Official3: TCP PostgreSQL **18.4** `:55480`, `CLOUD_DB_DRIVER=pg`, migrations through **`0019_p2_123d_session_release_recovery.sql`**. First setup attempt 21:13:39 CST exit 2 (inode exhaustion) is in `logs/official3-setup-fail-inodes/`; the table row is the successful rerun.

Skipped IDs: **J1.15, J4.19, J5.10, J5.11, J8.09**. J2.06R, J2S.06R, and all 14 previously not-run J2/J2S steps passed. **HEAD holds 138/0/5/0.**

## Hygiene

QA paths only (`tests/e2e-journeys/p2-091/journeys/j2-delegate-enhanced.ts`, `tests/e2e-journeys/p2-091/README.md`, `evidence/test-runs/2026-11-23-P2-126h/`, `evidence/handoffs/TASK-P2-126h-qa.md`). Local commits, no push, no merge to main, no history rewrite, no product changes. Demo PIDs read-only before (21:12:26 CST) and after (21:16:10 CST); demo ports never touched (free both times). Other-agent postgres `:55921` pid 512089 left unchanged. Secret scan with a live-password positive control: scratch canary detected, then removed; pass 2 found 0 live passwords. Logs are `.txt`. Throwaway PG and scratch worktrees removed. Disk matches `git ls-files` at the evidence commit. `git diff --name-only 7be6c7ba..HEAD` is QA paths only.
