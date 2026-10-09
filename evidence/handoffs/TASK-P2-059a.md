# TASK P2-059a — Owner policy, owner-route refusals, Enhanced visit binding, confirm-physical-handoff (contracts/docs only)

- Approval: Chandra, 3:27 PM CT 2026-10-09 (items 1–4) and 3:28 PM CT 2026-10-09 (steering items 1–6). Local synthetic build only.
- Branch: `task/P2-059a-contracts` (local; no push, no remotes). Base: main `3165a8e`. Commit 1 = P2-048i (`0900d2d`); this is commit 2.
- Scope: `packages/contracts` (OpenAPI, owner_assigned event description, fixtures, validation script), `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md`, this handoff. No product or server code. Oak seed untouched. RG-016 and SEC-004 stay open.

## P2-048a open questions 1–6: resolved per Chandra (3:28 PM CT)

1. Assignment on a resolved case → 409 `ALREADY_RESOLVED`.
2. Reassign to current owner → 409 `OWNER_UNCHANGED`, nothing written (no audit, no event, no version bump).
3. Notifications → none on assignment (stated in the owner route description, `ExceptionOwnerAssignment`, the event description and the doc).
4. Owner at create → unchanged except the new eligibility rule (still 422 `OWNER_NOT_STAFF`).
5. Pending B1 approval → invalidated by a reassignment; rows kept as invalidated; resolve gets 409 `SECONDARY_APPROVAL_STALE`.
6. confirm-physical-handoff → 409 `VISIT_DISASSOCIATED`, writes nothing, no auto-hold; the student remains under staff supervision until staff act.

## Codes

| Code | Status | Where | Choice |
|---|---|---|---|
| `OWNER_NOT_ELIGIBLE` | 422 | owner route | existing; now school_admin/exception_operator only |
| `OWNER_NOT_STAFF` | 422 | POST /exceptions | existing; same narrowed rule |
| `ALREADY_RESOLVED` | 409 | owner route | reused |
| `SESSION_CLOSED` | 409 | owner route | new; `ALREADY_CLOSED` means a repeated close, so not reused; `reopened` is not closed (A2) |
| `OWNER_UNCHANGED` | 409 | owner route | new; 409 because it depends on current case state (same family as `ALREADY_RESOLVED`, `STALE_VERSION`) |
| `SECONDARY_APPROVAL_STALE` | 409 | resolve | reused for approvals invalidated by reassignment; no new field |
| `VISIT_REQUIRED` | 422 | reserve-release | new; missing/null `visitId`; fits the `*_REQUIRED` pattern |
| `VISIT_MISMATCH` | 409 | reserve-release, commit-consumption | reused from handoff (409; links are mutable state) |
| `RESERVATION_VISIT_MISSING` | 409 | commit-consumption | new; reservation has no visit (stored-state dependent) |
| `VISIT_DISASSOCIATED` | 409 | confirm-physical-handoff | reused; lock still without it |

## Family-match finding

Not provable from existing relationships: `student` and `guardian_student_relationship` have no `family_id`; family exists only on `vehicle`, `vehicle_visit`, nullable per-invitation `guardian_invitation`, and `visit_disassociation.prior_family_id`, and is never an authorization grant. Narrowest check encoded: (a) visit in caller school and in `sessionId` (built: 404 `NOT_FOUND`, 409 `VISIT_SESSION_MISMATCH`); (b) `visit_student(visitId, delegation.student_id)` exists and the student's `student_dismissal.visit_id` in that session, if set, equals `visitId`; plus the existing disassociation check. Family check = open question.

## Files changed

- `packages/contracts/openapi/openapi.yaml`: info line; owner route (eligibility, 409s, invalidation, no notifications), `AssignExceptionOwnerRequest.ownerUserId`, `ExceptionOwnerAssignment`, `EligibleExceptionOwner.roles`; eligible-owners description (policy, current owner → 409 OWNER_UNCHANGED, resolved/closed open question); POST /exceptions 422 text; resolve B1 text and 409; secondary-review description; reserve-release (description, 404, 409, 422) and `ReserveReleaseRequest` (`visitId` required, non-null); commit-consumption (description, 409); confirm-physical-handoff (description, 403, 409); handoff description.
- `packages/contracts/events/exception-owner-assigned.payload.schema.json`: description only (no new field).
- `packages/contracts/scripts/validate-schemas.mjs`: P2-048a check flipped (VISIT_DISASSOCIATED required on confirm-physical-handoff, still absent on lock); P2-048e policy-agnostic check replaced by the P2-059a policy check; new P2-059a block (10 checks).
- Fixtures (`packages/contracts/fixtures/responses/`): new `reserve-release-request.valid.json`, `reserve-release-request.no-visit.invalid.json`, `reserve-release-request.null-visit.invalid.json`, `owner-unchanged.error.json`, `visit-mismatch.error.json`, `reservation-visit-missing.error.json`, `confirm-physical-handoff.visit-disassociated.error.json`, `secondary-review.owner-reassigned.json`; changed `eligible-owners.response.json` (third user was pickup_staff-only; now exception_operator + pickup_staff).
- `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md`: B1 note, error table rows, P2-048a eligibility/confirm-physical/open-questions text, P2-048e policy text, new P2-059a section (incl. affected tests and journeys).
- `evidence/handoffs/TASK-P2-059a.md` (this file).

## Affected tests and journeys

See RG016 doc, "P2-059a §6". Summary: authorization-protocol-p2-004, disassoc-owner-p2-048b, parent-enhanced t17-t23 / t24-t29 / priority-negatives / helpers, p2048b-api (A4, B9, eligibility probe, C-section), teacher-web integration-live (~353), eligible-owners-p2-048f, deactivated-owner-reviewer-p2-050e; verify p2048c/p2048h realapi, past-owner-approval-p2-048d, closure-matrix, p2-045 e2e, p2-035 delegate journey (expected OK).

## Open questions

1. Eligible-owners on resolved/closed cases: `[]` or 409 (unchanged).
2. Whether a first assignment (no previous owner) also invalidates approvals (encoded for reassignment only).
3. Family match for reserve-release (needs a student→family decision).
4. Delegation date vs session date not part of the approved match rule; not added.

## Server drift (contract ahead of cloud-api)

Not enforced yet: narrowed owner eligibility (owner route, eligible-owners, create); owner 409s `ALREADY_RESOLVED` / `SESSION_CLOSED` / `OWNER_UNCHANGED`; approval invalidation on reassignment; `VISIT_REQUIRED`, `VISIT_MISMATCH`, `RESERVATION_VISIT_MISSING`; `VISIT_DISASSOCIATED` on confirm-physical-handoff. P2-048i C3 `blockReason` wording drift remains.

## Tests

- `npm test -w @rideguard/contracts`: passed=125 failed=0 (115 after commit 1).
- cloud-api contract-reading tests (security-fixes-p2-056, dismissal-hold-detail-p2-050b, disassoc-owner-p2-048b, event-payloads-p2-042b, eligible-owners-p2-048f): 116/116 pass (server unchanged).

No push. No remotes. No product or server code.
