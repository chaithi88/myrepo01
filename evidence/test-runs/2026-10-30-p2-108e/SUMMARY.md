# P2-108e — QA targeted delta on main efce4fd (66775d3 + Backend P2-111 / NF-17)

- **Branch:** `task/P2-108e-delta` (worktree `/workspace/rideguard-wt-qa-p2108q`), created from `efce4fd` with `git checkout -b`. No merge, no history rewrite; local commits only.
- **Git verify:** `efce4fd` contains `7129761` (Coordinator merge of P2-108d, which contains my `b7a6a43`) and `66775d3` (`setup/git-verify.txt`).
- **Product delta 66775d3..efce4fd:** `authorizationProtocolService.ts` +21 (validateQrPresentation student↔visit binding), plus the P2-004 fixture and a new P2-111 test.
- **Setup:** `package-lock.json` unchanged → `npm ci` skipped. Prebuilds domain / api-client / device-adapters / ui / cloud-api all rc=0, 14:47:17–14:47:23 CT (`setup/builds.txt`).
- **Environment:** AUTH_MODE=signed-synthetic. Synthetic data only. QA ports only (API 4185, parent 3186, teacher 3185, delegate 3187, RCC 5185, PG 55580 / 55480). Real TCP PostgreSQL 18.4 via `throwaway-pg.sh` + `infra/tcp-postgres/migrate.mjs`, fresh DB per item, fail-loud (`/health persistence=pg` asserted), no fallback.
- **Product code:** none changed. QA test edits are limited to `tests/` (see item 4 and item 7).

## Results (all on efce4fd product code)

Statuses are passed / failed / skipped / not-run. Times are CT (America/Chicago).

| # | Item | DB | Passed | Failed | Skipped | Not-run | Time (CT) | Evidence |
|---|---|---|---|---|---|---|---|---|
| 1 | Delegate journey over HTTP (create → replay → claim → QR validate → Teacher verify → handoff → physical); `tests/acceptance/p2-108d/delegation-replay-journey.test.ts` | pg | 10 | 0 | 0 | 0 | 14:47:37–14:47:39 | `item1-journey/` |
| 2 | **New** black box `tests/acceptance/p2-108e/qr-validate-wrong-visit.test.ts` (NF-17) | pg | 6 | 0 | 0 | 0 | 14:49:28–14:49:31 | `item2-wrong-visit/` |
| 2-NC | Negative control: same test vs API built from **66775d3** (pre-P2-111) | pg | 2 | **4** (expected) | 0 | 0 | 14:49:41–14:49:43 | `item2-wrong-visit/negative-control-66775d3/` |
| 3 | `run-p2091.sh efce4fd "J2,J2S,J3,J4"` | pg (55480) | 58 (J2 13, J2S 17, J3 10, J4 18) | 0 | 1 (J4.19 OPEN-RETAIN-HELD, unchanged) | 0 | 14:50:04–14:50:34 | `item3-journeys/` |
| 4 | Canonical acceptance, attempt 1 (pre fixture fix) | pg / sqljs | 120 / 127 | **1 / 1** | 0 | 0 | 14:52:08–14:52:20 | `item4-acceptance/attempt1-before-fixture-fix/` |
| 4 | Canonical acceptance, attempt 2 (**official**; QA fixture fix e52e97c) | pg / sqljs | **121 / 128** | 0 | 0 | 0 | 14:53:10–14:53:23 | `item4-acceptance/` |
| 5 | P2-014 guardian isolation | sqljs / PGlite / pg | 15 / 15 / 15 | 0 | 0 | 0 | 14:51:28–14:51:33 | `item5-p2014-p2088q-r1r2/P2014-*.txt` |
| 5 | p2-088q guardian-reserve-commit | sqljs / PGlite / pg | 11 / 11 / 11 | 0 | 0 | 0 | 14:51:33–14:52:06 | `…/P2088Q-*.txt` |
| 5 | handoff-r1-r2 (p2-085) | sqljs / PGlite / pg | 7 / 7 / 7 | 0 | 0 | 0 | 14:51:34–14:52:08 | `…/P2085-*.txt` |
| 6 | p2-035 delegate journey, browser (Playwright) | sqljs / PGlite / pg | 3 / 3 / 3 | 0 | 0 | 0 | 14:53:48–14:56:14 | `item6-p2035/` |
| 7 | parent-replay-browser, F1-corrected (Chrome, DISPLAY=:12, 3186 → 4185) | pg | 14 | 0 | 0 | 0 (0 findings) | 14:57:10–14:57:15 | `item7-browser/` |

Exact commands are in each item's `times.txt`. pg URLs and passwords are masked.

## Item 2 oracle (stated behaviour: specs/18 §validate plus the P2-108e brief)

**Fixture:** built entirely through the public API.
- A = Riley.
- The pass comes from an Avery delegation: create → approve-access → presentation.
- W1 = the seeded Jordan-only visit.
- W2 = a new Bob-only visit (`POST /v1/visits`).
- VR = a new Riley visit.

