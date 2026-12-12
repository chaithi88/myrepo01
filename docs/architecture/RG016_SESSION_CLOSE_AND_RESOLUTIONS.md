# RG-016 session close, secondary review, and resolution map (P2-041)

Contract only. Local synthetic data. **RG-016 is not closed.** SEC-004 stays open. Simulated G1 is unchanged. No live-school use, no real messaging, no live hardware, no evidence registry, no custody-narrative API.

This document freezes Chandra's approved choices A2, B1, C3, D1, and E1. **P2-048a** adds two rules Chandra approved at 2:34 PM CT on 2026-10-09 for the local synthetic build only: disassociated visits are rejected at handoff and Enhanced reserve/commit, and exception owner assign/reassign is contracted (see the P2-048a section below). **P2-041d** contracts Backend P2-042b/d as built (`db97209`): the server-owned B1 proposal flow, the read-only secondary-review state, nullable `sessionId` on exception events, the B1/A2/batch error codes, and the known outbox envelope gap. No policy change. **P2-041c** freezes Coordinator rulings on `VERSION_REQUIRED`, the `reopened` status and close-after-reopen reports, and nullable `ExceptionCase.sessionId`. **P2-041b** aligns it to Backend P2-042 (`2933d60`): `invalid_qr` and `late_parent` are blocked for staff, and the visit disassociation and hold fields Backend returns are now contracted. No policy change. It does not add product policy beyond those choices and the specs they name (specs/03 end of session, specs/18 close and retain). Cloud-api, RCC, and the Oak seed are not modified here.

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
- Visits and batch occupancy are reconciled on authoritative rows (409 `RECONCILIATION_INCOMPLETE`). `reconciliationReportId` is stored on the report and is **not** proof. This wave does **not** add a reconciliation-report resource and does not define a new occupancy formula. As built (P2-042d, contracted P2-041d): every session visit must be `exited` or `cancelled` and every session batch `closed`, checked inside the close transaction; a client-typed id cannot bypass it.
- Each unresolved case (`open`, `in_progress`, `pending_secondary`, `deferred`) has a named owner and one acknowledgement with case id, reason for remaining open, and next follow-up (409 `ACKNOWLEDGEMENT_INCOMPLETE`). The server stamps acknowledging actor and timestamp from the authenticated school_admin. A client-supplied actor is rejected.

An acknowledgement must not clear a hold, resolve the case, or mark a student collected (`clearsHold`, `resolvesCase`, `marksCollected` are false). Closing does not delete open follow-up exceptions.

Close and reopen are each **one transaction** (P2-041d, as built): precondition reads, writes, integrity checks, audit, and outbox commit together or not at all.

Success returns an **immutable** `SessionClosureReport`. Reopen is a separate audit and must not replay commands, restore consumed authorizations, change handoff status, or rewrite that report (response constants).

Events: `session.closed`, `session.reopened`.

### P2-041c freezes (Coordinator rulings, matches Backend P2-042)

**Session status.** `Session.status` is `SessionStatus`: `draft`, `ready`, `active`, `closed`, `reopened` (the values cloud-api writes or accepts). Reopen moves `closed` → `reopened`. Close is allowed from `draft`, `ready`, `active`, or `reopened` (else 409 `INVALID_STATE`; already `closed` is 409 `ALREADY_CLOSED`).

**Close after reopen.** Closing a `reopened` session creates a **new** immutable closure report (new `closureReportId`, new `sessionVersionClosed`). Prior reports are never rewritten or deleted, so a session can have more than one closure report over time. `Session.closureReportId` is the most recent report. Reopen returns the most recent report id (the close being reopened) with `closureReportUnchanged: true`. This is A2 as approved; no other policy is added.

**Version required.** `expectedVersion` is required on close, reopen, and secondary approvals. Omitted (or null) is **409 `VERSION_REQUIRED`**, the same pattern as `POST /memberships`, not 422. Present but not an integer ≥ 1 is 422 `VALIDATION`. Stale is 409 `STALE_VERSION`. (Resolve is unchanged: Backend returns 422 `VALIDATION` for a missing `expectedVersion` there, and this wave does not change that.)

**Sessionless cases.** `ExceptionCase.sessionId` is required and is a uuid **or JSON null** for a case with no session. Backend must return `null`, never `''`; an empty string is a defect and the schema rejects it. Create is unchanged: `CreateExceptionRequest.sessionId` stays required, and cloud-api create also requires it.

## B1 — Secondary review

Only for `custody_restriction` and `staff_disagreement` (else 409 `SECONDARY_REVIEW_NOT_APPLICABLE`).

The reviewer is the authenticated caller and must be a **different** person who **currently** holds `exception_operator` or `school_admin` at the same school. Naming `secondaryReviewerUserId` or `secondaryReviewerName` is not the gate (the P2-031a `SECONDARY_REVIEW` name check is withdrawn). No break-glass (422 `BREAK_GLASS_FORBIDDEN`). `authorizesResolution` is **false** and `c3Action` is `unsupported` everywhere.

This does **not** enable a C3 action. Resolve of these two types stays 422 `RESOLUTION_NOT_ALLOWED` even with a valid approval. The resolve gate is specified so a later wave cannot skip it if an action ever becomes executable. It does not make one executable now.

### Proposal flow (P2-041d, as built in Backend P2-042d)

The approval is tied to a **specific server-owned proposal** and its evidence revision. Neither the approver nor the proposer supplies a revision.

1. **Propose** — `POST /exceptions/{exceptionId}/resolution-proposals`, **`exception_operator` only** (the role that may resolve; no new role). Body `{expectedVersion, proposedResolution, evidenceIds?}`. Returns 201 `{proposal, audit}` (`ResolutionProposalResponse`). The server assigns `proposalId`, `revision` (1, 2, … per case), `evidenceRevision` (`r<revision>:evidence:none` this wave, since D1 keeps the evidence set empty), and `proposalDigest` (over exception id, proposal id, proposer, resolution, revision, evidence revision). A new proposal **supersedes** the prior current proposal and **invalidates every approval** on the case. The case version is bumped; status is unchanged. Audit action `exception_resolution_proposal`. **No event is emitted** and no proposal event is contracted.
2. **Approve** — `POST /exceptions/{exceptionId}/secondary-approvals`, `exception_operator` or `school_admin`. Body **`{expectedVersion, proposalId}`** (plus optional empty `evidenceIds`). The old `proposedResolution` / `evidenceRevision` body fields are removed: sending `proposedResolution`, `proposerUserId`, or `proposalDigest` is 422 `PROPOSAL_SERVER_OWNED`; sending `evidenceRevision` is 422 `EVIDENCE_REVISION_SERVER_OWNED`. The `SecondaryApproval` response adds **`proposalId`** and **`proposalRevision`**, and echoes the stored `proposedResolution`, `evidenceRevision`, `proposalDigest`, and `proposerUserId`. Emits `exception.secondary_approved`.
3. **Read** — `GET /exceptions/{exceptionId}/secondary-review`, exception read roles (`exception_operator`, `rcc_operator`, `school_admin`). Returns `SecondaryReviewState`: `currentProposal` (or null), `proposalHistory[]` with `supersededAt`, `approvals[]` with `proposalId`, `proposalRevision`, `boundToCurrentRevision`, `valid`, `invalidatedAt`, `reviewerStillEligible`, plus `approvedForCurrentRevision` and const `authorizesResolution: false`. It is a separate read; `ExceptionCase` gains no B1 fields. Approvals made before migration 0014 have null `proposalId`/`proposalRevision` and are never valid.

**Separation.** The approver must not be the proposer, the case creator, or the current case owner: 403 `SELF_APPROVAL_FORBIDDEN`. This check runs **before** eligibility, so a conflicted caller gets 403 even when nobody else is eligible. A caller without a current eligible membership is 403 `ROLE_DENIED`. `NO_ELIGIBLE_REVIEWER` (409) remains for a non-conflicted caller when no independent reviewer exists; it is practically unreachable because such a caller is one.

