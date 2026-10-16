# TASK-P2-076b — Staff list of eligible guardians (additive read for ADR-012)

**Owner:** RG Architect. **For:** RG Backend (P2-077), RG Teacher (P2-078), via RG Coordinator.
**Why:** Teacher P2-078 found no staff list-guardians API and used a synthetic seed-mirrored catalog as a stopgap. Local synthetic only (D02). Contracts/docs/evidence only, no product code, no push, no remotes.
**Branch:** `task/P2-076b-list-guardians-contracts` off main `a6110a4` (includes P2-076 merge `6a75120`). Tip: see `git log -1`.

## Route
`GET /v1/visits/{visitId}/students/{studentId}/guardians` (yaml `/visits/{visitId}/students/{studentId}/guardians`), operationId `listVisitStudentGuardians`, header `X-School-Id`. No body. Writes nothing.
- Roles: `pickup_staff` | `enhanced_verifier` at the visit's school (= `QR_VALIDATE_ROLES` = guardian-arrival POST). All others 403 `ROLE_DENIED`.
- 200 `VisitStudentGuardiansResponse`:
  `{ visitId, studentId, partyRecorded: 'none'|'guardian'|'delegate', guardians: EligibleGuardian[] }`
  `EligibleGuardian = { guardianUserId, displayName, restricted: bool, confirmable: bool, arrivalConfirmed: bool, displayHint?: 'See office' }`
  - Eligible = active `guardian_student_relationship` (same predicate as `guardianActiveForStudent`). Others absent. Empty array valid.
  - `restricted` = exactly the predicate that makes the POST return `PICKUP_RESTRICTED` (Q2 still open). Restricted ⇒ `confirmable:false`, `arrivalConfirmed:false`, `displayHint:"See office"`. Schema rejects `restrictionDetail`, contact fields, or a hint on a non-restricted row.
  - `arrivalConfirmed` true for the guardian holding the guardian `visit_party` row; `partyRecorded` lets UI avoid a predictable `VISIT_PARTY_CONFLICT` (delegate identity not returned).

## Codes (order: role → school → visit/session → student link → disassociation) — no new codes
| Status | Code | When |
|---|---|---|
| 403 | ROLE_DENIED | not pickup_staff/enhanced_verifier |
| 403 | CROSS_SCHOOL_DENIED | visit/student at another school, no membership |
| 404 | NOT_FOUND | unknown visit/student |
| 409 | SESSION_CLOSED | session closed |
| 409 | INVALID_TRANSITION | visit terminal (stale) |
| 409 | VISIT_MISMATCH | no visit_student row |
| 409 | VISIT_DISASSOCIATED | visit disassociated |

## Backend (fold into P2-077)
- Option A UI requires this list; implement alongside guardian-arrival POST. Reuse the same role/school/session/visit_student/disassociation checks and the same restricted predicate as the POST so list and POST cannot disagree. Return display name only.

## Teacher (P2-078)
- Once live, drop the seed-mirrored catalog; drive "Confirm guardian present" from `guardians[]`, POST `guardianUserId` of a `confirmable` row. Restricted → "See office", no detail. Treat `confirmable` as advisory; handle POST errors as before.

## Still open for Chandra (unchanged)
Q1 identity check practice; Q2 restricted values; Q3 QR validate overwrite (unchanged); Q4 correction of a mistaken confirm.

## Evidence
`npm test -w @rideguard/contracts` → passed=145 failed=0 (was 140; 5 new P2-076b checks, 9 fixtures `fixtures/responses/visit-student-guardians*.json`).
