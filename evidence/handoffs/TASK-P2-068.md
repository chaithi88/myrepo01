# TASK-P2-068 — PickupPlanPanel request loop (Parent)

- Branch: `task/P2-068-pickup-plan-request-loop`
- Base tip: main `86e6093`
- Tip: see `git log -1` on branch (this commit)
- Scope: local synthetic only. No push. Did not touch :3003/:4000. No demo wipe.

## Root cause
`apps/parent-web/src/components/PickupPlanPanel.tsx`: `loadPlans` was a `useCallback` with deps
`[api, schoolDate, children, props.focusStudentId]`. `children` is `snapshot.children.filter(...)`,
a **new array on every render**, so `loadPlans` got a new identity every render.
`useEffect(() => loadPlans(), [loadPlans])` then refired → GET `/v1/pickup-plans` → `setBusy`/`setPlans`
→ re-render → new `children` → new `loadPlans` → effect … an unbounded loop (DevOps P2-063: ~668 GETs/load).

## Fix
- `children` and `focusStudentId` are read via refs; `loadPlans` deps are now `[api, schoolDate]`.
- New `src/lib/pickupPlanLoadGate.ts`: effect-driven loads claim a key (api identity + schoolDate
  [+ studentId]), so repeated renders with the same key never refetch. Explicit actions pass `force`.
- Refresh button forces plans + history reload.

## P2-029b cancel preserved
Cancel is still offered only via `guardianCanCancelPlanChange` (own `pending_school_review`), POSTs
`cancelPlanChangeRequest` (the cancel route), does not copy `res.plan` into state, then **forces**
`loadPlans` + `loadRequests` from the API and calls `onRefreshToday`. Submit path also forces reload.

## Verification
- `apps/parent-web`: `npm test` → **27/27 pass** (23 before + 4 new in `test/pickupPlanRequestLoop.test.ts`).
- `npm run typecheck` → clean.
- Request count on load (deterministic effect-semantics replay, real gate, counting fake API):
  - Before (legacy deps): runaway — hits the 1000-render cap with ≥500 GETs (matches DevOps ~668 observation).
  - After: **2 GETs** (1 `listPickupPlans` + 1 `listPlanChangeRequests`).
- Source guard asserts stable deps and cancel → forced API reload with no `setPlans` in the cancel path.
- Not done: live browser smoke on temp ports (no DOM/browser test runner in parent-web). DevOps can
  re-measure in a browser network tab on a temp port.

## Non-claims
Not G1, not production. No guardian-arrival UI, no QR bypass, no RCC close-session changes.
