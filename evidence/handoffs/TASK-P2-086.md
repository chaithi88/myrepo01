# TASK-P2-086 — Security P2-084s R-1 / R-2 / R-3 fixes (RG Backend)

Local synthetic only. Nothing pushed or merged. RG-016 / SEC-004 stay **open**.
Branch `task/P2-086-security-fixes`, base **main 03c8cdc** (contains P2-086a f614057; rebased d4f4b38 → 52b2d14 → 03c8cdc, no conflicts; local only).
Commits: impl `9a5ae87` (first pass) + `93ce546` (P2-086a codes + binding); tip = handoff commit.
Contract: Architect P2-086a, now on main. Coordinator confirmed the codes.

## Changes
- `dismissalService.ts`
  - `isAssociatedWithVisit` (:395): visit in dismissal's own session+school, `visit_student` row for the student, dismissal unbound or bound to this visit. Run in `authorizeRelease` pre-check and again in-tx; result passed as `associatedWithVisit` (forced `true` removed — R-2). Replaces VISIT_MISMATCH at handoff.
  - `findCommittedConsumption` (:426): Enhanced only. `release_reservation` with `release_commit_id` set for the dismissal's session + student and **this visit**, its delegation `consumed` by that same commit and for the same student, commit not already bound to another dismissal; if `delegationId` is sent it must be the consumed delegation. Its `release_commit_id` is reused as the dismissal's `releaseCommitId`. Re-checked in-tx (must be the same commit) — R-1.
  - Order in `authorizeRelease` (:455): scope/role → NOT_FOUND → 409 NOT_ASSOCIATED → 409 VISIT_DISASSOCIATED → 403 DRIVER_VERIFICATION_REQUIRED / 403 AUTHORIZATION_INVALID → version. No writes on any refusal.
  - `applyTransition` (:262): NOT_ASSOCIATED → 409.
- `authorizationProtocolService.ts:418` (QR validate): creator not `guardianEligibility==='eligible'` → `valid:false`, `reasonCode GRANT_NOT_ACTIVE`, neutral message; no visit_party write; delegation untouched (R-3).
- `claimPresentationService.ts:175` (claim outcome): same check → `unavailable` (no mint) (R-3).
- Reserve, commit and guardian arrival stay on VISIT_MISMATCH. Not changed: Standard per-person checks (C1), by-id delegation read/revoke (RF-5/OPEN-A), QR overwrite of guardian row (Q3/F-2). No migrations.

## Codes
| Case | Code |
|---|---|
| visit other session / no visit_student / bound to other visit | 409 NOT_ASSOCIATED |
| Enhanced, no committed consumption for this dismissal+student+visit, or wrong delegationId | 403 AUTHORIZATION_INVALID |
| QR validate, creator not eligible | 200 valid:false GRANT_NOT_ACTIVE |
| Claim/pass, creator not eligible | outcome `unavailable`, presentation null |

## R-3 contract confirmation
Architect confirmed the R-3 codes from the contract side; no contract change needed:
- QR validate: `valid:false`, `reasonCode GRANT_NOT_ACTIVE` (existing reasonCode, already handled by Teacher).
- Claim/pass: existing `unavailable` outcome; no presentation minted.
- Neither response leaks the restriction (SEC finding n).

## Tests
New `services/cloud-api/test/security-fixes-p2-086.test.ts` (17 cases × sql.js+PGlite): E1 restricted guardian no commit, E2 restricted creator's delegate, E3 commit on other visit (visit-less dismissal), E4 sibling commit same visit, E4b same student other visit, E4c wrong delegationId, E4d commit bound to another dismissal, E3b verification precedence, S3/S4/E5 NOT_ASSOCIATED, Standard control, delegate positive control (QR→reserve→commit→handoff→confirm), D1 QR validate, D1 claim/mint, OPEN-1 probes.
Updated fixtures (relied on the defect): `disassoc-owner-p2-048b` (visits now carry the dismissal's student, :275/:291/:420/:435), `dismissal-row-count-p2-058` (insertVisit adds visit_student), `observations-w1-006` (Enhanced handoff without commit now 403 AUTHORIZATION_INVALID).

| Run | sql.js (CLOUD_DB_DRIVER unset) | PGlite |
|---|---|---|
| New tests on base 52b2d14 src (`prefix-new-tests-base-52b2d14.txt`) | 15/17 unique fail (both drivers; 30 fail, 4 pass) | (same file runs both) |
| Full cloud-api `npm test` (base 03c8cdc) | 757/757 | 757/757 |
| QA `tests/acceptance/p2-085/handoff-r1-r2.test.ts` (b1d9c02, as written, temp copy not committed) | 7/7 | 7/7 |
Throwaway TCP pg (embedded binaries, 127.0.0.1:55086, temp cluster /tmp/pg-p2086, torn down, port free): QA test 7/7. QA test runs are from the 52b2d14 base (b1d9c02 is not on main 03c8cdc, so not re-run; cloud-api src is identical after the rebase). tsc exit 0. contracts 160/160 (base 03c8cdc, includes P2-086a validators).
Pre-fix passes: E3b and Standard control (unchanged behaviour). Positive controls fail pre-fix only on `releaseCommitId == commit id`.

## OPEN-1 (guardian, no delegation, Enhanced)
- Arrival works: `POST /v1/visits/:id/guardian-arrival` → `guardianArrivalService.ts:152`, writes visit_party guardian row (:196).
- Reserve/commit are **delegation-scoped**: routes `/v1/delegations/:delegationId/reserve-release` (register.ts:1381) and `/commit-consumption` (:1419); `reserveRelease` loads the grant first (authorizationProtocolService.ts:512 → 404 NOT_FOUND); `release_reservation.delegation_id UUID NOT NULL` (database/schema.sql:350).
- So a linked guardian with **no delegation for the student** cannot reserve/commit, and Enhanced handoff is 403 AUTHORIZATION_INVALID (test "OPEN-1 … NO delegation").
- What "works" (test "OPEN-1 linked guardian arrival → reserve → commit"): guardian arrival satisfies family match c1 (authorizationProtocolService.ts:164), and reserve/commit then succeed **on any active delegation for that student** — consuming that delegate's grant — then handoff 200. Flag for Security: the guardian path needs a delegation to exist and consumes it. Behaviour not changed.

## Open
- R-3 / P2-083a OPEN-2 (Chandra's decision): final delegate-facing wording, and whether delegates of a restricted creator are blocked as policy.
- OPEN-1 nuance above (Security owns). C1, RF-5/OPEN-A, Q3 untouched. RG-016 / SEC-004 open.
- QA test b1d9c02 is not on main; not merged by me.
