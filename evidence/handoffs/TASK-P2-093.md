# TASK-P2-093 — teacher-web Enhanced guardian pickup (no delegation), pickup_staff only

**Status / ETA:** DONE, ready for review, 2026-10-25 (America/Chicago). Local only: not pushed, not merged.
**Branch:** `task/P2-093-teacher-enhanced-guardian-pickup` (worktree `/workspace/rideguard-wt-teacher-p2093`)
**Base:** `1fe6030` · **Impl:** `10a052b` · **Tip:** evidence commit (see `git log`)
**Scope:** only `apps/teacher-web/**` and `evidence/**` were edited. `services/cloud-api` was not edited. Demo ports 3002/4000 were not touched. Synthetic seed only. Signed mint JWTs.

## 1. Gap verdict (before any edit): **CANNOT**
At `1fe6030`, teacher-web /pickup could not complete an Enhanced guardian pickup with no delegation. Evidence: `test-runs/…/gap-check.txt`.
- **Missing client calls.** There was no client for `reserveVisitRelease` (POST `/v1/visits/{v}/students/{s}/reserve-release`) or `commitReservation` (POST `/v1/release-reservations/{r}/commit-consumption`). `git grep` for these finds nothing in teacher-web.
- **The only consume path is the delegation one.** The Enhanced consume path used `reserveRelease`/`commitConsumption` on `/v1/delegations/{id}/…`. Per P2-088c D4, these routes refuse a guardian-arrival visit. Feeding a guardian reservation into the delegation route gives 409 `DELEGATION_MISMATCH`, which was confirmed live.
- **What already existed.** Arrival (`GuardianArrivalPanel`), authorize (`/handoff`) and physical (`/confirm-physical-handoff`) were all there. Without a guardian commit, authorize returns 403 `AUTHORIZATION_INVALID`, which was confirmed live.

## 2. What changed
| File | Change |
|---|---|
| `src/lib/api.ts`, `src/lib/types.ts` | Added `reserveVisitRelease(auth, visitId, studentId, {sessionId, edgeEpoch}, key)` and `commitReservation(auth, reservationId, key)` (body `{}`), with response types. Every call sends Bearer (signed JWT), `X-School-Id` and `Idempotency-Key`. |
| `src/lib/guardianPickup.ts` (new) | Role gate `canUseGuardianPickup` (pickup_staff only).<br>Step model arrival → reserve → commit → authorize → physical, where each step is enabled only by the server-confirmed result of the previous one.<br>Board block, in priority order: role, then **hold**, then stale/offline, then no dismissal.<br>`pickReservation`/`pickCommit` keep only ids and `partyType`.<br>`applyReserveResult`/`applyCommitResult` are replay-safe.<br>`formatGuardianPickupRefusal` gives plain copy. |
| `src/components/GuardianPickupPanel.tsx` (new) | Rendered on /pickup in ENHANCED_SECURITY when an Enhanced visit exists. Shows a denial banner for actors who are not pickup_staff.<br>Has four separate buttons (Reserve / Commit / Authorize release / Confirm physical handoff); arrival is shown as status only.<br>Each step has its own Idempotency-Key. The key is kept for a retry after an unknown outcome (network/5xx) and dropped after a 4xx answer.<br>After authorize, it checks that `releaseCommitId` matches our commit. Physical stays disabled if it does not. |
| `src/components/GuardianArrivalPanel.tsx`, `EnhancedVerifierPanel.tsx`, `src/app/pickup/page.tsx` | Arrival now sends an Idempotency-Key.<br>A new `onArrivalRecorded` callback only bumps a nonce so the pickup panel re-reads `partyRecorded`. It does not chain.<br>The page mounts the new panel. |
| `src/lib/guardianArrival.ts` | Arrival `PICKUP_RESTRICTED` copy is now "See office — pickup restricted for this guardian. Nothing was recorded." (no restriction detail). `VISIT_PARTY_CONFLICT` copy also says nothing was recorded. Existing assertions were updated to `startsWith('See office')` plus "Nothing was recorded". |
| `test/guardian-pickup.test.ts` (new), `test/integration-guardian-pickup.test.ts` (new), `package.json` | Unit suite added to `test`. New script `test:integration:guardian`. |

**Not changed:**
- No role expansion.
- Retain is unchanged on held students (OPEN-RETAIN-HELD is still awaiting a decision).
- The P2-067 read-only Hold list and stale banner are unchanged.
- The pre-existing ready-card flow (`commitHandoff`: authorize then physical inside one confirm, from W1-009/P2-015) is untouched. See Notes.

## 3. Requirements → coverage
- **Distinct steps, no auto-chaining:**
  - Unit: the enabled set is exactly one step at each stage. A static check confirms each handler calls exactly one mutation and calls no other step.
  - Live: after arrival, reserve and commit, the dismissal stays `ready_for_pickup` with the same version. After authorize it is `release_authorized`, not handed over. Only the physical step makes it `handed_over`.
- **partyType only:**
  - Unit: picks drop every other field; the rendered fields are exactly `{partyType}`; the panel never reads `guardians[]`, `guardianUserId` or names.
  - Live: the reserve, commit, authorize and physical responses do not contain the guardian id. The reserve/commit key lists are in the live log.
- **Idempotent replay = same success:**
  - Unit: applying a replay returns the *identical* progress object (no double-advance). It is shown as a notice, never as an error.
  - Live: reserve and commit replays with the same key return `replay:true` and the same ids, and progress is unchanged.
