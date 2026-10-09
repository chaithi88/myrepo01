# TASK-P2-048a: disassociated visits at handoff/reserve/commit, exception owner assign (contracts only)

Base: main `1a47a2f`. Branch `task/P2-048a-contracts`. Local only, not pushed, no remotes. Synthetic data only. Docs/contracts only; no product code (cloud-api, RCC, database, Oak seed untouched).

Rules: Chandra-approved 2:34 PM CT 2026-10-09, local synthetic build only. RG-016 and SEC-004 stay open. G1 unchanged.

## 1. VISIT_DISASSOCIATED (409, "the visit has a recorded disassociation")

Added to:
- `POST /dismissals/{dismissalId}/handoff` (authorizeHandoff)
- `POST /delegations/{delegationId}/reserve-release` (Enhanced reserve)
- `POST /delegations/{delegationId}/commit-consumption` (Enhanced commit; re-checked at commit, so it rejects even after a successful reserve)

Each says: handoff and authorization state unchanged; no automatic re-link; no restored authorization; no approved re-link workflow exists, so the visit stays blocked (known limitation). No reservation-expiry behavior defined.

Not added to: `POST /batches/{batchId}/lock` (Coordinator ruling); `POST /dismissals/{dismissalId}/confirm-physical-handoff` (records physical handoff after an already-committed release via `releaseCommitId`; not the handoff/reserve/commit step named in the rule). No other Enhanced reserve/commit path exists in OpenAPI.

## 2. POST /exceptions/{exceptionId}/owner (assignExceptionOwner)

- Params: `X-School-Id`, `exceptionId`, `Idempotency-Key`.
- Request `AssignExceptionOwnerRequest` `{expectedVersion >=1, ownerUserId uuid, reason minLength 1}`, additionalProperties false.
- Roles: `school_admin` or `exception_operator` at the exception's school; others (incl. `rcc_operator`) 403 `ROLE_DENIED`. Unknown/other-school 404 `NOT_FOUND` (cloud-api exception not-found code).
- 409 `VERSION_REQUIRED` (omitted), `STALE_VERSION` (mismatch), `IDEMPOTENCY_CONFLICT`.
- 422 `OWNER_NOT_ELIGIBLE` (not active staff with staff membership at that school), `REASON_REQUIRED`, `VALIDATION`.
- 400 `IDEMPOTENCY_KEY_MISSING` or `BAY_FORBIDDEN` (global guard in cloud-api actor.ts).
- 200 `AssignExceptionOwnerResponse` `{exception: ExceptionCase, assignment: ExceptionOwnerAssignment, audit: ServerAudit}`; audit action `exception_owner_assign`, entityType `exception_case`, beforeState previous owner, afterState new owner, reason required.
- `ExceptionOwnerAssignment`: previousOwnerUserId (uuid|null), newOwnerUserId, actorId, assignedAt, reason, const-false grantsRoles / grantsReleaseAuthority / permitsSelfSecondaryApproval.

Event `exception.owner_assigned` (`events/exception-owner-assigned.payload.schema.json`): exceptionId, schoolId, sessionId (uuid|null, never ''), previousOwnerUserId (uuid|null), newOwnerUserId, actorId, actorRole (school_admin|exception_operator), reason, assignedAt, const-false grantsRoles / grantsReleaseAuthority / permitsSelfSecondaryApproval. Registered in the validation fixture map.

## Unchanged

exception_operator-only resolve and proposals; school_admin-only memberships, close, reopen; Oak seed; no bay fields; no signal writes; forbidden resolutions out of enum; D1/E1; retain blocked (no route); resolve missing expectedVersion 422 VALIDATION, missing reason 422 REASON_REQUIRED; envelope schema unchanged (known gap).

## Tests

`npm test -w @rideguard/contracts`: 70/70 pass (was 59). New: owner event fixture; owner response positives (reassign, first owner) and request positive; negatives (grantsReleaseAuthority true, null audit reason, blank reason, extra request field); P2-048a route/code check (handoff/reserve/commit 409 VISIT_DISASSOCIATED, not lock/confirm-physical-handoff; owner route roles and 403/404/409/422 codes); owner event payload (null session ok, '' and grantsReleaseAuthority true rejected); owner schema compile. P2-041d freeze updated: only the P2-048a owner route/event allowed.

## Open questions (not encoded)

1. Owner assignment on a resolved case.
2. Reassigning to the current owner.
3. Notifications on assignment.
4. Owner at create time beyond create's existing `ownerUserId`.
5. Whether assignment invalidates a pending B1 approval beyond the existing owner-separation rule.
6. Whether `confirm-physical-handoff` should also reject a disassociated visit.
