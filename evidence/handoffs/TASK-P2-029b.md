# Engineering handoff

Task ID and requirement IDs: **TASK-P2-029b** — Parent pickup-plan cancellation UI (PRD-007). Status: **PREP ONLY / BLOCKED ON API**.
Author and reviewer: RG Parent (prep); reviewer: RG Coordinator. Do not integrate as a feature.
Repository branch and commit: `task/P2-029b-parent-cancel`
- Parent tip (base): `ebbb905497bb7b999e48c29e9118dbf3bf5e075f` — Board: start P2-028 local completion wave (includes P2-025/026 and the P2-027c close; newer than `5e52e81` / `22b8b70`)
- This commit: docs-only prep. No parent-web behavior change.
Worktree (local only, no push): `/workspace/rideguard-wt-parent-p2029b`
Specification read: Coordinator assignment P2-029b; `docs/delivery/tasks.csv` and `evidence/status/WAVE_P2-028_PLAN.md` on the base tip; Design P2-020b `docs/design/screens/parent-pickup-plan-view.md` (V6) and `parent-pickup-plan-change.md`; OpenAPI pickup-plan paths; `services/cloud-api` pickup-plan routes. Architect worktree `/workspace/rideguard-wt-architect` is still `task/P2-029-cancel-semantics` at `22b8b70` with **no commits and no uncommitted semantics**.

## Decision

**PREP ONLY / BLOCKED ON API. Not READY TO INTEGRATE.**

Cancel is **not wired**. No Cancel control was added. No client method, no fake endpoint, no success toast.

| Gate | Result on base `ebbb905` |
|------|--------------------------|
| Architect P2-029 semantics posted | **No.** Board row is `assigned`. Architect branch has no handoff, ADR, or contract delta. |
| Backend P2-029a cancel route on main | **No.** Board row is `blocked_on_P2-029`. |
| Parent UI calling a real cancel API | **No.** Withheld on purpose. |

Design P2-020b already says a guardian may cancel an open request “when policy allows” (view state V6; change-matrix action “Cancel request”). That is not the P2-029 contract. It does not name the route, which dispositions are cancellable, idempotency, conflict codes, or the audit event. Treating it as permission to ship a button would look like cancel works.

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

## Waiting for (do not invent)

1. **P2-029** Architect semantics on main: guardian vs school scope, which dispositions may move to `cancelled`, idempotency and concurrency, audit event, Parent vs staff read model.
2. **P2-029a** Backend route and contract on **main** (not a worktree-only stub): path, method, request/response, error codes. None of those exist yet, so this note does not name a path.

When both are on main, wire only that contract:

- Add an optional `GuardianTodayApi` method and `CloudGuardianApi` call. Send `Idempotency-Key` like `createPlanChangeRequest`.
- Put the control on the open history row in `PickupPlanPanel` (not a global fake success). Enable only for dispositions the contract allows. On success, reload `listPlanChangeRequests` and the current plan so history and the authoritative method match the server (including a stale/conflict outcome).
- Keep SEC-016 local pattern: mint signed synthetic Bearer per request; do not persist a token. Redact errors the same way as submit (`GuardianApiError` message only).
- Tests against the real route. Synthetic/local only.

Until then: **do not** add a Cancel button, even disabled, and **do not** call decide with a made-up `cancelled` decision.

## Verification

Docs-only. No parent-web, cloud-api, or OpenAPI diff. No tests run (no behavior change).

## Out of scope

OIDC, G1 re-claim, store builds, parent-mobile port, staff decide UI.

## Coordinator

**Do not ping to integrate.** Cancel is not callable. Re-open P2-029b after P2-029a is on main.