- **X-School-Id + Idempotency-Key on every mutation:** unit test across all five mutations (arrival, reserve, commit, authorize, physical). Live runs use these clients.
- **Holds block:** unit only. A held dismissal blocks every step, even with a commit in hand, and takes priority over stale. The server would also refuse authorize with RELEASE_HOLD. This was not exercised live, because holding Jordan would end the happy path.
- **Stale/offline blocks:** unit.
- **P2-067 regression:**
  - Unit: the hold helpers and the exact `PICKUP_HOLD_STALE_MESSAGE` are unchanged. The page still renders `<PickupHoldStatusList held={heldList} dataStale online/>`, the ready list still excludes held rows, and the Retain wiring is unchanged.
  - Live: the existing `integration-live` suite passes 13/13 on its own fresh DB.
- **Role gating:**
  - Unit: pickup_staff only; enhanced_verifier, rcc_operator alone and classroom_staff are refused.
  - Live: the actor is `userOakExceptionCover` with roles exactly `['pickup_staff']`. enhanced_verifier and classroom_staff reserve calls get 403 `ROLE_DENIED`.

## 4. Error-code coverage (unit = `guardian-pickup.test.ts`, live = `integration-guardian-pickup.test.ts`)
Every refusal copy ends with "Nothing was recorded." and never echoes the server message.

| Code | Unit | Live (where produced) |
|---|---|---|
| 409 VISIT_MISMATCH | ✓ | ✓ reserve before any party is recorded |
| 409 ALREADY_CONSUMED | ✓ | ✓ second commit with a new key, and second reserve with a new key |
| 409 PICKUP_RESTRICTED | ✓ (panel and arrival copy) | ✓ arrival of the restricted guardian (Casey→Jordan). `partyRecorded` stays `none` |
| 403 AUTHORIZATION_INVALID | ✓ | ✓ authorize after arrival, before commit |
| 409 DELEGATION_MISMATCH | ✓ | ✓ guardian reservation sent to `/v1/delegations/{Jordan}/commit-consumption`. The guardian commit afterwards still succeeds |
| 409 NOT_ASSOCIATED | ✓ | ✓ authorize Jordan with a second visit in the Enhanced session that carries Bob, not Jordan (fixture visit created by RCC on the isolated DB) |
| 404 (another school / unknown) | ✓ (NOT_FOUND, RESERVATION_UNKNOWN, DISMISSAL_NOT_FOUND, VISIT_NOT_FOUND → "Not found or unavailable for this school.") | ✓ Pine actor reserving on the Oak visit gives 404 NOT_FOUND. Pine actor authorizing the Oak dismissal gives 404 DISMISSAL_NOT_FOUND |
| 403 ROLE_DENIED | ✓ | ✓ |
| Network / 5xx | ✓ says "unknown outcome" and never claims nothing was recorded | — |
| RESERVATION_EXPIRED, DRIVER_VERIFICATION_REQUIRED, RELEASE_HOLD, MODE_NOT_ENHANCED, STALE_EPOCH, VERSION_CONFLICT, … | copy only | — |

## 5. Check counts (logs in `evidence/test-runs/2026-10-25-p2-093-teacher-enhanced-guardian-pickup/`)
| Check | Result |
|---|---|
| typecheck | exit 0 (`typecheck.log`) |
| unit | **189/189** pass = 137 pre-existing (count unchanged; `guardian-arrival` assertion updated in place) + **52** new in `guardian-pickup.test.ts` (`unit.log`) |
| build (Next 16) | exit 0 (`build.log`) |
| live guardian (`:4293`, fresh DB) | **17/17** (`live-guardian.log`; the step/refusal JSON is on the `P2093_LIVE_LOG` line) |
| live regression `integration-live` (`:4294`, separate fresh DB) | **13/13** (`live-regression.log`) |
| cleanup | both temp ports freed, DB dirs deleted, no worktree processes left (`cleanup.txt`) |

Live sequence on `:4293`:
1. role gate
2. VISIT_MISMATCH
3. PICKUP_RESTRICTED
4. arrival (Avery)
5. AUTHORIZATION_INVALID
6. NOT_ASSOCIATED
7. 404 ×2
8. reserve (`partyType: guardian`)
9. reserve replay
10. DELEGATION_MISMATCH
11. commit
12. commit replay
13. ALREADY_CONSUMED ×2
14. authorize (`release_authorized`, releaseCommitId matches)
15. physical (`handed_over`)

## 6. Server gaps / observations (reported, not fixed)
1. **Driver verification.** Enhanced authorize needs a `driver_verification` on the visit, and only `enhanced_verifier` can write one. A pickup_staff-only actor cannot complete pickup on a visit that has no verification. The live run relied on the seeded `verificationJordanEnhanced`.
2. **authorized_driver row on the guardian path.** Authorize also requires an active `authorized_driver` row for the student, even on the guardian (no-delegation) path. This was not exercised as a refusal.
3. **Edge epoch.** No API/DTO gives teacher-web an edge epoch. Like the existing delegation reserve, the panel sends `edgeEpoch: 1`. A real epoch source is needed before non-demo use (STALE_EPOCH would surface).
4. **PICKUP_RESTRICTED.** It is emitted only by arrival. A restricted party at reserve surfaces as VISIT_MISMATCH. The copy for both says nothing was recorded.
5. **No replay flag on dismissal routes.** The authorize/physical (dismissal) responses carry no `replay` flag. A same-key replay returns the same DismissalDto, so the UI cannot label it as a replay, but it does not double-advance.

## 7. Notes
- The pre-existing ready-card confirm on /pickup still runs authorize then physical in one confirm dialog. That behaviour predates this task (W1-009/P2-015) and was left unchanged. The new guardian panel never chains. Flagged for the reviewer to decide whether the ready card should also be split for Enhanced.
- `npm install` modified the root `package-lock.json`. That change was reverted and not committed.
