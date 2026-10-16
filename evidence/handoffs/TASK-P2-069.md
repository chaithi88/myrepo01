# TASK-P2-069 — Parent date display in school timezone

- Branch: `task/P2-069-parent-date-display` (stacked on P2-068 `90d7759` to avoid a PickupPlanPanel conflict; merge 068 first or just this branch)
- Base tip: main `86e6093`
- Tip: see `git log -1` on branch (this commit)
- Local synthetic only. No push. Did not touch :3003/:4000.

## What changed
- New `apps/parent-web/src/lib/dateDisplay.ts` (+ synced copy in `apps/delegate-web/src/lib/`):
  `formatSchoolDateTime` ("Oct 15, 2026, 3:05 PM CDT"), `formatSchoolTime`, `formatSchoolDay`
  ("Thu, Oct 15, 2026", calendar-only, no tz shift), `resolveSchoolTimeZone` (first valid API tz; else
  device tz with zone abbreviation always shown + `fromSchool=false`).
- parent-web PickupPlanPanel: history `createdAt`/`decidedAt` were raw ISO dumps → school-tz formatted;
  planDate → human day. TZ source: Today `snapshot.timezone`, else plan-list/change-request-list
  response `timezone` (OpenAPI `PickupPlanChangeRequestListResponse.timezone`). Fallback banner
  `plan-tz-fallback` when no school tz.
- parent-web DelegationPanel: "ends" used `new Date(exp).toLocaleString()` (browser tz) → school tz.
- parent-web ParentHeader: raw `YYYY-MM-DD` → human day; me-only fallback labeled "School timezone: …".
- api types: `listPickupPlans` / `listPlanChangeRequests` results gain optional `timezone`.
- delegate-web DelegatePassView: QR "expires" used `toLocaleTimeString()` → `formatSchoolTime` with
  zone label. OpenAPI `DelegatePassSnapshot` has **no timezone field**, so delegate-web uses optional
  `timezone` if the API ever returns it, else device tz **with zone abbreviation**. Gap for Architect:
  add `timezone` to DelegatePassSnapshot (contract not changed here).
- parent-mobile: no raw Date rendered in UI (only `storedAtIso` internal metadata) — unchanged.

## Verification
- parent-web: `npm test` 33/33 pass (27 incl. P2-068 + 6 new `test/dateDisplay.test.ts`, fixed tz America/Chicago /
  America/New_York, DST CDT/CST); `npm run typecheck` clean.
- delegate-web: `npm test` 31/31 pass (incl. 6 new); `npm run typecheck` clean.
- No live smoke run.

## Non-claims
Not G1, not production. No guardian-arrival UI, no QR bypass, no RCC close-session fields.
