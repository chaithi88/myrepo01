# TASK-P2-131a6 — RG Security review of access-matrix notes in fef6992d

- Reviewer: RG Security (access-matrix owner)
- Date: Sat 2026-12-12, about 12:40 AM CT (America/Chicago, UTC-6)
- Worktree: /workspace/rideguard-wt-security-p2131a6-matrix-review, branch task/P2-131a6-security-matrix-review, created with git worktree add from /workspace/rideguard at local main d07af09b.
- Reviewed: Architect fef6992d (P2-131a6 matrix notes, committed Thu 2026-12-03 9:35 PM CT), merged to local main as b759c2ba (P2-131a6 contracts). Later contract change 8b9df20f (P2-131a7) is on main and was checked for matrix impact.
- Scope: local and synthetic only. No pg, no port 5432, no demo, no product code, no push, no merge. SEC-004 and RG-016 stay OPEN. Production stays NO-GO. This is not a demo GO.

## Verdict: ACCEPT (no amendment)

fef6992d changes one line of docs/security/access-matrix.csv (line 52, school_admin,revert_disposition). It adds only this note text:

> P2-131a6 NF-33 visit_party_on_cancelled_visit (any visit_party on a cancelled visit including source checkpoint_confirm) also blocks revert 409 INVALID_STATE

### 1. Revert blocker: faithful, and consistent with Q-A15 and INV-REVERT-1
- Design §15 (docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md:456-462) defines visit_party_on_cancelled_visit as any visit_party for that student and school date on a **cancelled** visit, including checkpoint_confirm, qr_validate and guardian_takeover, giving 409 INVALID_STATE. It is additive to Q-A15 and does not narrow it. The note matches this.
- Code at main d07af09b: services/cloud-api/src/services/dismissalService.ts:1484-1493 runs the query v.state = 'cancelled' with no source filter and pushes visit_party_on_cancelled_visit. The Q-A15 qr_presentation_validated query (:1474-1483) still excludes checkpoint_confirm and covers any visit state. So the new blocker adds coverage and removes none.
- Q-A15 list (my earlier amendment): unchanged on line 52: release_reservation_exists | release_committed | physical_handoff_recorded | authorize-release/release_authorized artefact | qr_presentation_validated | already_released_on_date | student_held. The new blocker comes after it, joined by "also blocks".
- INV-REVERT-1 text on line 52 is unchanged: never clears a hold, never releases, never re-binds, never revives a cancelled visit.
- Observation (not a matrix defect): the blocker covers only cancelled visits, as the contract says. A checkpoint_confirm party on an exited visit does not block by itself. In practice an exited visit follows pickup_resolved, which follows a release, and the release blockers catch that. Left for the P2-131s run to confirm dynamically. No severity change.

### 2. INV-TERMINAL-VISIT-NO-AUTH route coverage (contract and code)
The matrix notes do not restate the route list. The matrix is a role/grant matrix, and no role grant changes under NF-33. The route list is pinned in the contract (design §15 table; OpenAPI handoff description packages/contracts/openapi/openapi.yaml:1479-1491) and in code. I checked it against services/cloud-api/src/routes/register.ts at main d07af09b:

| Route (register.ts) | Service guard at main | Terminal states | Zero writes |
|---|---|---|---|
| POST /v1/visits/:visitId/students/:studentId/reserve-release (:1543) | authorizationProtocolService.ts:1202 | cancelled/exited/pickup_resolved | refusal before writes |
| POST /v1/release-reservations/:reservationId/commit-consumption (:1575) | authorizationProtocolService.ts:1371 | same | same |
| POST /v1/delegations/:delegationId/reserve-release (:1443) | authorizationProtocolService.ts:699 | same | same |
| POST /v1/delegations/:delegationId/commit-consumption (:1490) | authorizationProtocolService.ts:926 | same | same |
| POST /v1/visits/:visitId/driver-verifications (:411) | verificationService.ts:62, in-tx :78 | same | same |
| POST /v1/qr-presentations/validate (:1403) | authorizationProtocolService.ts:506 (409, not 200 WRONG_SCOPE) | same | same |
| POST /v1/visits/:visitId/guardian-arrival (:379) | guardianArrivalService.ts:269, in-tx :198 | same | same |
| POST /v1/visits/:visitId/guardian-takeover (:388) | via assertArrivalContext :269 | same | same |
| POST /v1/dismissals/:dismissalId/handoff (:759) | dismissalService.ts:610, in-tx :700 (Enhanced only) | same | same |
| POST /v1/dismissals/:dismissalId/confirm-physical-handoff (:790) | dismissalService.ts:731, in-tx :786 (Enhanced only) | same | same |

Shared helpers also refuse terminal visits: assertVisitStudentLink (authorizationProtocolService.ts:148), resolveRecordedParty (:205), assertVisitScope (:273). The terminal set is terminalVisit.ts:11. Terminal visit states have no outgoing transitions except pickup_resolved -> exit (packages/domain/src/states/vehicleVisit.ts:10-12).