**Resolve gate** (not reachable this wave; see above). Requires the current proposal for the same `resolution` and a still-valid approval bound to that `proposalId`, revision, and digest, by a reviewer who is independent (not proposer, creator, or owner) and still eligible. Approvals that exist but no longer match the current proposal are 409 `SECONDARY_APPROVAL_STALE`. No proposal or no approval is 409 `SECONDARY_APPROVAL_REQUIRED`. A different resolution, a tampered stored proposal, or no independent eligible approval is 409 `SECONDARY_APPROVAL_INVALID`. If the only independent approver is the resolver, 403 `RESOLVER_IS_APPROVER`. If the approver later becomes the case owner, the approval stops counting.

Owner assignment on an existing case is contracted in **P2-048a** (`POST /exceptions/{exceptionId}/owner`; see below). Ownership grants no ability to approve one's own secondary review: the separation rule above still applies to whoever is the current owner, and reassignment does not change it. **P2-059a (Chandra, 3:28 PM CT 2026-10-09):** a reassignment (case already had an owner, new owner differs) invalidates (**P2-059c widens this to any ownership change, including the first assignment**) every still-valid approval on the case (`valid` false, `invalidatedAt` = assignment time; rows kept, never deleted); a fresh approval is needed and resolve without one is 409 `SECONDARY_APPROVAL_STALE`. See the P2-059a section.

Event: `exception.secondary_approved`.

## C3 — Resolution map

`allowedResolutions` contains only rows whose status is **executable**. `resolutionActions` is the one server-owned row for the case type (`ExceptionResolutionAction`). Attempting a blocked mapped resolution is 422 `RESOLUTION_ACTION_BLOCKED`. Attempting a resolution for an unsupported type, or any value not in `allowedResolutions`, is 422 `RESOLUTION_NOT_ALLOWED`. Missing workflow target on an executable row is 422 `WORKFLOW_TARGET_MISSING`.

None of these grant guardian authority, clear a custody restriction, confirm physical handoff, authorize exit, or mark collected. No signal write.

| Type | Resolution | Status | Underlying workflow |
|------|------------|--------|---------------------|
| `unreadable_plate` | `correct_misread_plate` | **blocked** | `POST /visits/{visitId}/resolve` exists, but the action requires approved evidence. D1 rejects non-empty refs (`EVIDENCE_REGISTRY_UNAVAILABLE`) and rejects empty or omitted refs (`EVIDENCE_REQUIRED`). No registry this wave. Do not weaken evidence to make this executable. |
| `mismatched_tag_plate` | `disassociate_false_observation` | **executable** (the only one) | `POST /visits/{visitId}/resolve` (`unknown: true`) using the case `visitId`. A recorded visit disassociation is the workflow result and is not repeated; otherwise the visit must be `detected` or `needs_resolution` (else 422 `WORKFLOW_TARGET_MISSING`). Evidence refs must be omitted or empty. |
| `duplicate_active_visit` | `reconcile_duplicate_visit` | **blocked** | No contracted reconcile-duplicate route. Visit resolve does not reconcile two active visits. `blockCode` `WORKFLOW_MISSING`. |
| `missing_student` | `retain_missing_student` | **blocked** | No approved exception-resolution workflow. P2-048i contracts the existing dismissal action `POST /dismissals/{dismissalId}/retain` as built (`pickup_staff`, `rcc_operator`), but it is not a C3 workflow: nothing links a `missing_student` case to it, and `exception_operator` has no retain access. `blockCode` `WORKFLOW_MISSING`, `underlyingWorkflow` null. |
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
3. `retain_missing_student` — no approved exception-resolution workflow. The dismissal retain route is contracted since P2-048i, but it is not that workflow and `exception_operator` cannot call it.
4. `reject_invalid_delegation` (P2-041b) — only route is guardian-only revoke.
5. `reschedule_pickup_method` (P2-041b) — only route is guardian-only change-requests.

### Visit disassociation (P2-041b, as built in Backend P2-042)

`POST /visits/{visitId}/resolve` with `unknown: true` and no `selectedVehicleId` records a visit disassociation and writes a `visit_disassociate_observation` audit. Roles unchanged (`rcc_operator`, `exception_operator`).

- `Visit.disassociated` (boolean) and `Visit.disassociation` (`VisitDisassociation` or null: `disassociationId`, `visitId`, `actorId`, `disassociatedAt`, `visitVersion`, consts `resolvesException`/`marksCollected`/`authorizesExit` = false).
- `ExceptionCase.visitDisassociation` (`ExceptionVisitDisassociation` or null: `disassociationId`, `visitId`, `actorId`, `disassociatedAt`, const `resolvesException` = false).

Disassociation is not exception resolution. The case stays unresolved until a separate `exception_operator` resolve.

### Hold responsible staff (A2, P2-041b)

`POST /dismissals/{dismissalId}/hold` (specs/04 route, roles unchanged: `pickup_staff`, `rcc_operator`) accepts optional `responsibleStaffId` (active staff at the school, else 422 `RESPONSIBLE_STAFF_INVALID`) and returns it (nullable). This is the named staff checked by close (409 `HELD_STAFF_REQUIRED`). Naming does not release, retain, or collect.

### Error codes and status (P2-041b and P2-041d, matches Backend)

