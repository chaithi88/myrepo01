# TASK-P2-126e-qa QA handoff

Local branch `task/P2-126e-qa` in worktree `/workspace/rideguard-wt-qa-p2126e`, branched from local main `4d8f2628e25e168865d0200d477df6fdcbc10b80` (Merge P2-126d). Written 2026-11-20, America/Chicago (UTC-6). QA paths only, local commits, no push, no product changes.

Main evidence: `evidence/test-runs/2026-11-20-P2-126e/`. Classification: `01-classification.txt`. Bisect log: `bisect/bisect-log.txt`.

P2-123h remains paused (no QA worktree was created; note at `/workspace/rideguard-coord/P2-123h-QA-PAUSED-2026-11-20.md`). Resume only when asked.

## Bisect

Last official journeys 138/0/5/0: product `1db6e61f5b77ec9e59fb00044ec397bf0c068eea` (P2-108, `evidence/test-runs/2026-10-30-p2-108/SUMMARY.md`). `25eea934` (P2-108i / P2-118r2) is an RCC campaign, not that full journeys run. Range `1db6e61f..e07165b2` is 391 commits.

git bisect in dedicated worktree `/workspace/rideguard-wt-qa-p2126e-bisect` (no history rewrite). Each step: current harness from this QA tree, `run-p2091.sh`, inherited `RG_QA_PG_*` unset except `RG_QA_PG_NATIVE` + unique `RG_QA_PG_ROOT` under `/tmp/rg-qa-p2126e-bisect-*`, throwaway TCP PG `127.0.0.1:55480` (never 5432 / demo / 55410).

Endpoints (current failing harness, targeted J1):

| label | SHA | J1.06 | totals | start / end (America/Chicago, UTC-6) |
|---|---|---|---|---|
| good | `1db6e61f` | passed | 16/0/1/0 | 02:58:29 – 02:58:49 |
| bad | `e07165b2` | failed 422 DRIVER_PERSON_MISMATCH | 7/1/1/8 | 02:58:52 – 02:59:13 |

Midpoints (J1.06):

| step | SHA | subject | result | CT start |
|---|---|---|---|---|
| 1 | `d30e6713` | Merge QA P2-108g | good (passed) | 02:59:30 |
| 2 | `ac1ed953` | P2-124 evidence: P2-120b follow-up | good (passed) | 02:59:49 |
| 3 | `12a9066d` | P2-126b preserve as-is failures | bad (failed) | 03:00:09 |
| 4 | `45a5137a` | P2-123c E-line controls | bad (failed) | 03:00:29 |
| 5 | `4356ce40` | P2-123a latest-main verification | good (passed) | 03:00:50 |
| 6 | `0c01df3d` | P2-123b canonical recorded identity | bad (failed) | 03:01:11 |
| 7 | `3c0772df` | P2-123b repro-first | good (passed) | 03:01:30 |
| 8 | `28ff3efe` | P2-123b repro: nested reserve route | good (passed) | 03:01:52 |

**First bad commit for J1.06, J1B.08, J5.04, J5R.04, and J2B.06:** `0c01df3d594ef855c6ac921113e14cfd16b4b88d` — *P2-123b: resolve canonical recorded guardian/delegate identity, atomic verification+audit under party locks, person-bound handoff and replay* (RG Coordinator `<rg-coordinator@localhost>`, 2026-11-07 15:49:13 -0600). Parent / last good: `28ff3efe98b6cf4cf6d77753df7879968dc22018`. Confirmation (journeys J5,J5R,J1B,J2B): `0c01df3d` 20/4/2/14 (all four target steps failed, 03:02:57–03:03:51); `28ff3efe` 38/0/2/0 (all four passed, 03:03:58–03:04:32).

Owned paths in the introducing commit: `services/cloud-api/src/services/pickupPersonBinding.ts` (`assertDriverPersonBound` / `DRIVER_PERSON_MISMATCH`), wired from `verificationService.ts`, `register.ts`, `dismissalService.ts`. Merge: `fdfb54fc`.

## Classification (PF-2)

Verbatim from `/workspace/rideguard-coord/CHANDRA_DECISIONS_2026-11-07.md` item 5:

> PF-2 Enhanced prerequisites: valid recorded pickup-person identity + applicable authorized-driver record. Guardian pickup -> bound to guardian. Delegated pickup -> bound to actual delegate + valid delegation. Guardian need NOT be present for legit delegate pickup; never use guardian identity as delegate identity. If "walk-up guardian ID" means something else -> clarify contract first.

