# Pickup-plan change cancellation semantics (TASK-P2-029)

Status: **specified** for Backend implementation. Local/synthetic only (D02).  
Contract source of truth for the HTTP shape: `packages/contracts/openapi/openapi.yaml`.  
Event: `packages/contracts/events/pickup-plan-change-cancelled.payload.schema.json` (`pickup-plan-change.cancelled`).

This document does not authorize a live-plan revert, a NestJS rewrite, carpool custody, or pickup-bay fields (PRD-004 / ADR-009).

## What cancel means

Cancel applies only to a **pending change request**. It sets that request's disposition to `cancelled`.

It does **not**:

- mutate the applied `pickup_plan` (method, version, or date);
- undo a method that is already `applied` or school-`approved` (that is a **new** change request, subject to cutoff and `request_plan_change`);
- roll back a `decide` that committed first.

If the cancelled request was still `pending_school_review`, the live plan was never updated by that request, so the parent's current method stays as it was.

Withdrawing a pending review is allowed **after cutoff**. Cancel never mutates the live plan and never bypasses cutoff to apply a method.

## Scope and roles

School scope is `X-School-Id`. Unknown ids, and ids outside that school, are **404** (do not leak cross-school existence).

| Actor | Cancel | Read |
|-------|--------|------|
| `guardian` | Own request only, and only when they have an active relationship to **that** student and permission `request_plan_change`. | Own requests via `GET /v1/pickup-plans/{studentId}/change-requests`. |
| `school_admin` | Any `pending_school_review` request in the school. | School queue/history via `GET /v1/pickup-plan-change-requests`. |
| `rcc_operator` | **Cannot** cancel (`403 ROLE_DENIED`). Read-only. | Same school queue/history, including `cancelled`. |

Forbidden expansions:

- no sibling expansion;
- no cross-family rows;
- a guardian cannot cancel another guardian's request (`403 NOT_REQUEST_OWNER`);
- missing relationship → `403 RELATIONSHIP_REQUIRED`;
- missing `request_plan_change` → `403 PERMISSION_DENIED`.

## Endpoints

| Method | Path | Who |
|--------|------|-----|
| `POST` | `/v1/pickup-plan-change-requests/{changeRequestId}/cancel` | guardian (own) or `school_admin` |
| `POST` | `/v1/pickup-plan-change-requests/{changeRequestId}/decide` | `school_admin` only (not guardian, not `rcc_operator`) |
| `GET` | `/v1/pickup-plan-change-requests` | `school_admin`, `rcc_operator` (queue + history) |
| `GET` | `/v1/pickup-plans/{studentId}/change-requests` | guardian, own requests for a linked student |

Cancel body (`CancelPickupPlanChangeRequest`): **`expectedVersion` required** (integer ≥ 1). Optional `reason` is stored as `cancelReason` and must not replace the original request `reason`.

Header `Idempotency-Key` is required. Same key + same body replays **200**. Same key + different body → **409** `IDEMPOTENCY_CONFLICT`.

Success **200** `CancelPickupPlanChangeResponse`: `changeRequest` disposition `cancelled`; `plan` is the current live plan (unchanged when the request was pending); `policyNote` explains that the live method was not reverted.

## Transitions

Disposition values: `applied`, `pending_school_review`, `approved`, `rejected`, `cancelled`.

| From | Operation | To | HTTP |
|------|-----------|----|------|
| `pending_school_review` | cancel (version matches) | `cancelled` | 200 |
| `applied` | cancel | (unchanged) | **409** `ALREADY_DECIDED` |
| `approved` | cancel | (unchanged) | **409** `ALREADY_DECIDED` |
| `rejected` | cancel | (unchanged) | **409** `ALREADY_DECIDED` |
| `cancelled` | cancel | (unchanged) | **409** `ALREADY_DECIDED` |
| `pending_school_review` | decide approve/reject (version matches) | `approved` / `rejected` (approve also applies `toMethod` on the live plan) | 200 |
| not `pending_school_review` | decide | (unchanged) | **409** `ALREADY_DECIDED` |

`ALREADY_DECIDED` covers cancelled, approved, rejected, and already applied. The 409 message includes the **current disposition and version**.

`applied` is the within-cutoff self-apply path on create (P2-020a). It is already terminal for cancel. There is no separate "cancel the plan" operation.

## Concurrency