Release-adjacent routes the task asked about:
- **Presentation mint/renew** (/v1/claims/:claimToken/presentations and .../renew, register.ts:1958, 1974): not keyed by visitId and writes no visit_party. Contract §15 says Q-A3 STUDENT_UNAVAILABLE is unchanged. The later QR validate is guarded. Not missed.
- **Guardian-arrival**: covered (a7 confirmed it is in the NF-33 list).
- **Staging** (/batches/:batchId/stage register.ts:522, /dismissals/:id/acknowledge-staging :685, /ready :722): staging changes dismissal state only. It grants no release. Handoff re-checks the visit. Not an authorization write.
- **Standard release** (authorizeHandoff and confirmPhysicalHandoff in STANDARD mode): **gap found, see §5.**

### 3. Grants, scope, enforcement, earlier amendments
- git diff 7f66f0c4 fef6992d^ -- docs/security/access-matrix.csv is empty, and git diff fef6992d main -- docs/security/access-matrix.csv is empty. So the only matrix change since my q1q2/a5 amendment is the fef6992d note.
- My 7f66f0c4 is merged on main (ancestor check). 8060a729 and e09a2b36 are merged too.
- My earlier amendments are all still present:
  - line 52: revert on active|reopened sessions only (draft|ready -> SESSION_NOT_ACTIVE; closed -> SESSION_CLOSED);
  - line 52: the exact Q-A15 list;
  - line 60: C-VC1 and C-VC2;
  - line 62: C-VC3;
  - line 6: hold_resolution_required.
- Columns 1-5 (role, action, scope, allowed, enforcement) are unchanged by fef6992d.

### 4. CSV well-formedness
- 169 lines: header plus 168 rows. Every line has 6 fields by raw comma split and by a CSV parser. No quoted fields. UTF-8, LF, ends with a newline. No empty notes except line 24, which was already empty before P2-131.
- Three duplicate (role, action, scope) keys are present: guardian create_revoke_delegation (lines 21/36), guardian cross_family_read (22/38), temporary_delegate staff_operational_commands (24/44). They already existed at 7f66f0c4 and in the earlier baseline, and the duplicates agree on allowed/enforcement. Not introduced by fef6992d. Informational only.

### 5. Observation NF-33-STD (candidate, Standard mode; static code read only, not reproduced)
- The NF-33 guard on the handoff routes is Enhanced-only. dismissalService.ts:610, :731 and :786 call refuseTerminalVisitInScope(..., { requireEnhanced: true }), and the in-tx check at :700 is inside if (mode === 'ENHANCED_SECURITY'). confirmPhysicalHandoff checks eligibility with recordedPickupEligible in both modes (:790) but checks terminal state only for Enhanced.
- In STANDARD, handoff accepts a recorded party through recordedPickupEligible (rf5Eligibility.ts:13-26), which joins visit_party and visit_student and does not look at visit state. Association (dismissalService.ts:430-444) uses visit_student and does not look at visit state either. Cancel leaves visit_student in place (visitService.ts:1332), and cancel has no mode restriction.
- Code-read path, same shape as NF-33: STANDARD session; guardian-arrival records a party; disposition absent/bus/walker; cancel all_students_non_car; Q2 revert (student expected, visit_id NULL, stale links remain); stage, acknowledge, ready; POST /v1/dismissals/{id}/handoff with the cancelled visitId; then confirm-physical-handoff. If this works, it would be a **physical release against a cancelled visit**, which is worse than the Enhanced NF-33 case, where handoff stopped at NOT_READY.
- The contract words the invariant as "Enhanced authorization write" (§6 INV text, design :262), so this is a contract scope question as well as a code question.
- Status: UNVERIFIED dynamically. I did not run pg or any test, per the task rules. Proposed severity if reproduced: **High** (physical release path), pending dynamic evidence. Not downgrading NF-33. Recommend routing a dynamic probe to the P2-131s recheck (owned by the other worker on task/P2-131s-security-recheck-d07af09b) and asking the Architect whether INV-TERMINAL-VISIT-NO-AUTH covers Standard handoff. Whether to extend it to Standard is Chandra's call if it changes approved contract scope. The security-conservative option is to apply the same 409 INVALID_TRANSITION to Standard handoff and confirm-physical.

### 6. Validator
node packages/contracts/scripts/validate-schemas.mjs: **passed=313 failed=0**, exit 0. All P2-131a6 checks (INV route list, check order, revert blocker, docs) and P2-131a7 checks PASS. Dependencies were symlinked from /workspace/rideguard/node_modules: ajv and js-yaml as instructed, plus ajv-formats, which the script also requires. No npm install. The symlinks and the temporary node_modules were removed afterwards.

## Result
ACCEPT fef6992d. No matrix amendment. Observation NF-33-STD needs dynamic verification in P2-131s. SEC-004 and RG-016 stay OPEN. Production stays NO-GO. Not a demo GO.
