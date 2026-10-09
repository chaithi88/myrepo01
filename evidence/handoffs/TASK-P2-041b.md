# Engineering handoff

Task ID and requirement IDs: **TASK-P2-041b** / RG-016 approved choices A2, B1, C3, D1, E1. Contract alignment to Backend P2-042. Docs/OpenAPI/contracts only. No policy change.
Author and reviewer: RG Architect (author); RG Coordinator (integrator review)
Repository branch: `task/P2-041b-contract-align`
- Base: `2933d6045751cfd65c15953a53d61bafd03f2881` (`2933d60`, main with Backend P2-042; contains P2-041 `1fabf07`/`ea499f8`)
- Local only (D02). Not pushed. No remotes. Synthetic data only.

RG-016 stays **open**. SEC-004 open. D08 open. Simulated G1 unchanged.

## Source of truth read

`services/cloud-api/src/services/exceptionsService.ts` (C3_MAP, ExceptionCaseDto, resolveException, applyExecutableWorkflow, approveExceptionSecondary), `services/cloud-api/src/services/visitService.ts` (toVisitDto, VisitDisassociationDto, resolveVisit), `services/cloud-api/src/services/dismissalService.ts` (holdDismissal), `services/cloud-api/src/routes/register.ts`, `services/cloud-api/src/auth/roles.ts`, `evidence/handoffs/TASK-P2-042.md`.

## Updated C3 table

| Type | Resolution | Status | blockCode | Underlying workflow / reason |
|------|------------|--------|-----------|------------------------------|
| `mismatched_tag_plate` | `disassociate_false_observation` | **executable** (only one) | null | `POST /visits/{visitId}/resolve` (`unknown: true`). Recorded disassociation is reused; else visit must be `detected`/`needs_resolution`; else 422 `WORKFLOW_TARGET_MISSING` |
| `unreadable_plate` | `correct_misread_plate` | blocked | `EVIDENCE_REGISTRY_UNAVAILABLE` | D1: 422 `EVIDENCE_REQUIRED` (empty/omitted) or `EVIDENCE_REGISTRY_UNAVAILABLE` (non-empty) |
| `duplicate_active_visit` | `reconcile_duplicate_visit` | blocked | `WORKFLOW_MISSING` | No reconcile-duplicate route |
| `missing_student` | `retain_missing_student` | blocked | `WORKFLOW_MISSING` | Retain not in OpenAPI |
| `invalid_qr` | `reject_invalid_delegation` | **blocked (changed)** | `WORKFLOW_MISSING` | Revoke is guardian-only; staff actions must not go through guardian-only endpoints (Chandra ruling) |
| `late_parent` | `reschedule_pickup_method` | **blocked (changed)** | `WORKFLOW_MISSING` | Change-requests is guardian-only; no late-parent endpoint added |
| `unknown_tag`, `changed_driver`, `custody_restriction`, `stalled_vehicle`, `overtaking`, `staff_disagreement` | none | unsupported | null | 422 `RESOLUTION_NOT_ALLOWED`; B1 does not change this |

Blocked rows: 422 `RESOLUTION_ACTION_BLOCKED` on resolve, never in `allowedResolutions`. Forbidden values stay out of the enum (422 `RESOLUTION_FORBIDDEN`).

## Schema additions (OpenAPI components)

- `ExceptionCase.visitDisassociation` (required, nullable) → `ExceptionVisitDisassociation` `{disassociationId: uuid, visitId: uuid, actorId: string, disassociatedAt: date-time|null, resolvesException: const false}`. Also flows through `ResolveExceptionResponse.exception` and `ExceptionListResponse`.
- `Visit` (new; 200 body of `POST /visits/{visitId}/resolve`): `visitId`, `sessionId`, `schoolId`, `laneId` (string|null), `vehicleId` (uuid|null), `familyId` (uuid|null), `state` (`VehicleVisitState`), `version`, `studentIds`, **`disassociated: boolean`**, **`disassociation: VisitDisassociation|null`**.
- `VisitDisassociation` `{disassociationId: uuid, visitId: uuid, actorId: string, disassociatedAt: date-time|null, visitVersion: integer>=1, resolvesException/marksCollected/authorizesExit: const false}`.
- `POST /dismissals/{dismissalId}/hold` (specs/04 route, existing in cloud-api since W1-012; roles as built and unchanged: `pickup_staff`, `rcc_operator`) with `HoldDismissalRequest {expectedVersion, reason?, responsibleStaffId?: uuid}` and `HoldDismissalResponse` (dismissal fields + `disposition: const held`, `reason: string|null`, **`responsibleStaffId: uuid|null`**). 422 `RESPONSIBLE_STAFF_INVALID` / `VALIDATION`.
- `ExceptionResolutionAction.blockCode` now enumerated `[EVIDENCE_REGISTRY_UNAVAILABLE, WORKFLOW_MISSING, null]`.
- Helper enums `VehicleVisitState`, `StudentDismissalState` (from `packages/domain/src/types.ts`).

## Error code / status mapping (matches Backend)

| Code | Status | Route(s) |
|------|--------|----------|
| `RESOLUTION_FORBIDDEN` | 422 | resolve; secondary-approvals |
| `RESOLUTION_NOT_ALLOWED` | 422 | resolve |
| `RESOLUTION_ACTION_BLOCKED` | 422 | resolve |
| `WORKFLOW_TARGET_MISSING` | 422 | resolve |
| `SELF_APPROVAL_FORBIDDEN` | 403 | secondary-approvals |
| `NO_ELIGIBLE_REVIEWER` | 409 | secondary-approvals |

No status mismatch with P2-041: the contract already used these statuses. Added `RESOLUTION_FORBIDDEN` and `BREAK_GLASS_FORBIDDEN` to the secondary-approvals 422 list (Backend emits both).

## Unchanged

`exception_operator`-only resolve; `school_admin`-only membership writes and close/reopen; delegated RCC close disabled; Oak `userOakRcc` untouched; no bay fields; no signal writes; forbidden resolutions not in the enum; D1 evidence rules; E1 no narrative. No product code, migrations, or seed changes.

## Tests

`npm test -w @rideguard/contracts` → passed=42 failed=0 (was 31). New coverage in `packages/contracts/scripts/validate-schemas.mjs` validates synthetic response fixtures in `packages/contracts/fixtures/responses/` against OpenAPI components (ExceptionCase, Visit, HoldDismissalResponse), three negative fixtures (disassociation claiming to resolve/mark collected, forbidden resolution), and the C3 map (one row per type; only `mismatched_tag_plate` executable; `invalid_qr`/`late_parent` blocked `WORKFLOW_MISSING`).

## Remaining Backend deviations not encoded here (P2-042 handoff items 4-6)

- Missing `expectedVersion` on close, reopen, and secondary approvals is 409 `VERSION_REQUIRED` in Backend; contract 409 lists do not name it.
- Reopened session status `reopened` and close-from-reopened appending a new report.
- Outbox payloads for `session.closed`, `session.reopened`, `exception.secondary_approved` not validated against event schemas.
- Backend has `POST /v1/dismissals/{id}/retain` (pickup_staff, rcc_operator) but it is not in OpenAPI; `retain_missing_student` stays blocked. Adding it, or routing exception_operator through it, would need a decision.