**Tests:**
- **E2 / E3 (W1, W2):**
  - Expects 200 `valid:false`, `reasonCode WRONG_SCOPE`, not consumed.
  - Before/after snapshots must be equal: visit_party (total, per visit, per student, per delegation), audit_event (total, and scoped to visit / student / delegation), release_reservation, outbox_event, visit state and version (DB and the RCC API), visit_student rows, delegation state / revision / version, and qr_presentation count.
- **E4:** the refusal echoes neither the student id nor the delegation id.
- **E5:** the same pass validates `valid:true`, not consumed, on VR afterwards. This is also a positive control: the visit_party and audit counters do move on success.
- **E6:** W1 is still refused with nothing written after a success, and VR is still valid.

**Negative control (66775d3 API):**
- E2, E3 and E6 fail: valid:true, and one visit_party row plus one audit row is written per wrong-visit validate.
- E4 fails: the response echoes Riley's id.
- So the oracle detects NF-17.

## Deltas vs P2-108d (66775d3)

- **Item 4 attempt 1:** pg 120/1 and sqljs 127/1. The failing test was `tests/acceptance/parent-enhanced/priority-negatives.test.ts`, AB-PD-10.
  - The **QA fixture** validated a Riley pass on the default visit, which is seeded Jordan-only. Since P2-111 that is correctly refused with WRONG_SCOPE.
  - This is the same fixture pattern Backend fixed in P2-004 (5dea21e).
  - Fix (QA path only, assertions unchanged): validate on a Riley visit using the file's own `prepareEnhancedVisitBinding`.
  - Post-fix result: 121 / 128, the same totals as P2-108d.
  - Owner: RG QA. Repro is in `item4-acceptance/attempt1-before-fixture-fix/NOTE.txt`.
- **Item 7:** B2.h and B2.i now assert the actual copy, per the Coordinator's F1 ruling: the inline note says "not shown again" and the banner says "issued only once". The run is 14 passed / 0 failed / 0 findings; P2-108d was 13 passed + 1 finding.
- Every other count is unchanged from P2-108d / P2-108: J2/J2S 30, J3/J4 28+1 skipped, P2-014 15×3, p2-088q 11×3, r1-r2 7×3, p2-035 3/3×3.

## Harness incidents (QA, not product)

- **14:50 CT, item 3:** `run-p2091.sh` inherited my exported `RG_QA_PG_ROOT`. Its teardown removed my 55580 cluster dir, orphaning postmaster 175453.
  - I stopped it with SIGINT and restarted a fresh PG with a new ROOT.
  - No results were affected: items 1–2 were done and their DBs dropped, and the journeys used their own 55480 PG.
  - See `item3-journeys/NOTE-pg-root-collision.txt`.
- **Scan limitation:** the 55480 runner PG password could not be pattern-scanned before its own teardown, because `run-p2091.sh` stops its PG itself. Its evidence passed the standard scan, which covers DSNs with a password.

## Pre-teardown scan, teardown, checks

- **PG-password scan (`scan-before-teardown/`):** ran at 14:57:43 CT with `/tmp/rg-qa-p2108e-pg2/pw` present (33 bytes, mode 600) and the throwaway-pg-password pattern active. Results:
  - evidence dir: CLEAN
  - `tests/acceptance/p2-108e`: CLEAN
  - positive control (the live password in a mktemp repo): HITS (detected)
- **Teardown (`teardown.txt`, 14:57:52 CT):**
  - The PG was stopped and removed.
  - The scratch 66775d3 worktree and the p2091 worktree were removed.
  - `infra/pglite/data` symlink is gone.
  - Ports 55580, 55480, 4185, 3185, 3186, 3187 and 5185 are free.
- **Churn:** `next-env.d.ts` and the 2026-10-09 p2-045 / p2-054 evidence churn were reverted. Untracked AGENTS.md and CLAUDE.md were left alone.
- **Redaction:** redact pass over items 1, 2, 3 and 6 made 0 rewrites, because capture-time redaction is already in place. Screenshots were DOM-redacted (`/d/<redacted>`).

## Demo processes

**Before (14:47:26 CT):** 5432=38233, 4000=40516, 5173=40465, 3002=40548, 3003=40558.

**After (14:57:53 CT):** 5432=38233, 4000=178367, 5173=178468, 3002=178549, 3003=178550.

- The new processes 4000, 5173, 3002 and 3003 all started at **14:48:02–14:48:03 CT**, with cwd `/workspace/rideguard-wt-devops-p2109/…`. That matches DevOps P2-109 `cutover-run` (`evidence/test-runs/2026-10-30-p2-109-cutover-prep/cutover-run/step-*.log`).
- So this was a DevOps cutover restart, **not QA**. QA never started, stopped or signalled a demo port.
- 5432 (38233) is unchanged.
- The runner's own check at 14:50:04 and 14:50:34 CT saw the new PIDs unchanged throughout item 3.
- `demo-pids-before.txt` and `demo-pids-after.txt` record both sets.
