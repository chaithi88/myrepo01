# P2-109f — code-only demo restart to ff0554ab (Coordinator GO 6:17 PM CT, 2026-10-30; gates QA P2-108i PASS, Security P2-118s GO)

All times CDT (America/Chicago). Local only, no push. PG 38233 not restarted; no migrate/seed/reset; no journey writes on live.

## Step 0 — disk
- before (18:17): `/` 128G, 38G used, 90G avail (30%); inodes 1,421,880 used / 609,736 free (70%) — `pre/df-before.txt`.
  Headroom > 150k, so **no existing node_modules removed** (`pre/cleanup.log`).
- Throwaway binaries: the live PG 38233 runs `/workspace/rideguard-wt-devops-p2089/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native/bin/postgres`
  (untouched). The :55432 throwaway used p2109's infra/tcp-postgres binaries, which were **already gone** (removed by someone else between 17:31 and 18:17).
  For cv I installed the same embedded-postgres 18.4.0-beta.17 into this docs worktree (`pre/12-throwaway-pg-binaries-npmci.log`) and removed it after cv
  (1,272 inodes, 61M; logged).
- after (18:21): 40G used, 89G avail (31%); inodes 1,485,156 used / 546,460 free (74%) — `post/df-after.txt` (new serve npm ci ≈ 62k inodes).

## Step 1 — diff check f5a52e12..ff0554ab (`pre/diff-f5a52e12-ff0554ab-*.txt`)
925 files. Runtime source changed only under **apps/rcc** (oakridge.ts, BatchCard.tsx, useLiveWorkspace.ts, serverCodes.ts + tests). Other non-evidence
changes are docs/tests only: infra/DEMO_REFRESH_RUNBOOK.md (P2-109e merge), packages/contracts (openapi.yaml doc text, fixtures, validate-schemas.mjs; not
imported at runtime), services/cloud-api/test, tests/acceptance. services/cloud-api/src, services/edge, packages/domain, teacher/parent/delegate, package.json and
package-lock.json: unchanged. **No migrations, database/ or seed files** (the only "migrate" names are evidence logs).
Backups `/workspace/rideguard-backups/2026-10-30-p2-109f-restart/` SHA256SUMS: cloud `b363a1f2…c000`, edge `007f7e99…a9c1`; sha256sum -c OK;
pg_restore --list rc 0 (cloud 49 / edge 47 TABLE DATA). Baseline `run/base-*`.

## Step 2 — release inventory 2026-09-25 (read-only)
`pre/release-inventory-before.txt` (18:18) = P2-109e after = `post/release-inventory-after-restart.txt` = `post/release-inventory-final.txt` (18:21): **identical**.
No committed reservations, no released dismissals, no open reservations; Jordan …221 ready_for_pickup v1.

## Step 3/4 — restart + verify (PASS 18:19)
Serve `/workspace/rideguard-wt-devops-p2109f-serve` @ ff0554ab (detached, clean; next-env.d.ts reverted; no AGENTS.md/CLAUDE.md).
New PIDs: cloud 440128 (:4000), edge 440274 (:4100), RCC 440227 (:5173), Teacher 440303 (:3002), Parent 440305 (:3003), delegate 440304 (:3004), all 127.0.0.1.
Old p2109e-serve PIDs 376548/376735/376690/376762/376774/376761 dead (26-pid trees, cwd-checked); p2109e-serve worktree kept.
Health 6/6 200, actuation false (edge actuationEnabled false, simulationMode true), demo helpers unset, /v1/me 200 ×7, pages 200, Jordan ready_for_pickup v1,
0 row deltas + schema unchanged (re-checked 18:21: `post/final-*`).

## Step 5 — journeys: verified on an identical post-restart copy, not live (`cv/cutover-run/`)
Copy p2109_cv_20261030182015_cloud (:55432), API ff0554ab on :4910. k, k-dv, k-release, k-handoff, v, g, h, i, j, l **PASS**; s2 **PASS**: second same-date
session commit → **409 ALREADY_CONSUMED** "This student already has a release on this school date"; Enhanced S2 handoff 403 AUTHORIZATION_INVALID; Standard
S3 handoff sub-check **SKIP** (not reachable via normal API: CLASSROOM_DENIED at acknowledge-staging, no staff_classroom_assignment in demo data).
Attempt 1 (`cv/cutover-run-attempt1-no-throwaway-binaries/`) stopped before any copy write (missing pg_ctl).
RCC check: **code PASS** (`serverCodes.ts:64` copy, `NON_CONFLICT_409`, `BatchCard.tsx` advanceBlocked → "Advance handoff (sim)" disabled, tooltip = refusal);
**copy-API-response PASS**: the copy's actual 409 body run through the ff0554ab RCC functions gives
`ALREADY_CONSUMED: Already released today. This student already has a release on this school date. (This student already has a release on this school date)`,
isAlreadyConsumedBlock=true (`post/rcc-already-consumed-check.{mts,out}`). Caveat: that 409 came from commit (Teacher route); RCC calls handoff/confirm, whose
409 has the same code and message (studentDateRelease.ts) but was not reachable on the copy. RCC browser UI: **SKIP** (covered by QA P2-108i).
:4910 and :55432 stopped. Tokens only in 0600 files under `/workspace/rideguard-rehearsal/p2109f-secrets*` (leak scan 0).

## Step 6 — docs
`DEMO_SCRIPT.md` (ff0554ab: generic-error caveat replaced with the RCC "Already released today" text + Advance disabled; "no second session" rule kept) and
`infra/DEMO_REFRESH_RUNBOOK.md` §7b (RCC sentence in the warning + P2-109f block; earlier blocks kept).