| Code | Status | Route(s) |
|------|--------|----------|
| `RESOLUTION_FORBIDDEN` | 422 | resolve (forbidden or non-enum `resolution`). P2-041d: no longer on secondary-approvals (`proposedResolution` there is now `PROPOSAL_SERVER_OWNED`); see resolution-proposals below |
| `RESOLUTION_NOT_ALLOWED` | 422 | resolve (unsupported type, or value not in `allowedResolutions`) |
| `RESOLUTION_ACTION_BLOCKED` | 422 | resolve (mapped action is blocked) |
| `WORKFLOW_TARGET_MISSING` | 422 | resolve (`disassociate_false_observation` with no case visit, visit outside the case session, or visit not resolvable and not already disassociated) |
| `REASON_REQUIRED` | 422 | resolve (`reason` missing, not a string, or blank). Frozen in P2-041d to match the server; not `VALIDATION`. Missing `expectedVersion` on resolve stays 422 `VALIDATION`. |
| `SELF_APPROVAL_FORBIDDEN` | 403 | secondary-approvals (caller is the proposer, the case creator, or the current case owner; P2-041d: precedes `NO_ELIGIBLE_REVIEWER`) |
| `NO_ELIGIBLE_REVIEWER` | 409 | secondary-approvals (non-conflicted caller, and nobody independent currently holds `exception_operator` or `school_admin`; practically unreachable) |
| `VERSION_REQUIRED` | 409 | close, reopen, secondary-approvals (P2-041c), resolution-proposals (P2-041d); `expectedVersion` omitted. Same as memberships. Resolve stays 422 `VALIDATION`. |
| `PROPOSAL_SERVER_OWNED` | 422 | secondary-approvals (body sent `proposedResolution`, `proposerUserId`, or `proposalDigest`) |
| `EVIDENCE_REVISION_SERVER_OWNED` | 422 | secondary-approvals (body sent `evidenceRevision`); resolution-proposals (body sent `evidenceRevision`, `revision`, or `proposalDigest`) |
| `PROPOSAL_NOT_FOUND` | 404 | secondary-approvals (`proposalId` not stored on this exception) |
| `PROPOSAL_SUPERSEDED` | 409 | secondary-approvals (proposal replaced by a newer revision; re-checked in the write transaction) |
| `SECONDARY_APPROVAL_STALE` | 409 | resolve B1 gate (approvals exist but none is bound to the current proposal revision; not reachable this wave) |
| `RESOLVER_IS_APPROVER` | 403 | resolve B1 gate (only independent approver is the resolver; not reachable this wave) |
| `SECONDARY_APPROVAL_REQUIRED` / `SECONDARY_APPROVAL_INVALID` | 409 | resolve B1 gate (not reachable this wave); `SECONDARY_APPROVAL_INVALID` also on secondary-approvals when the stored proposal digest no longer matches |
| `VISIT_DISASSOCIATED` | 409 | `POST /batches`, `POST /batches/{batchId}/stage`, `POST /batches/{batchId}/authorize-exit` (the visit has a recorded disassociation; eligibility only, visit state unchanged; P2-041e). P2-048a adds `POST /dismissals/{dismissalId}/handoff`, `POST /delegations/{delegationId}/reserve-release`, and `POST /delegations/{delegationId}/commit-consumption` (handoff and authorization state unchanged). P2-059a adds `POST /dismissals/{dismissalId}/confirm-physical-handoff` (writes nothing; no automatic hold). P2-099 adds `POST /batches/{batchId}/lock` (same check and order as stage; contracted P2-097f). |
| `OWNER_NOT_ELIGIBLE` | 422 | `POST /exceptions/{exceptionId}/owner` (owner does not hold `school_admin` or `exception_operator` through an active membership at the exception's school, or the account is deactivated; P2-048a, narrowed by P2-059a) |
| `OWNER_UNCHANGED` | 409 | `POST /exceptions/{exceptionId}/owner` (`ownerUserId` is already the owner; nothing written; P2-059a) |
| `SESSION_CLOSED` | 409 | `POST /exceptions/{exceptionId}/owner` (case session is `closed`; `reopened` is not closed; P2-059a) |
| `VISIT_REQUIRED` | 422 | `POST /delegations/{delegationId}/reserve-release` (`visitId` missing or null; P2-059a) |
| `VISIT_MISMATCH` | 409 | `POST /delegations/{delegationId}/reserve-release` and `commit-consumption` (visit not linked to the delegation's student; P2-059a); already on `POST /dismissals/{dismissalId}/handoff` as built |
| `RESERVATION_VISIT_MISSING` | 409 | `POST /delegations/{delegationId}/commit-consumption` (reservation has no visit; P2-059a) |
| `VISIT_ALREADY_BATCHED` | 409 | `POST /batches` (a listed visit is already assigned to a batch; P2-041e, as built in Backend P2-042f) |
| `RECONCILIATION_INCOMPLETE` | 409 | close (a session visit not `exited`/`cancelled` or a batch not `closed`; a client id cannot bypass it) |
| `RESOLUTION_FORBIDDEN` | 422 | resolution-proposals (forbidden or non-string `proposedResolution`; a non-enum string there is 422 `VALIDATION`) |

P2-048a supersedes the earlier note that handoff and Enhanced reserve/commit were an open decision: they now reject a disassociated visit (see the P2-048a section). `POST /batches/{batchId}/lock` stayed without it (Coordinator ruling) until Backend P2-099 added the check (`c1ff2c8`; contracted P2-097f).

## D1 — Evidence refs

No evidence registry this wave. Do not invent one.

- Non-empty `evidenceRefs` / `evidenceIds` on create, resolve, resolution proposal, or secondary approval: 422 `EVIDENCE_REGISTRY_UNAVAILABLE`. Refs are not stored.
- When the resolution requires approved evidence (`correct_misread_plate` only): omitted or empty refs are 422 `EVIDENCE_REQUIRED`.
- Do not weaken either rule to make a C3 action executable.

Cloud-api today rejects non-empty refs as `EVIDENCE_UNVERIFIED`. That code is **not** this contract. Backend must adopt `EVIDENCE_REGISTRY_UNAVAILABLE` when it implements P2-041. This task does not change cloud-api.

## E1 — No narrative storage

No narrative storage and no client-supplied custody text. Create, resolve, close, reopen, secondary approval, and `MeResponse` do not accept `restrictionDetail`, `custodyNarrative`, `custodyText`, or `narrative` (`additionalProperties: false`).

If `restrictionDetail` remains on an exception read, it was not stored from this API, is not authoritative for release, and must not clear a restriction or permit release. The minimum permitted blocked facts are case status and responsible owner. Missing narrative must not remove a restriction or permit release. **D08 stays open.** No custody-narrative API is added.

## Events (P2-041d)

`exception.secondary_approved` and `exception.resolved` payload `sessionId` is a uuid **or null** (a case with no session), matching `ExceptionCase.sessionId`. The empty string is rejected. Fixtures: `*.no-session.payload.json` (accepted) and `*.empty-session-id.invalid.payload.json` (rejected).

Emitted payloads were checked against the schemas on `db97209`:

| Event | Result |
|-------|--------|
| `session.closed` | Matches (Backend P2-042b test validates the real outbox payload against this schema). |
| `session.reopened` | Matches (same test). |
| `exception.secondary_approved` | Matches. Fields come from the stored proposal. The payload does **not** carry `proposalId` / `proposalRevision` (the digest binds them); not added this wave. |
| `exception.resolved` | **Drift, aligned.** Backend emits four extra const-false fields: `clearsCustodyRestriction`, `confirmsPhysicalHandoff`, `authorizesExit`, `marksCollected`. The schema was `additionalProperties: false` and rejected them. They restate C3 policy (resolution never does any of these), so they are now required `const: false` properties. Nothing was loosened. |

No proposal event and no bare `exception.assigned` event exist or are contracted. P2-048a adds `exception.owner_assigned` (see below).

### Known gap: outbox envelope

Backend's `outbox_event` row does **not** store `schemaVersion`, `occurredAt`, `source`, `actorId`, or `correlationId`, which `event-envelope.schema.json` requires. A full envelope cannot be rebuilt from the outbox today. A session-less exception event also has `outbox_event.session_id` NULL, while the envelope requires a non-empty `sessionId`. The envelope schema is **unchanged** this wave; this is recorded as a known gap only. A decision is needed (assemble the envelope in a publisher, or add outbox columns). The null-session fixtures are therefore payload-only.

## What this wave does not do

- Does not close RG-016 or SEC-004.
- Does not implement cloud-api, RCC, or database migrations.
- Does not change Oak seed roles.
- Does not add a proposal event, a bare `exception.assigned` event, or envelope columns. (The owner-assign route and `exception.owner_assigned` were added by P2-048a.)
- Does not unblock `retain_missing_student` (P2-048i contracts the existing dismissal retain route as built; the C3 action stays blocked), and does not add an evidence registry, a reconciliation-report resource, a client role switcher, or a live-signal toggle.

## P2-048a — Disassociated visits at handoff/reserve/commit, and exception owner assign

Chandra approved both rules at 2:34 PM CT on 2026-10-09, **for the local synthetic build only**. RG-016 and SEC-004 stay open. G1 is unchanged. Nothing beyond these rules is encoded.

### 1. Disassociated visits

| Route | Result |
|-------|--------|
| `POST /dismissals/{dismissalId}/handoff` (electronic release authorization) | 409 `VISIT_DISASSOCIATED` |
| `POST /delegations/{delegationId}/reserve-release` (Enhanced reserve) | 409 `VISIT_DISASSOCIATED` |
| `POST /delegations/{delegationId}/commit-consumption` (Enhanced commit) | 409 `VISIT_DISASSOCIATED` |

- Meaning: the visit has a recorded disassociation (same wording as P2-041e).
- The check runs again at the actual state-changing step. A disassociation recorded after a reservation is caught at commit: commit rejects even though reserve succeeded.
- A rejection leaves handoff and authorization state unchanged: no consumption, no `releaseCommitId`, no handoff status change. No reservation-expiry behavior is defined here.
- No automatic re-link and no restored authorization.
- **Known limitation:** no approved re-link workflow exists, so a disassociated visit stays blocked at these steps.
- Not added to `POST /batches/{batchId}/lock` (Coordinator ruling).
- ~~Not added to `POST /dismissals/{dismissalId}/confirm-physical-handoff`~~ **Superseded by P2-059a (Chandra, 3:28 PM CT):** confirm-physical-handoff now rejects a disassociated visit with 409 `VISIT_DISASSOCIATED` and writes nothing (no state transition, no automatic hold); the student remains under staff supervision until staff act.
- No other Enhanced reserve/commit path exists in OpenAPI.

### 2. Exception owner assign/reassign

`POST /exceptions/{exceptionId}/owner` (`assignExceptionOwner`). `X-School-Id` and `Idempotency-Key` required.

- **Roles:** only `school_admin` or `exception_operator` with a membership at the exception's school. Every other role, including `rcc_operator`, is 403 `ROLE_DENIED`. Oak `userOakRcc` is not elevated. Unknown or other-school case: 404 `NOT_FOUND`.
- **Body** (`AssignExceptionOwnerRequest`, `additionalProperties: false`): `{expectedVersion: integer >= 1, ownerUserId: uuid, reason: string minLength 1}`.
- **Owner eligibility (P2-059a; supersedes the P2-048a any-staff-role rule):** `ownerUserId` must hold `school_admin` or `exception_operator` through an active membership at the same school, with `app_user.deactivated_at` null, else 422 `OWNER_NOT_ELIGIBLE`.
- **Version:** omitted `expectedVersion` is 409 `VERSION_REQUIRED` (as close/reopen/secondary-approvals); mismatch is 409 `STALE_VERSION`. Success bumps the case version.
- **Reason:** missing or blank is 422 `REASON_REQUIRED`. Other malformed fields are 422 `VALIDATION`.
- **Response 200** (`AssignExceptionOwnerResponse`): `{exception, assignment, audit}`. `exception` is the updated `ExceptionCase` (`ownerUserId`, `ownerName`, `version`). `assignment` is `ExceptionOwnerAssignment`: `previousOwnerUserId` (uuid or null), `newOwnerUserId`, `actorId`, `assignedAt`, `reason`, and const-false `grantsRoles`, `grantsReleaseAuthority`, `permitsSelfSecondaryApproval`. `audit` is `ServerAudit` with action `exception_owner_assign`, entityType `exception_case`, `beforeState` = previous owner, `afterState` = new owner, `occurredAt` = time, `reason` required.
- **Ownership grants nothing else:** no roles, no release authority, and no ability to approve one's own secondary review. B1 already rejects the current owner as approver (403 `SELF_APPROVAL_FORBIDDEN`) and drops an approval whose approver becomes owner; reassignment does not change that. Assignment does not resolve the case, clear a hold or custody restriction, confirm handoff, authorize exit, mark collected, or write signal state. No custody narrative (E1). No bay fields.
- Create's existing optional `ownerUserId` is unchanged apart from the P2-059a eligibility rule (still 422 `OWNER_NOT_STAFF`).

**Event `exception.owner_assigned`** (`events/exception-owner-assigned.payload.schema.json`): `exceptionId`, `schoolId`, `sessionId` (uuid or null, never `''`), `previousOwnerUserId` (uuid or null), `newOwnerUserId`, `actorId`, `actorRole` (`school_admin` | `exception_operator`), `reason`, `assignedAt`, and const-false `grantsRoles`, `grantsReleaseAuthority`, `permitsSelfSecondaryApproval`. Fixtures: `exception-owner-assigned.event.json` (full envelope), `.no-session.payload.json` (accepted), `.empty-session-id.invalid.payload.json` and `.grants-release.invalid.payload.json` (rejected). The outbox envelope gap above applies here too: a session-less owner event is payload-only.

**Resolved by P2-059a (Chandra, 3:28 PM CT 2026-10-09):** all six questions below are now decided; see the P2-059a section. Original list: assignment on a resolved case; reassigning to the current owner; notifications; owner set at create time beyond the existing field; whether assignment affects a pending B1 approval beyond the existing owner-separation rule; whether `confirm-physical-handoff` should also reject a disassociated visit.


## P2-050c — Hold/retain detail on dismissal read surfaces

Teacher (P2-050) found that the list, snapshot, and SSE surfaces drop hold/retain detail that only the hold and retain action responses carry. Contract only; no policy change.

### Surfaces (all share one row schema)

| Surface | OpenAPI | Row schema |
| --- | --- | --- |
| `GET /dismissals?sessionId=` | added `listDismissals` → `DismissalListResponse` | `dismissals[]: DismissalRow` |
| `GET /sessions/{sessionId}/snapshot` | added `getSessionSnapshot` → `SessionSnapshot` (etag / If-None-Match / 304) | `dismissals[]: DismissalRow` |
| `GET /sessions/{sessionId}/events` (SSE) | added `streamSessionEvents`, `text/event-stream`; `x-sse-events`: `hello` → `SessionEventsHello`, `snapshot` → `SessionSnapshot`, `ping` → `SessionPing` | via `SessionSnapshot` |

None of the three was in OpenAPI before. They are contracted minimally, as cloud-api serves them (`dismissalService.listDismissals` / `toDto`, `snapshotService.getSessionSnapshot`, `sessionEventsService`). Roles and classroom scoping are as built and unchanged. `SessionSnapshot.visits` and `.batches` items are left as plain objects and are not frozen or redesigned here.

### `DismissalRow`

Required (cloud-api `toDto` as built): `dismissalId`, `sessionId`, `schoolId`, `studentId`, `visitId` (uuid|null), `state` (`StudentDismissalState`), `releaseCommitId` (string|null), `version`, `classroomId` (string|null). `additionalProperties: false`.

Optional hold detail, same meaning as `HoldDismissalResponse` (held) and the cloud-api retain action response (retained):

| Field | Type | Source |
| --- | --- | --- |
| `disposition` | `DismissalHoldDisposition`: `held` \| `retained` | hold / retain action |
| `reason` | string \| null | operational reason recorded by the hold or retain action |
| `safeDisposition` | string (minLength 1) \| null, retained only | retain action `safeDisposition`; cloud-api has no enum (required non-blank free string), so none is defined |
| `responsibleStaffId` | uuid \| null | held: `student_dismissal.held_responsible_staff_id`; retained: staff named on the retain action |

Consistency rules (enforced in the schema):
- `disposition: held` only with `state: held`; `disposition: retained` only with `state: dismissed_other_method`.
- Rows in any other state carry none of the four fields.
- `reason`, `safeDisposition` or `responsibleStaffId` present ⇒ `disposition` present.
- `safeDisposition` is absent or null on held rows.
- A held/retained row may omit the detail (e.g. recorded before the detail was persisted). Clients show it as unavailable and never invent it.

**E1.** `reason` is an operational reason, not a custody narrative. It is not authoritative for release and never clears a custody restriction. No reason values or fixed reason list are defined; that remains an open decision.

**Retain.** Since P2-048i, `POST /dismissals/{dismissalId}/retain` is contracted as built and returns a retained `DismissalRow` (`RetainDismissalResponse`). `retain_missing_student` stays blocked (`WORKFLOW_MISSING`). Reading these fields authorizes nothing.

Unchanged: exception_operator-only resolve, school_admin-only memberships, close/reopen, P2-048a owner route, D1/E1, no bay fields, no signal writes.

### Backend drift (P2-050c, against 7b62ac9)
- `toDto` serves none of the four fields on any of the three surfaces. Today's rows still validate, because the fields are optional; they just lack the detail.
- Persistence: hold `reason` is written only to `audit_event.reason`. Retain `reason`, `safeDisposition` and `responsibleStaffId` exist only inside a concatenated audit string. `held_responsible_staff_id` is stored but not served. Backend needs to persist and serve these to fill the rows.
- Retain checks `responsibleStaffId` for any active membership at the school, while hold requires an active staff role. That predates this task and is not changed by the contract. (Superseded: since Backend P2-050d retain uses hold's exact check, 422 `RESPONSIBLE_STAFF_INVALID`; see P2-048i.)

## P2-048e — Read-only eligible-owner list for the owner route

RCC (P2-048a owner assign) had no read route for same-school staff, so it could not offer owners. Contract only; no policy change. Eligibility policy is not changed or narrowed here.

### Route

`GET /exceptions/{exceptionId}/eligible-owners` (`listEligibleExceptionOwners`; served under `/v1`). Parameters: `X-School-Id`, `exceptionId`. No Idempotency-Key and no body (read-only). Writes nothing, emits no event, writes no audit row.

- **Callers:** only `school_admin` or `exception_operator` with a membership at the exception's school, the same callers as `POST /exceptions/{exceptionId}/owner`. Everyone else (including `rcc_operator`) is 403 `ROLE_DENIED`. Oak `userOakRcc` is not elevated. Unknown or other-school case is 404 `NOT_FOUND`. Unauthenticated is 401.
- **Same eligibility function.** `eligibleOwners` is exactly the set of users the owner route would accept as `ownerUserId` for this case, from the same server eligibility function. The list and the owner route must never disagree: a listed user must not get 422 `OWNER_NOT_ELIGIBLE`, and an accepted user must be listed. The only exception is a change in the meantime; the write-time version and eligibility checks still catch that.
- **Eligibility policy (P2-059a, Chandra 3:27 PM CT 2026-10-09):** only `school_admin` or `exception_operator` with an active membership at the exception's school and `app_user.deactivated_at` null. The list follows it because it calls the same eligibility function. Oak `userOakRcc` (`rcc_operator`) is not listed. Resolved or closed cases: unchanged (open question whether to return `[]` or 409).
- **Current owner:** included if, and only if, the eligibility function accepts them. No exclusion rule is defined.
- **Empty list** is valid: no eligible owner exists, and RCC shows that.
- No ordering, paging, or filters are guaranteed. Any stable order is non-normative.
- **Being listed grants nothing:** no roles, no release authority, no self-approval of secondary review, no ownership until a successful `POST .../owner`. Ownership still grants none of these (P2-048a). No custody narrative (E1). No bay fields.

### Schemas

- `EligibleExceptionOwnersResponse` (`additionalProperties: false`): `{ eligibleOwners: EligibleExceptionOwner[] }`, may be empty.
- `EligibleExceptionOwner` (`additionalProperties: false`): `userId` (uuid), `displayName` (string | null, typed like `ExceptionCase.ownerName`), `roles` (`StaffRole[]`, unique; the user's staff roles at this school, informational, not an eligibility rule). No email, phone, address, or other contact details.

Fixtures: `eligible-owners.response.json`, `eligible-owners.empty.response.json` (accepted); `eligible-owners.email.invalid.json`, `eligible-owners.guardian-role.invalid.json` (rejected).

Unchanged: exception_operator-only resolve and proposals, school_admin-only memberships, close/reopen, the P2-048a owner route, D1/E1, retain blocked, P2-050c dismissal rows, no bay fields, no signal writes.

### Backend notes (P2-048e, against 712e9b4; not edited)
- The route does not exist in cloud-api yet.
- The owner route's eligibility check is `staffRolesAtSchool(db, actor, userId)` in `services/cloud-api/src/services/exceptionsService.ts` (used inline by `assignExceptionOwner` via `assertEligible`): eligible iff a `membership` row at the actor's school and tenant has `deactivated_at` null and at least one role in `STAFF_ROLES` (same set as `StaffRole`). The list should be built from that same predicate, ideally one shared function, so the two cannot drift.
- `staffRolesAtSchool` checks membership deactivation only, not `app_user.deactivated_at`. Whatever the owner route accepts is what the list must return; any tightening applies to both.
- `displayName` should come from `app_user.display_name`, the same source as `ownerName`.

## P2-048g — Contract fixes: school scope, `GET /dismissals` roles, 413, hold custody keys

Docs/contracts only, against main `0fbfd3a`. No product code changed. RG-016 and SEC-004 stay open. Not touched: O1 (`visitId` optional) and O3 (same-owner reassign), both with Chandra.

### 1. `CROSS_SCHOOL_DENIED` (QA O2)

As built in cloud-api `auth/actor.ts` `resolveActor`: after the bearer is verified, a missing `X-School-Id` is 400 `SCHOOL_SCOPE_REQUIRED`. If the caller has no `membership` row at that school, or it is deactivated, the server returns **403 `CROSS_SCHOOL_DENIED`**. Every route handler calls `resolveActor` before `requireRole`, so this fires **before** `ROLE_DENIED`. It applies to every `/v1` route except `/health` and the public `/claims/*` routes. A caller who has a membership at `X-School-Id` but names an exception from another school gets that route's 404 `NOT_FOUND`, not `CROSS_SCHOOL_DENIED`. (Some services also return `CROSS_SCHOOL_DENIED` for school mismatches in a body field, e.g. `POST /sessions` `schoolId`; those are unchanged. Retain's `responsibleStaffId` is **not** a `CROSS_SCHOOL_DENIED` case: a bad, inactive or other-school responsible staff id on retain (and hold) is 422 `RESPONSIBLE_STAFF_INVALID`, as built since Backend P2-050d. QA drift fix P2-059c.)

Contract: the rule is stated once on the shared `components/parameters/SchoolIdHeader` and `components/responses/Forbidden`, so it covers every school-scoped route. It is also named explicitly on the 403 of: `POST /exceptions/{id}/owner`, `GET /exceptions/{id}/eligible-owners`, `GET /exceptions`, `POST /exceptions`, `GET /exceptions/{id}`, `POST /exceptions/{id}/resolve`, `POST /exceptions/{id}/resolution-proposals`, `GET /exceptions/{id}/secondary-review`, `POST /exceptions/{id}/secondary-approvals`, `GET /dismissals`, `POST /dismissals/{id}/hold`, `GET /sessions/{id}/snapshot`, `GET /sessions/{id}/events`.

### 2. `GET /dismissals` roles (Security NEW-3, defect fix)

`GET /dismissals` is gated to `LIVE_SESSION_READ_ROLES` (cloud-api `auth/roles.ts`): `school_admin`, `rcc_operator`, `classroom_staff`, `pickup_staff`, `enhanced_verifier`, `exception_operator`. This is the same set as `GET /sessions/{id}/snapshot` and SSE `GET /sessions/{id}/events`, and all three now name it. `guardian` and `device_adapter` (and anyone else without one of these roles) get 403 `ROLE_DENIED`. Classroom scoping is unchanged. As built since Backend P2-056 (`requireRole(actor, LIVE_SESSION_READ_ROLES)`); the earlier "ahead of the server" note is removed (P2-048i).

### 3. 413 for bodies over 1 MiB

The cloud-api body limit is Fastify's default `bodyLimit`, **1048576 bytes**; `buildApp` sets no override. Contract: shared `components/responses/PayloadTooLarge` (413, `ErrorBody`), referenced on every operation that has a request body (38 operations, including the public `/claims/*` presentation routes). Body parsing runs before auth, so it applies whatever the caller. **P2-048i:** the code is now frozen as **`PAYLOAD_TOO_LARGE`**, which Backend P2-056 emits (Fastify `FST_ERR_CTP_BODY_TOO_LARGE` → 413). The earlier 500 `INTERNAL` drift note is removed.

### 4. `RESTRICTION_DETAIL_FORBIDDEN` on hold (E1)

`POST /dismissals/{id}/hold` rejects a body carrying any of `restrictionDetail`, `custodyNarrative`, `custodyText`, `custodyDetail`, `narrative` with **422 `RESTRICTION_DETAIL_FORBIDDEN`** and changes nothing. That is the same key set and code cloud-api already enforces on session close/reopen (`sessionService` `CUSTODY_TEXT_KEYS`) and the exception routes (`exceptionsService` `rejectUnknownKeys`). The check is key-based; free text in `reason` is not scanned (existing residual). No custody narrative from clients (E1).

Since Backend P2-056 both hold and retain reject these keys (`assertNoCustodyText`, before any write); the drift note is removed (P2-048i). The retain route is contracted in P2-048i with the same 422; `retain_missing_student` stays blocked.

Unchanged: owner route semantics, eligible-owners same function (policy set in P2-059a), resolve and proposal roles, memberships/close/reopen school_admin only, no bay fields, no signal writes, D1/E1, `DismissalRow` (P2-050c).

## P2-048i — Contract matches the server after P2-056 and P2-050e

Docs/contracts only, branched from main `3165a8e`. Every item was checked against `services/cloud-api` before it was documented. No policy change. RG-016 and SEC-004 stay open.

1. **413 `PAYLOAD_TOO_LARGE`.** Frozen on the shared `components/responses/PayloadTooLarge` (body `ErrorBody`, example code `PAYLOAD_TOO_LARGE`). Server: `routes/register.ts` maps Fastify `FST_ERR_CTP_BODY_TOO_LARGE` to 413 `PAYLOAD_TOO_LARGE` ("Request body exceeds the 1 MiB limit"). No drift.
2. **400 `VALIDATION` for unparseable bodies.** New shared `components/responses/MalformedJsonBody`: invalid JSON, an empty `application/json` body, or a `__proto__` key gets 400 `VALIDATION` ("Request body is not valid JSON") before any handler, so nothing is written. Server: `register.ts` maps `FST_ERR_CTP_INVALID_JSON_BODY` and `FST_ERR_CTP_EMPTY_JSON_BODY` (Fastify 5 raises the former for `__proto__`); P2-056 tests cover all three on hold, retain, sessions, proposals, approvals and owner. Referenced on every operation with a request body (39); the three that already had a 400 (`/imports`, resolution-proposals, owner) name it in their 400 text. **`VALIDATION` has two statuses:** 400 for body parse/shape problems, 422 for field validation of a parsed body on existing routes. Neither is changed.
3. **`X-School-Id`** is now listed on every school-scoped operation (all but the public `/claims/*` routes); 14 operations gained it (`POST /sessions`, `/sessions/{id}/start`, `/observations`, `/visits/{id}/resolve`, `/visits/{id}/driver-verifications`, `/batches`, `/batches/{id}/lock|stage|authorize-exit`, `/dismissals/{id}/acknowledge-staging|ready|handoff|confirm-physical-handoff`, `/qr-presentations/validate`). Documentation only.
4. **`POST /dismissals/{dismissalId}/retain`** (`retainDismissal`), exactly as built:
   - Roles: `DISMISSAL_HOLD_RETAIN_ROLES` = `pickup_staff`, `rcc_operator`. Everyone else, including `exception_operator` and `school_admin`, is 403 `ROLE_DENIED`.
   - Body `RetainDismissalRequest`: `expectedVersion`, `reason`, `responsibleStaffId`, `safeDisposition`, all required.
   - Response `RetainDismissalResponse`: a `DismissalRow` with `state` `dismissed_other_method`, `disposition` `retained`, `reason`, `responsibleStaffId`, `safeDisposition`. Audit `retain_dismissal`; no event.
   - Errors as built: 400 `VALIDATION` (malformed body), `BAY_FORBIDDEN`, `IDEMPOTENCY_KEY_MISSING`, `REASON_REQUIRED`, `RESPONSIBLE_STAFF_REQUIRED`, `SAFE_DISPOSITION_REQUIRED`; 403 `CROSS_SCHOOL_DENIED` / `ROLE_DENIED`; 404 `DISMISSAL_NOT_FOUND` / `SESSION_NOT_FOUND`; 409 `VERSION_CONFLICT` (missing or stale `expectedVersion`), `INVALID_TRANSITION`, `IDEMPOTENCY_KEY_REUSE`; 413 `PAYLOAD_TOO_LARGE`; 422 `RESTRICTION_DETAIL_FORBIDDEN` (the five custody keys) and `RESPONSIBLE_STAFF_INVALID`.
   - Inconsistency recorded, not changed: retain's `REASON_REQUIRED` is **400**, while the exception routes use 422 `REASON_REQUIRED`; retain's idempotency mismatch is `IDEMPOTENCY_KEY_REUSE`, not `IDEMPOTENCY_CONFLICT`.
   - **This does not unblock C3.** `retain_missing_student` stays blocked (`WORKFLOW_MISSING`, `underlyingWorkflow` null); `exception_operator` gets no retain access. The validation script's old "no retain path" checks are replaced by a check that the path exists and the C3 action stays blocked.
5. **Pre-P2-056 drift notes removed** from `GET /dismissals`, hold, `PayloadTooLarge` and the info block. Confirmed in code: `GET /v1/dismissals` calls `requireRole(actor, LIVE_SESSION_READ_ROLES)`; hold and retain call `assertNoCustodyText` before any write; 413 and 400 mappings are in `register.ts`. Nothing still mismatches.
6. **`POST /exceptions`** 422 now lists `OWNER_NOT_STAFF` and `REVIEWER_NOT_QUALIFIED` (`exceptionsService.assertCreateParticipants`, P2-050e: deactivated memberships and deactivated `app_user` rows are rejected for both).

Server text drift (not changed; reported): cloud-api's C3 row for `missing_student` still says `blockReason` "POST /dismissals/{dismissalId}/retain is not in OpenAPI", and RCC's `apps/rcc/src/lib/c3Actions.ts` copy says the same. Both are now stale wording; the block itself is still correct. The contract fixture `c3-resolution-map.json` uses updated wording (`blockReason` is a free string).

## P2-059a — Owner policy, owner-route refusals, Enhanced visit binding, confirm-physical-handoff

Chandra-approved 3:27 PM CT 2026-10-09 (items 1–4) and 3:28 PM CT 2026-10-09 (steering items), local synthetic build only. Contracts/docs only, second commit on `task/P2-059a-contracts` after P2-048i. No server code; the server does not enforce any of this yet (see drift). RG-016 and SEC-004 stay open.

**P2-048a open questions 1–6 are resolved per Chandra (3:28 PM CT):** (1) assignment on a resolved case → 409 `ALREADY_RESOLVED`; (2) reassigning to the current owner → 409 `OWNER_UNCHANGED`, nothing written; (3) notifications → none; (4) owner at create → unchanged except the new eligibility rule; (5) pending B1 approval → invalidated by a reassignment; (6) confirm-physical-handoff → rejects a disassociated visit with 409 `VISIT_DISASSOCIATED`.

### 1. Owner eligibility

Only `school_admin` or `exception_operator`, through an active membership at the exception's school, with `app_user.deactivated_at` null. Applies to:
- `POST /exceptions/{exceptionId}/owner` → else 422 `OWNER_NOT_ELIGIBLE`;
- `GET /exceptions/{exceptionId}/eligible-owners` → lists exactly these users (same server eligibility function; the "policy-agnostic / decision pending" text is replaced by the policy);
- owner-at-create (`POST /exceptions` `ownerUserId`) → else 422 `OWNER_NOT_STAFF` (code kept).

Any other staff role alone (`pickup_staff`, `classroom_staff`, `enhanced_verifier`, `rcc_operator`) is not eligible. Oak `userOakRcc` (`rcc_operator`) is not eligible; this is expected. Oak seed untouched. Callers of the owner and eligible-owners routes are unchanged (school_admin / exception_operator).

### 2. Owner route refusals (409, nothing written)

| Code | Status | When |
|---|---|---|
| `ALREADY_RESOLVED` | 409 | case is resolved (existing code reused) |
| `SESSION_CLOSED` | 409 | case session status is `closed`. New code: `ALREADY_CLOSED` was not reused because it means "close attempted on a closed session". A `reopened` session is not closed (A2). A case with no session is never session-closed. |
| `OWNER_UNCHANGED` | 409 | `ownerUserId` is already the owner. 409, not 422: like `ALREADY_RESOLVED`/`STALE_VERSION` it depends on current case state, not body shape; no 422 pattern argues otherwise. |

Refusals write no audit row, emit no event, and do not bump the version. Order after the version check: `ALREADY_RESOLVED`, `SESSION_CLOSED`, `OWNER_NOT_ELIGIBLE`, `OWNER_UNCHANGED`.

**No notifications** on assignment: nothing is sent to the new owner, the previous owner, or anyone else. Outputs are the response, the audit row, and the `exception.owner_assigned` outbox event (the event is not a notification).

**Eligible-owners on a resolved or closed case:** unchanged; whether it should return `[]` or 409 is an open question.

### 3. Reassignment invalidates pending secondary approvals

When the case already had an owner and the owner changes, every still-valid secondary approval on the case is invalidated in the same transaction: `valid` false, `invalidatedAt` = assignment time. Rows are kept in history, never deleted. A fresh approval is needed.
- `GET .../secondary-review`: existing fields express it (`approvals[].valid` false, `invalidatedAt` set, `approvedForCurrentRevision` false). `reviewerStillEligible` keeps its meaning (role + separation) and may still be true. No `invalidatedByOwnerChange` field.
- Resolve: reuses 409 `SECONDARY_APPROVAL_STALE` (the existing gate already returns it when approvals exist but none is valid and current). `SECONDARY_APPROVAL_INVALID` is not used for this. Gate still not reachable this wave.
- No `secondaryApprovalInvalidated` field on the owner response or event; `previousOwnerUserId` non-null signals that a reassignment happened, and clients re-read secondary-review.
- Fixture: `secondary-review.owner-reassigned.json`.

### 4. Enhanced reserve-release requires a visit

`ReserveReleaseRequest.visitId` is required and non-null. Missing or null → **422 `VISIT_REQUIRED`** (matches the existing `*_REQUIRED` pattern; no reservation created).

**Match rule, existing relationships only:**
- (a) same school and session: `vehicle_visit.school_id` = caller school (= `delegation.school_id`, the delegation is loaded in that scope) → else 404 `NOT_FOUND`; `vehicle_visit.session_id` = `sessionId` → else 409 `VISIT_SESSION_MISMATCH` (both already built). `studentId` = `delegation.student_id` → else 409 `STUDENT_MISMATCH` (built).
- (b) visit linked to the delegation's student: a `visit_student(visit_id = visitId, student_id = delegation.student_id)` row exists, and if `student_dismissal(session_id, student_id).visit_id` is non-null it equals `visitId`. Both links are written by `POST /visits` (`createAndQueueVisit`) and the seed.
- (c) **Superseded by P2-059c** (family match = guardians plus their active delegates; see the P2-059c section). Original P2-059a note: **family match: not provable.** `student` has no `family_id`; `guardian_student_relationship` has none; `family_id` exists only on `vehicle`, `vehicle_visit` (copied from the vehicle, cleared by disassociation), nullable per-invitation `guardian_invitation`, and `visit_disassociation.prior_family_id`. Family is "never an authorization grant", and a delegate's vehicle is usually not the family's, so a vehicle-family test would reject legitimate delegate pickups. Narrowest check available: (a) + (b) + the existing disassociation check. A real family check needs a decision (e.g. a student→family link) and is an open question.

Mismatch → **409 `VISIT_MISMATCH`** (reuses the code/status the electronic handoff already returns when a dismissal names a different visit; 409 because the links are mutable state).

Reserve order: `VISIT_REQUIRED`, `STUDENT_MISMATCH`, `NOT_FOUND`, `VISIT_SESSION_MISMATCH`, `VISIT_DISASSOCIATED`, `VISIT_MISMATCH`, then existing protocol decisions; disassociation and match re-checked in the write transaction.

**Commit-consumption:** a reservation with `visit_id` null → **409 `RESERVATION_VISIT_MISSING`** (new; no existing protocol code fits; 409 because it depends on stored state, e.g. legacy reservations). Then commit re-checks `VISIT_DISASSOCIATED` and `VISIT_MISMATCH` (same (a)+(b) links) inside the commit transaction. Any refusal: no consumption, no `releaseCommitId`, reservation/grant/handoff unchanged.

### 5. confirm-physical-handoff

`POST /dismissals/{dismissalId}/confirm-physical-handoff` rejects with **409 `VISIT_DISASSOCIATED`** when the dismissal's visit has a recorded disassociation. Writes nothing: no state transition, no automatic hold, no change to dismissal, handoff, release-commit or authorization state. The student remains under staff supervision until staff act. `POST /batches/{batchId}/lock` stayed without the check until Backend P2-099 (contracted P2-097f); the validation script now requires the code on both confirm-physical-handoff and lock.

### 6. Tests and journeys affected by required `visitId` (and the owner rules)

Required `visitId` / `VISIT_MISMATCH` (Backend must update with the server change):
- `services/cloud-api/test/authorization-protocol-p2-004.test.ts` — reserves for Bob/Alice/Riley default to `visitOakEnhanced` (only Jordan is in `visit_student`) → `VISIT_MISMATCH`; line ~573 `visitId: null` expecting `MODE_NOT_ENHANCED` → 422 `VISIT_REQUIRED`.
- `services/cloud-api/test/disassoc-owner-p2-048b.test.ts` — `insertVisit` writes no `visit_student`, so reserve on fresh visits ("normal visit still flows", "reserve OK → disassociate → commit") → `VISIT_MISMATCH`; fixtures must add `visit_student`.
- `tests/acceptance/parent-enhanced/t17-t23-protocol.test.ts`, `t24-t29-resilience.test.ts` (e.g. STALE_EPOCH inject), `priority-negatives.test.ts`, and `helpers.ts` (default visit, allows null) — Riley + `visitOakEnhanced` → `VISIT_MISMATCH`. T29 (Jordan, expects 401) unaffected.
- `tests/acceptance/p2-054/p2048b-api.test.ts` A4 observation (`visitId` null) → 422 `VISIT_REQUIRED` (that observation is now contracted).
- `apps/teacher-web/test/integration-live.test.ts` ~line 353 omits `visitId` to reach `MODE_NOT_ENHANCED` → 422 `VISIT_REQUIRED`.
- Teacher UI `EnhancedVerifierPanel.tsx` / `pickup/page.tsx`: defaults to seeded `visitOakEnhanced`; a typed visit not linked to the student now gets `VISIT_MISMATCH`. Journey `tests/e2e/specs/p2-035-delegate-journey.spec.ts` (Jordan + seeded visit) expected OK, unverified (browser).
- Unaffected: `parent-apis-p2-020a`, `enhanced-seed-p2-015` (Jordan + `visitOakEnhanced`), `apps/teacher-web/test/enhanced-verification.test.ts` (mocked), `tests/security/qr-reservation-protocol.ts` / `attack-fixtures.test.ts` (in-memory model, already requires visitId, no student link check), delegate-web claim client (no reserve).

Owner eligibility / refusals / invalidation:
- `eligible-owners-p2-048f.test.ts` — "list is exactly the active staff", parity, and PICKUP/CLASSROOM as eligible owners → pickup/classroom staff drop out.
- `disassoc-owner-p2-048b.test.ts` line ~500 reassign to CLASSROOM → 422 `OWNER_NOT_ELIGIBLE`.
- `deactivated-owner-reviewer-p2-050e.test.ts` `OWNER_ACTIVE` is pickup_staff → create gets 422 `OWNER_NOT_STAFF`.
- `tests/acceptance/p2-054/p2048b-api.test.ts` B9 (pickup_staff owner accepted) → 422; the eligibility probe at ~473 and the C-section reassign/approval flow need re-check against invalidation.
- `apps/rcc/realapi/p2048c.realapi.test.ts` (~260, `userOakRcc` as owner), `p2048h.realapi.test.ts`, `past-owner-approval-p2-048d.test.ts` (reassign with approvals), `tests/acceptance/p2-045/closure-matrix.test.ts` and `tests/e2e/specs/p2-045-rcc-closure.spec.ts` (owner role not checked here) — verify.

### Open questions (not encoded)

1. Eligible-owners on a resolved case or closed session: `[]` or 409 (unchanged for now).
2. ~~Does a *first* assignment also invalidate pending approvals?~~ Resolved in P2-059c: yes.
3. ~~Family match for reserve-release~~ Resolved in P2-059c (guardians + active delegates, no vehicle; needs Backend additive arriving-party link).
4. Delegation date vs session date (`delegation.school_date` vs `dismissal_session.school_date`) is an existing relationship but not part of the approved match rule; not added.

### Server drift after this commit (contract ahead of server)

cloud-api does not yet: narrow owner eligibility (route, eligible-owners, create); return `ALREADY_RESOLVED` / `SESSION_CLOSED` / `OWNER_UNCHANGED` on the owner route; invalidate approvals on reassignment; require `visitId` (`VISIT_REQUIRED`), check `VISIT_MISMATCH` at reserve/commit, or refuse `RESERVATION_VISIT_MISSING`; reject `VISIT_DISASSOCIATED` on confirm-physical-handoff. The P2-048i C3 `blockReason` text drift in cloud-api / RCC remains.


## P2-059c (Chandra-approved six answers, local synthetic build only)

Contracts/docs only, branched from main `3b391d8`. No product code. RG-016 and SEC-004 stay open. G1 unchanged. Code list for Backend: `evidence/handoffs/TASK-P2-059c-CODES.md`.

### 1. Family match on Enhanced reserve-release and commit-consumption

Chandra: the family is **the guardians linked to the student plus their active delegates. No vehicle.** A visit matches the delegation being reserved (or committed) when all of these hold, in addition to P2-059a (a) same school and session and (b) the `visit_student` row and the dismissal's named visit:

- **(c1) guardian path:** a guardian `G` with an active `guardian_student_relationship` for the delegation's student (same school, `effective_from <= now`, `effective_to` null or later than now) is recorded as the arriving party of the visit; or
- **(c2) delegate path:** an `active` delegation for the same student and school (the one being reserved, or another active one for that student) is recorded as the arriving party of the visit, and its `creator_user_id` passes the (c1) relationship test.

Otherwise 409 `VISIT_MISMATCH` (unchanged code and status). Commit re-runs (a)+(b)+(c) inside the commit transaction, before any write, against the reservation's visit and student.

**Not used:** `vehicle_visit.family_id`, `vehicle.family_id`, `guardian_invitation.family_id`, `visit_disassociation.prior_family_id`. The visit's `family_id` is copied from the vehicle in `visitService.ts` (both create paths), so keying on it would be a vehicle match, which Chandra excluded. `family_id` is no longer a key into guardian membership for this check.

**Backend additive schema (contracts note).** Grounded in `database/schema.sql`: no existing column records who arrived in a visit. `vehicle_visit` has only `vehicle_id`/`family_id`; `qr_presentation` has no `visit_id`; `POST /qr-presentations/validate` takes `visitId` but persists nothing. The narrowest additive change is an arriving-party link, e.g. table `visit_party(visit_id, student_id, guardian_user_id NULL, delegation_id NULL, recorded_at, actor_id)` with exactly one of the two party columns. A successful existing `POST /qr-presentations/validate` writes the (c2) row. No client request field is added; the server derives the match. Until such a row exists for a visit, (c) **fails closed** (409 `VISIT_MISMATCH`). How a guardian arrival (c1) gets recorded has no route today. That is an open decision, so it isn't invented here.

### 2. Delegation date

The delegation's `school_date` must equal the session's `dismissal_session.school_date`; otherwise **409 `DELEGATION_DATE_MISMATCH`** (new code; no existing date code in cloud-api or OpenAPI). The status is 409, not 422, because it compares two stored records, the same way `VISIT_SESSION_MISMATCH` does. It applies on reserve-release and again on commit-consumption, and a rejection writes nothing. Reserve order: `VISIT_REQUIRED`, `STUDENT_MISMATCH`, `NOT_FOUND`, `VISIT_SESSION_MISMATCH`, `DELEGATION_DATE_MISMATCH`, `VISIT_DISASSOCIATED`, `VISIT_MISMATCH`, then protocol decisions.

### 3. eligible-owners on resolved / closed cases

`GET /exceptions/{id}/eligible-owners` returns 200 with `eligibleOwners: []` when the case is resolved or its session status is `closed`. A `reopened` session is not closed, and a case with no session is never session-closed. It never returns 409.

### 4. Approval invalidation scope

**Any** successful ownership change, including the first assignment on a case with no owner, invalidates every still-valid secondary approval in the same transaction (`valid` false, `invalidatedAt` = assignment time, rows kept). Resolve without a fresh approval is 409 `SECONDARY_APPROVAL_STALE`. Refused owner calls (`OWNER_UNCHANGED`, `ALREADY_RESOLVED`, `SESSION_CLOSED`, `OWNER_NOT_ELIGIBLE`, `STALE_VERSION`) invalidate nothing.

### 5. 500-character cap

`maxLength: 500` applies to every request `reason` that a write stores: owner assign, hold, retain (also `safeDisposition`), create exception, resolve exception, reopen session, memberships, delegation revoke, invitation decide, pickup-plan change create, decide and cancel, and visit resolve. Over the cap is 422 `VALIDATION` (no named code exists), and exactly 500 is accepted. Secondary approvals and resolution proposals take no `reason`. Close-session acknowledgement fields (`reasonForRemainingOpen`, `nextFollowUp`) are capped at 500 the same way (P2-065a, Chandra-approved): over 500 is 422 `VALIDATION`, exactly 500 is accepted.

### 6. Past owners (unchanged policy, doc drift fixed)

Only the **current** owner is conflicted. A past owner, someone who stopped owning before the current proposal, may approve if they currently hold `exception_operator` or `school_admin` and are not the proposer or case creator. This is now stated on `POST .../secondary-approvals` ("Past owners") and on `GET .../secondary-review` (QA P2-057 NEW-1 / P2-048d).

### A. VERSION_CONFLICT / STALE_VERSION / INVALID_TRANSITION (as built after P2-058)

| Route | Pre-check stale | In-tx race, state still allows | In-tx race, state moved |
|---|---|---|---|
| dismissals acknowledge-staging, ready, hold, retain, handoff, confirm-physical-handoff | 409 `VERSION_CONFLICT` (domain `transitionStudentDismissal`) | 409 `STALE_VERSION` (`dismissalRaceConflict`) | 409 `INVALID_TRANSITION` |
| batches lock, stage, authorize-exit | 409 `VERSION_CONFLICT` | 409 `STALE_VERSION` (`batchRaceConflict`) | 409 `INVALID_TRANSITION` |

Recommendation (no server change here): clients treat `VERSION_CONFLICT` and `STALE_VERSION` identically (refetch, then retry). A future Backend task should fold `VERSION_CONFLICT` into `STALE_VERSION` on these routes and keep `INVALID_TRANSITION` separate, because retrying won't help there.

### B. QA drift fixes

- (a) Past-owner separation text now appears in OpenAPI (see 6).
- (b) P2-048g §1 now says a bad retain `responsibleStaffId` is 422 `RESPONSIBLE_STAFF_INVALID`, not `CROSS_SCHOOL_DENIED`. A sweep of OpenAPI and this doc found no other wrong wording.

### Server drift (cloud-api on `3b391d8`)

cloud-api does not yet do any of the following:
- check the family match, which also needs the additive arriving-party link
- check the delegation date
- return an empty eligible-owners list on resolved or closed cases
- invalidate approvals on the first assignment
- enforce the 500-character caps
- run the P2-059a reserve and commit checks still listed above

### Open questions

1. How a guardian arrival is recorded against a visit (c1). There's no route today.
2. Whether staff can attest a delegate arrival without a QR validation.
3. Whether caps also apply to close acknowledgements and other free-text fields.

## P2-076 — Guardian arrival recording (ADR-012, accepted; contracts only)

Chandra approved Option A of `RG016_GUARDIAN_ARRIVAL_PROPOSAL.md` (~9:30 PM CT 2026-10-15, local synthetic). The P2-059c open item "how a guardian arrival is recorded (c1)" is now contracted as `POST /visits/{visitId}/guardian-arrival` (`pickup_staff` / `enhanced_verifier` at the visit's school). It writes a guardian `visit_party` row that satisfies only the family-match (c1) input; Enhanced reserve/commit and handoff preconditions are otherwise unchanged, and arrival grants no authority. New codes: 409 `PICKUP_RESTRICTED`, 409 `VISIT_PARTY_CONFLICT`. Status: **accepted, implemented in contracts; not in product.** RG-016 and SEC-004 stay open.

## P2-076b — Staff list of eligible guardians (additive read; contracts only)

Teacher P2-078 had no staff API to list a student's guardians and used a synthetic seed-mirrored catalog. Contracted `GET /visits/{visitId}/students/{studentId}/guardians` (`listVisitStudentGuardians`; `pickup_staff` / `enhanced_verifier` at the visit's school): linked active guardians, names only; restricted guardians listed with opaque `restricted: true` and "See office", never `restrictionDetail`. No new error codes. ADR-012 and the guardian-arrival POST still govern arrival semantics. P2-076-Q1–Q4 stay open. Not in product.

