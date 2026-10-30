# P2-109e — code-only demo restart to f5a52e12 (Coordinator GO 5:22 PM CT, 2026-10-30)

All times CDT (America/Chicago). Local only, no push. PG 38233 not restarted; no migrate/seed/reset; no journey writes on live.

## Step 0 — disk
- before (17:22): `/` 128G, 43G used, 85G avail (34%); inodes 1,672,972 / 2,031,616 used (83%), 358,644 free — `pre/df-before.txt`
- removed (17:23, `pre/cleanup.log`): node_modules of idle worktree **p2109b** only (root 35,494 inodes/866M; services/cloud-api 437/3.7M;
  apps/rcc 19/3.0M; apps/parent-mobile 7,142/100M). NOT touched: p2089 (live PG binary), p2109 (throwaway :55432 binaries), p2109c-serve, PG data dir, backups.
- after cleanup (17:23): 44G used, inodes 83% (349,856 free; other agents writing)
- after P2-109e (17:31): 46G used, 82G avail (36%); inodes 1,796,588 used (**89%**, 235,028 free) — `post/df-after.txt`. Includes the new serve npm ci (~35.5k inodes) and other agents' activity.

## Step 1 — diff check e87e7be9..f5a52e12 and backups
- 457 files, 21 outside evidence/; **no migrations, no database/, no seed** — `pre/diff-e87e7be9-f5a52e12.txt`
- backups `/workspace/rideguard-backups/2026-10-30-p2-109e-restart/` (SHA256SUMS: cloud `cbfeff30…3b92`, edge `29eb74e6…e971`);
  `sha256sum -c` OK; `pg_restore --list` rc 0 (cloud 49 / edge 47 TABLE DATA). Baseline counts/schema `run/base-*`.

## Step 2/6 — release inventory, school date 2026-09-25 (read-only)
`pre/release-inventory-before.txt` (17:24) and `post/release-inventory-after.txt` (17:30): **identical** (`post/release-inventory-diff.txt` empty).
Sessions bbbb…201 (2026-09-25, active, ENHANCED) and 54860825 (2026-10-09, closed). No committed reservations, no released dismissals,
no open reservations. Jordan …221 ready_for_pickup v1 (visit …211); Riley in 54860825 held v2. No scripted student is blocked.

## Step 3/4 — restart and verify (PASS 17:25 / 17:26)
Serve `/workspace/rideguard-wt-devops-p2109e-serve` @ f5a52e12 (detached, clean). New PIDs: cloud 376548 (:4000), edge 376735 (:4100),
RCC 376690 (:5173), Teacher 376762 (:3002), Parent 376774 (:3003), delegate 376761 (:3004); all bind 127.0.0.1. Old p2109c-serve PIDs
287995/288147/288100/288173/288174/288172 dead; worktree kept. Health 6/6 200, actuation false, /v1/me 200 ×7, pages 200, Jordan …221 ready_for_pickup v1,
0 row deltas, schema unchanged. Re-checked at 17:31 after the cv runs: `post/final-check.txt`, `post/final-deltas.txt`.

## Step 5 — journeys: verified on an identical post-restart copy, not live
Final run `cv/cutover-run/` (dump `rideguard_cloud-postrestart-20261030172946.dump`, copy p2109_cv_20261030172946_cloud on :55432, API f5a52e12 on :4910):
k, k-dv, k-release, k-handoff, v, g, h, i, j, l **PASS**. s2 (copy only) **PASS with one sub-check SKIP**:
- S2 (ENHANCED, 2026-09-25) created+started via normal API; **commit → 409 ALREADY_CONSUMED "This student already has a release on this school date"**
- S2 handoff → 403 AUTHORIZATION_INVALID (Enhanced guard precedes; no commit in S2)
- S3 (STANDARD) handoff 409 sub-check **SKIP — not feasible with normal API calls**: the new dismissal reaches `staging_requested` (batch create/lock/stage),
  but `acknowledge-staging` is 403 CLASSROOM_DENIED because the demo data has 0 `staff_classroom_assignment` rows (only db/seed.ts inserts them); actual handoff 403 NOT_READY
- Jordan still exactly one release / one committed reservation on 2026-09-25
Earlier attempts kept: `cv/cutover-run-attempt1-s2-not-ready/`, `cv/cutover-run-attempt2-classroom-denied/` (arrangement A PASS in both).
:4910 and :55432 stopped after each run. claim/opaque tokens only in 0600 files under `/workspace/rideguard-rehearsal/p2109e-secrets*` (leak scan of evidence: 0).

## Step 7 — docs
`DEMO_SCRIPT.md` (f5a52e12; NF-18 warning replaced by the fixed behaviour, "no second session" rule kept) and `infra/DEMO_REFRESH_RUNBOOK.md` §7b
(warning reworded + P2-109e block; rev4/P2-109b/P2-109c blocks kept). Note: main has P2-118r (RCC ALREADY_CONSUMED mapping, 82e6c57a) after
f5a52e12; the live demo deliberately serves f5a52e12 exactly, so that RCC mapping is not live.
