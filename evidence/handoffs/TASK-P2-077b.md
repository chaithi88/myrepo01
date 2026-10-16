# TASK-P2-077b — List visit-student guardians (contract P2-076b)

- **Base:** main `8f653439a9babc10ca979939c4475e38dd89c8a6` (verified; contains the P2-076b merge `7515762` of `33809f1`). The branch was rebased onto it, so there is no cherry-pick or merge of the contract.
- **Commits:** P2-077 impl `6104a91`; P2-077b impl `326047b`; the evidence commit follows. Local only.

## Route
`GET /v1/visits/:visitId/students/:studentId/guardians` (`listVisitStudentGuardians`). Read-only.
- Roles: pickup_staff | enhanced_verifier; everyone else gets 403 ROLE_DENIED. It uses the same context checks as the POST (`assertArrivalContext`): CROSS_SCHOOL_DENIED, NOT_FOUND, SESSION_CLOSED, INVALID_TRANSITION, VISIT_MISMATCH, VISIT_DISASSOCIATED. It never returns PICKUP_RESTRICTED.
- Response `{visitId, studentId, partyRecorded: none|guardian|delegate, guardians[]}`. Each guardian is `{guardianUserId, displayName, restricted, confirmable, arrivalConfirmed, displayHint?}`; nothing else (no email/phone/permissions/delegate data).
- Only guardians with an active relationship at this school are listed (same interval predicate); expired, future and unlinked guardians are excluded.
- Restricted guardians: `restricted:true, confirmable:false, arrivalConfirmed:false, displayHint:'See office'`, and no restriction data at all.
- `confirmable` = not restricted AND (no party yet, or this guardian already holds the guardian row, in which case the POST is an idempotent 200). A different guardian or a delegate row makes the POST return VISIT_PARTY_CONFLICT, so confirmable is false.
- **Shared helper:** `guardianEligibility()` (ineligible/restricted/eligible) and `assertArrivalContext()` are used by both POST and GET. The POST's guardian-at-other-school check runs via the `afterSchool` hook, so the POST check order is unchanged (42/42 P2-077 tests still pass).
- No contract conflicts. Q2 (meaning of restriction) is the same note as P2-077.

## Tests `test/visit-student-guardians-p2-077b.test.ts` — 6 per driver (12)
- list/exclusions/opaque restricted
- role deny (5 roles) and no writes
- arrivalConfirmed/partyRecorded before/after POST, plus a delegate party
- **confirmable vs the real POST outcome** for 5 guardian states × 3 party states (none/guardian/delegate)
- cross-school, wrong visit/student and state codes, with no writes
- repeated GET writes nothing

| Run (final tip 326047b) | sql.js (CLOUD_DB_DRIVER unset) | PGlite |
|---|---|---|
| New tests pre-fix on 6104a91 | 12 fail / 12 (both drivers) | |
| Full cloud-api npm test | 655/655 pass | 655/655 pass |

tsc (cloud-api): exit 0. packages/contracts test: exit 0. RCC/teacher/parent apps do not touch these routes.
Outputs: `evidence/test-runs/2026-10-15-p2-077b/*.txt`.