Guardian-on-foot and person-specific authorized_driver are still pending Chandra; none of these five failures hinge on those open items (so none are class (c)).

### J1.06, J1B.08, J5.04, J5R.04 — class (a)

The fixture drove with a person who is not the recorded party. After guardian arrival/commit of Avery (`33333333-3333-4333-8333-333333333306`, `visitParty.guardianUserId` / `delegationId: null`, `partyType: guardian`), verify posted `p2091-synthetic-driver` (J1.06 / J5.04 / J5R.04) or `p2091-j1b-driver` (J1B.08) and the product returned 422 `DRIVER_PERSON_MISMATCH` ("driverPersonId must match the recorded pickup person on this visit"). PF-2 requires the verification to be bound to the guardian. QA-path fix only (oracles still expect 201): pass `ACT.avery` into `verify()` in `tests/e2e-journeys/p2-091/journeys/j1-guardian-enhanced.ts`, `j1b-teacher-ui.ts`, and `j5-restriction.ts` (shared setup for J5/J5R). Default `verify()` person left unchanged.

### J2B.06 — class (a), fixture is not QA-owned; no product change

UI timeout (15s) waiting for button `/^Driver verified$/` after clicking "Record driver verification". Console: 422 Unprocessable Entity. No `J2B-06-driver-verified` screenshot. `apps/teacher-web/src/components/EnhancedVerifierPanel.tsx` `runRecordDriverVerification` hardcodes `driverPersonId: 'delegate-pat-synthetic'` (since `5b6c0a6b`, feat teacher-web Enhanced verifier panel, author RG Teacher, 2026-09-17). After `0c01df3d` the API requires the recorded pickup person; for a committed delegate that is the `delegation_id` (PF-2: bound to the actual delegate). J2 API journeys already pass `st.delegationId` and were 201 on P2-126d official3. The UI placeholder is not that grant, so 422, the button never flips, Playwright times out.

Owner: teacher-web payload in `EnhancedVerifierPanel.tsx` (RG Teacher / `5b6c0a6b`); the enforcing check is cloud-api `pickupPersonBinding.ts` introduced in `0c01df3d` (RG Coordinator / P2-123b). Not class (b): the API is correctly refusing a person who is not the recorded party. Not class (c).

Proposed change (not applied): send `driverPersonId: validateResult.delegationId` instead of `'delegate-pat-synthetic'`, and update `apps/teacher-web/test/enhanced-verification.test.ts` and `integration-live.test.ts`. The QA journey only clicks the button.

## Rerun counts (harness `da3a2d7c` with (a) fixes)

DB: throwaway TCP PostgreSQL 18.4 on `127.0.0.1:55480`, one fresh DB per journey. `AUTH_MODE=signed-synthetic`. `RG_QA_PG_*` unset except `RG_QA_PG_NATIVE` and unique `RG_QA_PG_ROOT`. Command: `bash tests/e2e-journeys/p2-091/run-p2091.sh <sha> [journeys] <evid>`.

| run | product SHA | journeys | passed | failed | skipped | not-run | start – end (America/Chicago, UTC-6) | exit |
|---|---|---|---|---|---|---|---|---|
| official3 | `86c7b76f` | all | **134** | **1** | **5** | **3** | 03:05:44 – 03:06:47 | 1 |
| official3 control | `e07165b2` | all | **134** | **1** | **5** | **3** | 03:06:59 – 03:08:04 | 1 |
| quick check | `4d8f2628` (current main) | J1,J1B,J5,J5R,J2B | **50** | **1** | **3** | **3** | 03:08:11 – 03:09:00 | 1 |

The remaining failure on all three is J2B.06 (and J2B.07–J2B.09 not-run). J1.06, J1B.08, J5.04, J5R.04 are 201 with `driverPersonId=33333333-3333-4333-8333-333333333306`. vs P2-126d official3 111/5/5/22, the four class-(a) API fixtures and their downstream steps now pass. No new product regression vs `e07165b2`.

## Hygiene

QA paths only (`tests/`, `evidence/test-runs/2026-11-20-P2-126e/`, `evidence/handoffs/TASK-P2-126e-qa.md`). Local commits, no push, no merge to main, no history rewrite. Demo PIDs read-only before/after; demo ports 5432/4000/3002/3003/5173 never touched (none listening). Port 55410 (other agents) left unchanged (pid 268183). Secret scan with positive control before teardown; throwaway PG URLs in this evidence tree redacted to `REDACTED`. Logs are `.txt`. Disk matches `git ls-files` at the evidence commit. Throwaway PG and scratch worktrees removed; bisect worktree removed after the log was saved.
