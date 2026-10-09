# RG-016 session close, secondary review, and resolution map (P2-041)

Contract only. Local synthetic data. **RG-016 is not closed.** SEC-004 stays open. Simulated G1 is unchanged. No live-school use, no real messaging, no live hardware, no evidence registry, no custody-narrative API.

This document freezes Chandra's approved choices A2, B1, C3, D1, and E1. **P2-041c** freezes Coordinator rulings on `VERSION_REQUIRED`, the `reopened` status and close-after-reopen reports, and nullable `ExceptionCase.sessionId`. **P2-041b** aligns it to Backend P2-042 (`2933d60`): `invalid_qr` and `late_parent` are blocked for staff, and the visit disassociation and hold fields Backend returns are now contracted. No policy change. It does not add product policy beyond those choices and the specs they name (specs/03 end of session, specs/18 close and retain). Cloud-api, RCC, and the Oak seed are not modified here.

Role rules preserved from P2-031a:

- Resolve stays **`exception_operator` only**. `school_admin` does not resolve. `rcc_operator` does not resolve.
- Membership writes stay **`school_admin` only**.
- Oak `userOakRcc` stays `rcc_operator` + `pickup_staff`. Do not elevate that seed.
- No pickup-bay fields (PRD-004).
- Resolve and close do not write signal state and are not a live-signal toggle.
- Forbidden resolutions stay out of the enum: `grant_guardian_authority`, `erase_history`, `confirm_physical_handoff`, `authorize_exit`, `mark_collected`.

OpenAPI paths omit the `/v1` prefix; servers already imply v1.

## A2 — Session close and reopen

| Route | Role | Audit action |
|-------|------|----------------|
| `POST /sessions/{sessionId}/close` | `school_admin` only | `session_close` |
| `POST /sessions/{sessionId}/reopen` | `school_admin` only | `session_reopen` |

Delegated RCC close and reopen stay **disabled** (`rcc_operator` is 403 `ROLE_DENIED`). There is no delegation flag.

Close body (specs/18): `expectedVersion`, `reconciliationReportId`, `unresolvedCaseAcknowledgements`.

Server preconditions, not client attestation:

- Every student has a specs/03 disposition: `handed_over`, `dismissed_other_method`, `absent`, or `held` (409 `DISPOSITION_INCOMPLETE`).
- Every held student has named responsible staff (409 `HELD_STAFF_REQUIRED`).
- Visits and batch occupancy are reconciled on authoritative rows (409 `RECONCILIATION_INCOMPLETE`). `reconciliationReportId` is stored on the report and is **not** proof. This wave does **not** add a reconciliation-report resource and does not define a new occupancy formula.
- Each unresolved case (`open`, `in_progress`, `pending_secondary`, `deferred`) has a named owner and one acknowledgement with case id, reason for remaining open, and next follow-up (409 `ACKNOWLEDGEMENT_INCOMPLETE`). The server stamps acknowledging actor and timestamp from the authenticated school_admin. A client-supplied actor is rejected.

An acknowledgement must not clear a hold, resolve the case, or mark a student collected (`clearsHold`, `resolvesCase`, `marksCollected` are false). Closing does not delete open follow-up exceptions.

Success returns an **immutable** `SessionClosureReport`. Reopen is a separate audit and must not replay commands, restore consumed authorizations, change handoff status, or rewrite that report (response constants).

Events: `session.closed`, `session.reopened`.

### P2-041c freezes (Coordinator rulings, matches Backend P2-042)

**Session status.** `Session.status` is `SessionStatus`: `draft`, `ready`, `active`, `closed`, `reopened` (the values cloud-api writes or accepts). Reopen moves `closed` → `reopened`. Close is allowed from `draft`, `ready`, `active`, or `reopened` (else 409 `INVALID_STATE`; already `closed` is 409 `ALREADY_CLOSED`).

**Close after reopen.** Closing a `reopened` session creates a **new** immutable closure report (new `closureReportId`, new `sessionVersionClosed`). Prior reports are never rewritten or deleted, so a session can have more than one closure report over time. `Session.closureReportId` is the most recent report. Reopen returns the most recent report id (the close being reopened) with `closureReportUnchanged: true`. This is A2 as approved; no other policy is added.

**Version required.** `expectedVersion` is required on close, reopen, and secondary approvals. Omitted (or null) is **409 `VERSION_REQUIRED`**, the same pattern as `POST /memberships`, not 422. Present but not an integer ≥ 1 is 422 `VALIDATION`. Stale is 409 `STALE_VERSION`. (Resolve is unchanged: Backend returns 422 `VALIDATION` for a missing `expectedVersion` there, and this wave does not change that.)

