# Engineering handoff

Task ID and requirement IDs: **TASK-P2-029b** — Parent pickup-plan cancellation UI (PRD-007). Status: **PREP ONLY / BLOCKED ON API** (Backend P2-029a not integrated).
Author and reviewer: RG Parent (prep); reviewer: RG Coordinator. Do not integrate as a feature.
Repository branch and commit: `task/P2-029b-parent-cancel`
- Rebased onto main tip: `7696261be65e17c909baec7a007f82456ebd86a2` — Merge commit `43452f8` (includes P2-029 semantics `cdf8ea12771e40895307c351ac76071baf0ec6e9`)
- Earlier prep base was `ebbb905` (before the OpenAPI cancel contract). That note is superseded by this rebase.
- This update: docs only. No parent-web behavior change. No cancel call.
Worktree (local only, no push): `/workspace/rideguard-wt-parent-p2029b`
Specification read: OpenAPI on `7696261` (`cancelPickupPlanChangeRequest`); `services/cloud-api` routes (no cancel handler); Design P2-020b view V6 (display only).

## Decision

**PREP ONLY / BLOCKED ON BACKEND P2-029a INTEGRATE. Not READY TO INTEGRATE.**

The OpenAPI cancel **contract is present on main `7696261`**. The cloud-api **route is not implemented**. Parent still does **not** call it.

Cancel is **not wired**. No Cancel control was added. No client method, no fake endpoint, no success toast.

| Gate | Result on `7696261` |
|------|---------------------|
| Architect P2-029 semantics | **Yes, contract only.** `cdf8ea1` on this tip. `POST /pickup-plan-change-requests/{changeRequestId}/cancel` (`cancelPickupPlanChangeRequest`). OpenAPI text says **not implemented in cloud-api yet**. |
| Backend P2-029a route on main | **No.** No handler in `services/cloud-api`. Still blocked on Backend integrate. |
| Parent UI calling cancel | **No.** Withheld on purpose. Contract presence is not an implemented route. |

Contract (do not call until P2-029a is on main): guardian may cancel **own** `pending_school_review` only (`request_plan_change`); `applied` / `approved` / `rejected` / already `cancelled` → 409 `ALREADY_DECIDED`; required `expectedVersion` + `Idempotency-Key`; cancel does not change the live plan; original `reason` kept, text stored as `cancelReason`. Staff `decide` stays `approve|reject` and loses a race to cancel with 409.

## What exists today (integration points — unchanged)

Parent Pickup tab (`apps/parent-web/src/app/page.tsx`):

- Tab `pickup-plan` renders `PickupPlanPanel`.
- Today → ChildCard **Request plan change** (`ChildCard.tsx` `onRequestPlanChange`) sets `planFocusStudentId` and switches to the Pickup tab. It does not mutate a plan.

`apps/parent-web/src/components/PickupPlanPanel.tsx`:

- `loadPlans` → `api.listPickupPlans({ schoolDate })`
- `loadRequests` → `api.listPlanChangeRequests(studentId, { schoolDate })`
- `onSubmitChange` → `api.createPlanChangeRequest` then reloads plans, requests, and Today
- History is newest-first via `sortPlanChangeHistory` / `summarizePlanChangeHistory` (`apps/parent-web/src/lib/planChangeHistory.ts`)
- Disposition chip already maps server value `cancelled` → info chip label “Cancelled”. Nothing in the UI writes that value.
- Actions: **Submit change request** (`data-testid="plan-change-submit"`) and **Refresh**. No cancel control.

`apps/parent-web/src/api/cloudClient.ts` (`GuardianTodayApi` in `api/types.ts`):

- `GET /v1/pickup-plans`
- `GET /v1/pickup-plans/:studentId`
- `GET /v1/pickup-plans/:studentId/change-requests`
- `POST /v1/pickup-plans/:studentId/change-requests` with `Idempotency-Key` (`newIdempotencyKey('plan-change')`)
- No cancel method.

Cloud-api (`services/cloud-api/src/routes/register.ts`, `services/pickupPlanService.ts`):

- Same four operations. School decide is `POST /v1/pickup-plan-change-requests/:changeRequestId/decide` with body `decision: approve | reject` only, role `INVITATION_MUTATION_ROLES` (not the guardian). Idempotency-Key required.
- `decideChangeRequest` accepts only `pending_school_review` and writes `approved` or `rejected`.
- `cancelled` is a disposition enum in OpenAPI, `pickupPlanService` types, and SQL check constraints (`database/migrations/0008_p2_020a_pickup_plan_change.sql`, `database/schema.sql`, sqlite schema). **No handler sets it.**

Create path (for later contrast, not a cancel substitute): within-cutoff `car`/`walker` + `request_plan_change` applies immediately; `bus` or past cutoff → `pending_school_review`. Errors surface as `GuardianApiError` message text (no token echo).

## Waiting for

1. **P2-029 semantics** — done on this tip as OpenAPI only (`7696261` / `cdf8ea1`). Not a running route.
2. **P2-029a** Backend implementation of `POST /v1/pickup-plan-change-requests/:changeRequestId/cancel` **integrated on main**. Until that handler exists, parent-web must not call the path.

When the route is on main, wire only that contract:

- Add an optional `GuardianTodayApi` method and `CloudGuardianApi` call. Send `Idempotency-Key` like `createPlanChangeRequest`.
- Put the control on the open history row in `PickupPlanPanel` (not a global fake success). Enable only for dispositions the contract allows. On success, reload `listPlanChangeRequests` and the current plan so history and the authoritative method match the server (including a stale/conflict outcome).
- Keep SEC-016 local pattern: mint signed synthetic Bearer per request; do not persist a token. Redact errors the same way as submit (`GuardianApiError` message only).
- Tests against the real route. Synthetic/local only.

Until then: **do not** add a Cancel button, even disabled, and **do not** call decide with a made-up `cancelled` decision.

## Verification

Rebased onto `7696261`. Diff vs that tip is this handoff only (no `apps/parent-web`, `services/cloud-api`, or OpenAPI edits on this branch). No cancel client call. No tests run (no behavior change).

## Out of scope

OIDC, G1 re-claim, store builds, parent-mobile port, staff decide UI.

## Coordinator

**Do not ping to integrate.** Contract is on `7696261`; the route is not. Re-open P2-029b after Backend P2-029a is integrated on main.
