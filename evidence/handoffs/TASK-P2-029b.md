# Engineering handoff

Task ID and requirement IDs: **TASK-P2-029b** — Parent pickup-plan cancellation UI (PRD-007). Status: **READY TO INTEGRATE**.
Author and reviewer: RG Parent (implementer); reviewer: RG Coordinator.
Repository branch and commit: `task/P2-029b-parent-cancel`
- Parent tip (base): `ce9a30068408eb021c4ef5491f7d1396d50e702d` — Merge of P2-029a cancel API (`412b78b` / impl `3786b24`)
- Earlier docs-only prep on this branch (`0ef1134`, `171c96e`) is superseded. Those notes said the route was missing; it is implemented on this base.
- Implementation + handoff: `3d19ed50a4e12fa7f29df6281727617a5b8c73e0` (this stamp commit sits on top of that).
Worktree (local only, no push): `/workspace/rideguard-wt-parent-p2029b`
Specification read: `docs/architecture/PICKUP_PLAN_CHANGE_SEMANTICS.md`; OpenAPI `cancelPickupPlanChangeRequest`; cloud-api `POST /v1/pickup-plan-change-requests/:changeRequestId/cancel`.

## What is implemented

Parent Pickup history offers **Cancel request** only when all of these are true:

- the signed-in guardian `actorId` equals `requestedByUserId` (own request only);
- disposition is `pending_school_review`;
- `version` is an integer ≥ 1 (`expectedVersion`);
- the cloud client implements `cancelPlanChangeRequest` (synthetic adapter does **not**, so labeled mock mode cannot fake a cancel);
- high-impact actions are not disabled.

The button posts:

`POST /v1/pickup-plan-change-requests/{changeRequestId}/cancel`

Body is only `{ expectedVersion, reason? }` via `cancelPlanChangeBody`. No plan method, plan version, or disposition is written by the client. `Idempotency-Key` is sent (`plan-cancel-…`, same header pattern as other parent-web mutations). Bearer is the existing per-request signed synthetic token (constructor mint / explicit override). It is not stored. Errors go through `GuardianApiError` / `sanitizeErrorMessage`.

On success the panel shows the server `policyNote` and **reloads** plans and change-request history from the API. It does not copy `response.plan` into local plan state. History already chips `cancelled`. `cancelReason` is shown when the list DTO includes it. Original `reason` is left as returned.

Applied, approved, rejected, cancelled, and another guardian's pending request do not show Cancel.

## Files changed

- `apps/parent-web/src/lib/planChangeCancel.ts`
- `apps/parent-web/src/api/types.ts`
- `apps/parent-web/src/api/cloudClient.ts`
- `apps/parent-web/src/components/PickupPlanPanel.tsx`
- `apps/parent-web/src/app/page.tsx` (`actorId`)
- `apps/parent-web/test/planChangeCancel.test.ts`
- `evidence/handoffs/TASK-P2-029b.md`

## Verification

Did **not** call the shared demo cloud-api on port 4000.

`npm test -w @rideguard/parent-web` from this worktree: **23/23 pass** (includes eligibility: own `pending_school_review` only; client POST URL, idempotency key, body without plan fields; bearer redacted on 409). Fetch was stubbed against `http://127.0.0.1:4099`. No server was left running.

`npm run typecheck -w @rideguard/parent-web`: **pass** on this tip. No ScreenStateBanner / `@rideguard/ui` errors observed. Those files were not edited.

## Non-claims

Not G1. Not production. Not OIDC. Not a store build. Not staff/RCC cancel UI. Not a live-plan revert. Synthetic/local only. Synthetic adapter has no cancel method (no fake success). Port 4000 was not exercised.