**Sessionless cases.** `ExceptionCase.sessionId` is required and is a uuid **or JSON null** for a case with no session. Backend must return `null`, never `''`; an empty string is a defect and the schema rejects it. Create is unchanged: `CreateExceptionRequest.sessionId` stays required, and cloud-api create also requires it.

## B1 — Secondary review

`POST /exceptions/{exceptionId}/secondary-approvals`

Only for `custody_restriction` and `staff_disagreement` (else 409 `SECONDARY_REVIEW_NOT_APPLICABLE`).

The reviewer is the authenticated caller and must be a **different** person who **currently** holds `exception_operator` or `school_admin` at the same school. Naming `secondaryReviewerUserId` or `secondaryReviewerName` is not the gate (the P2-031a `SECONDARY_REVIEW` name check is withdrawn).

- Self-approval: 403 `SELF_APPROVAL_FORBIDDEN` when another eligible member exists.
- No other eligible member: 409 `NO_ELIGIBLE_REVIEWER` (blocked).
- No break-glass field.
- Approval binds `proposedResolution` + `evidenceRevision` (`proposalDigest`). A change invalidates prior approvals (409 `SECONDARY_APPROVAL_INVALID` on a later resolve that does not match).
- `authorizesResolution` is **false**. `c3Action` is `unsupported`.

This does **not** enable a C3 action. Resolve of these two types stays 422 `RESOLUTION_NOT_ALLOWED` even with a valid approval. The still-valid-approval requirement is specified so a later wave cannot skip it if an action ever becomes executable. It does not make one executable now.

Event: `exception.secondary_approved`.

## C3 — Resolution map

`allowedResolutions` contains only rows whose status is **executable**. `resolutionActions` is the one server-owned row for the case type (`ExceptionResolutionAction`). Attempting a blocked mapped resolution is 422 `RESOLUTION_ACTION_BLOCKED`. Attempting a resolution for an unsupported type, or any value not in `allowedResolutions`, is 422 `RESOLUTION_NOT_ALLOWED`. Missing workflow target on an executable row is 422 `WORKFLOW_TARGET_MISSING`.

None of these grant guardian authority, clear a custody restriction, confirm physical handoff, authorize exit, or mark collected. No signal write.

| Type | Resolution | Status | Underlying workflow |
|------|------------|--------|---------------------|
| `unreadable_plate` | `correct_misread_plate` | **blocked** | `POST /visits/{visitId}/resolve` exists, but the action requires approved evidence. D1 rejects non-empty refs (`EVIDENCE_REGISTRY_UNAVAILABLE`) and rejects empty or omitted refs (`EVIDENCE_REQUIRED`). No registry this wave. Do not weaken evidence to make this executable. |
| `mismatched_tag_plate` | `disassociate_false_observation` | **executable** (the only one) | `POST /visits/{visitId}/resolve` (`unknown: true`) using the case `visitId`. A recorded visit disassociation is the workflow result and is not repeated; otherwise the visit must be `detected` or `needs_resolution` (else 422 `WORKFLOW_TARGET_MISSING`). Evidence refs must be omitted or empty. |
| `duplicate_active_visit` | `reconcile_duplicate_visit` | **blocked** | No contracted reconcile-duplicate route. Visit resolve does not reconcile two active visits. `blockCode` `WORKFLOW_MISSING`. |
| `missing_student` | `retain_missing_student` | **blocked** | Specs/18 `POST /v1/dismissals/{id}/retain` is **absent** from OpenAPI. Not added here. `blockCode` `WORKFLOW_MISSING`. |
| `invalid_qr` | `reject_invalid_delegation` | **blocked** (P2-041b) | `POST /delegations/{delegationId}/revoke` is guardian-only. Chandra ruled staff actions must not go through guardian-only endpoints. No staff-permitted rejection workflow exists. `blockCode` `WORKFLOW_MISSING`, `underlyingWorkflow` null. |
| `late_parent` | `reschedule_pickup_method` | **blocked** (P2-041b) | `POST /pickup-plans/{studentId}/change-requests` is guardian-only (decide is school_admin; resolve is exception_operator only). Same ruling. No staff-permitted reschedule workflow exists and no late-parent endpoint is added. `blockCode` `WORKFLOW_MISSING`, `underlyingWorkflow` null. |
| `unknown_tag` | none | **unsupported** | No C3 resolution action. |
| `changed_driver` | none | **unsupported** | No C3 resolution action. |
| `custody_restriction` | none | **unsupported** | No C3 resolution action. B1 does not add one. |
| `stalled_vehicle` | none | **unsupported** | No C3 resolution action. |
| `overtaking` | none | **unsupported** | No C3 resolution action. |
| `staff_disagreement` | none | **unsupported** | No C3 resolution action. B1 does not add one. |