`expectedVersion` is required on **both** cancel and decide so they race fairly. Provisional cloud-api (P2-020a) did not yet require `expectedVersion` on decide — Backend must enforce it now.

Compare-and-swap: update only when `version = expectedVersion` **and** disposition is `pending_school_review`. On success, increment version (event payload `version` is the new version, ≥ 2; `expectedVersion` is the version the caller won with).

**First writer wins.**

- If `decide` commits first, cancel returns **409** and **must not roll back** the plan or the decision.
- If cancel commits first, a later decide returns **409** and must not apply `toMethod`.
- Stale `expectedVersion` while the row is still pending → **409** `STALE_VERSION` (not `ALREADY_DECIDED`).

## Audit and event

Keep the original request `reason`. Store cancel text only in `cancelReason` (nullable if the caller omitted it).

Terminal actor and time:

- `decidedByUserId` = cancelling actor (`guardian` or `school_admin`). Null while pending, and null when disposition is `applied` (self-applied, no separate decider).
- `decidedAt` = UTC instant of the terminal transition (decide or cancel).

Emit `pickup-plan-change.cancelled` after the cancel commits (outbox / same transaction as the row). Payload must include:

- `changeRequestId`, `studentId`, `schoolId`, `tenantId`, `planDate`;
- `schoolTimezone` (IANA) plus `cancelledAt` in UTC — clients display school-local time from those two, and must not store a second "local timestamp" as the source of truth;
- `actorId`, `actorRole` (`guardian` | `school_admin`), `requestedByUserId`;
- `fromMethod`, `toMethod`, `previousDisposition=pending_school_review`, `disposition=cancelled`;
- `planUnchanged=true`, plus current `planId` / `planVersion` (nullable if no plan row);
- original `reason` (optional/nullable) and `cancelReason`;
- `expectedVersion` (CAS token that won) and new `version`.

List responses include `timezone` (school IANA) for display. Instants on items stay UTC.

No bay fields (`bayId`, `pickupBay`, `bayAssignment`) on the request, response, or event (PRD-004).

## Parent view

Guardian list/detail of their own change requests shows disposition `cancelled`, original `reason`, `cancelReason`, and `decidedByUserId` / `decidedAt` when present.

The live plan card does **not** change when a pending request is cancelled. Copy should say the pending request was withdrawn and the current method is unchanged.

Do not show other families' requests or siblings outside an explicit relationship.

## Staff view

`GET /v1/pickup-plan-change-requests` is the school review queue **and** history. `cancelled` remains visible (filter `disposition=cancelled`, or unfiltered history). Optional filters: `schoolDate`, `studentId`, `disposition` (`applied` | `pending_school_review` | `approved` | `rejected` | `cancelled`).

`school_admin` may cancel from that queue. `rcc_operator` may see `cancelled` but has no cancel action.

No bay columns or bay filters.

## Non-goals

- Carpool / guardian custody (OPEN_DECISIONS **D08**, M3). This is not a carpool cancel.
- Delegation revoke (`POST /v1/delegations/{id}/revoke` and `delegation.revoked`).
- Enhanced authorization / QR consume or revoke (RG-011 / SEC-002).
- Changing an already-applied pickup method (new change request only).
- Pickup-bay entities (ADR-009).
- Production IdP (ADR-006 still proposed; synthetic bearer only).

## Backend implementation notes

Existing cloud-api routes are list/get/create/decide only. `cancelled` may already exist as a disposition enum member with **no route**. Implement:

1. `POST /v1/pickup-plan-change-requests/{changeRequestId}/cancel` with the CAS and role rules above.
2. Require `expectedVersion` on decide (additive tightening of P2-020a).
3. Staff `GET /v1/pickup-plan-change-requests` including `cancelled` history if not already returned.
4. Persist `cancelReason`; do not overwrite `reason`. Set `decidedByUserId` / `decidedAt` on cancel.
5. Emit `pickup-plan-change.cancelled` from the committed transition only.
6. Tests: success guardian own pending; success school_admin; 403 rcc_operator, other guardian, missing permission, missing relationship; 404 cross-school; 409 `ALREADY_DECIDED` for applied/approved/rejected/cancelled; 409 `STALE_VERSION`; decide-wins-then-cancel does not revert the plan; cancel-wins-then-decide does not apply; idempotent replay; no bay fields.