### Blocked C3 actions (this wave)

1. `correct_misread_plate` — approved evidence is required and no evidence registry exists (D1). Both non-empty and empty/omitted refs fail.
2. `reconcile_duplicate_visit` — underlying reconcile-duplicate workflow is not in OpenAPI.
3. `retain_missing_student` — `POST /dismissals/{dismissalId}/retain` is not in OpenAPI.
4. `reject_invalid_delegation` (P2-041b) — only route is guardian-only revoke.
5. `reschedule_pickup_method` (P2-041b) — only route is guardian-only change-requests.

### Visit disassociation (P2-041b, as built in Backend P2-042)

`POST /visits/{visitId}/resolve` with `unknown: true` and no `selectedVehicleId` records a visit disassociation and writes a `visit_disassociate_observation` audit. Roles unchanged (`rcc_operator`, `exception_operator`).

- `Visit.disassociated` (boolean) and `Visit.disassociation` (`VisitDisassociation` or null: `disassociationId`, `visitId`, `actorId`, `disassociatedAt`, `visitVersion`, consts `resolvesException`/`marksCollected`/`authorizesExit` = false).
- `ExceptionCase.visitDisassociation` (`ExceptionVisitDisassociation` or null: `disassociationId`, `visitId`, `actorId`, `disassociatedAt`, const `resolvesException` = false).

Disassociation is not exception resolution. The case stays unresolved until a separate `exception_operator` resolve.

### Hold responsible staff (A2, P2-041b)

`POST /dismissals/{dismissalId}/hold` (specs/04 route, roles unchanged: `pickup_staff`, `rcc_operator`) accepts optional `responsibleStaffId` (active staff at the school, else 422 `RESPONSIBLE_STAFF_INVALID`) and returns it (nullable). This is the named staff checked by close (409 `HELD_STAFF_REQUIRED`). Naming does not release, retain, or collect.

### Error codes and status (P2-041b, matches Backend)

| Code | Status | Route(s) |
|------|--------|----------|
| `RESOLUTION_FORBIDDEN` | 422 | resolve (forbidden or non-enum `resolution`); secondary-approvals (forbidden or non-string `proposedResolution`) |
| `RESOLUTION_NOT_ALLOWED` | 422 | resolve (unsupported type, or value not in `allowedResolutions`) |
| `RESOLUTION_ACTION_BLOCKED` | 422 | resolve (mapped action is blocked) |
| `WORKFLOW_TARGET_MISSING` | 422 | resolve (`disassociate_false_observation` with no case visit, visit outside the case session, or visit not resolvable and not already disassociated) |
| `SELF_APPROVAL_FORBIDDEN` | 403 | secondary-approvals (caller is the proposer and another eligible reviewer exists) |
| `NO_ELIGIBLE_REVIEWER` | 409 | secondary-approvals (caller is the proposer and nobody else currently holds `exception_operator` or `school_admin`) |
| `VERSION_REQUIRED` | 409 | close, reopen, secondary-approvals (P2-041c; `expectedVersion` omitted). Same as memberships. |

## D1 — Evidence refs

No evidence registry this wave. Do not invent one.

- Non-empty `evidenceRefs` / `evidenceIds` on create, resolve, or secondary approval: 422 `EVIDENCE_REGISTRY_UNAVAILABLE`. Refs are not stored.
- When the resolution requires approved evidence (`correct_misread_plate` only): omitted or empty refs are 422 `EVIDENCE_REQUIRED`.
- Do not weaken either rule to make a C3 action executable.

Cloud-api today rejects non-empty refs as `EVIDENCE_UNVERIFIED`. That code is **not** this contract. Backend must adopt `EVIDENCE_REGISTRY_UNAVAILABLE` when it implements P2-041. This task does not change cloud-api.

## E1 — No narrative storage

No narrative storage and no client-supplied custody text. Create, resolve, close, reopen, secondary approval, and `MeResponse` do not accept `restrictionDetail`, `custodyNarrative`, `custodyText`, or `narrative` (`additionalProperties: false`).

If `restrictionDetail` remains on an exception read, it was not stored from this API, is not authoritative for release, and must not clear a restriction or permit release. The minimum permitted blocked facts are case status and responsible owner. Missing narrative must not remove a restriction or permit release. **D08 stays open.** No custody-narrative API is added.

## What this wave does not do

- Does not close RG-016 or SEC-004.
- Does not implement cloud-api, RCC, or database migrations.
- Does not change Oak seed roles.
- Does not add retain (Backend has `POST /v1/dismissals/{id}/retain`, but it stays out of this contract and `retain_missing_student` stays blocked), an evidence registry, a reconciliation-report resource, a client role switcher, or a live-signal toggle.
