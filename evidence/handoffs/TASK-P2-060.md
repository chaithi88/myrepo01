# Engineering handoff

Task ID: **TASK-P2-060**, TeacherView Hold/Retain role gate + /classroom reload restore wait
Author and reviewer: RG Teacher (implementer). Reviewer: RG Coordinator.
Branch: `task/P2-060-teacher-hold-gate`. Base `3b391d8` (main at start). Implementation `b4a72c622f2602b9f7a2334ebc48918d89700f95`. The tip is the commit that adds this handoff.
Worktree: `/workspace/rideguard-wt-teacher-p2060`

## What changed (apps/teacher-web only)

### Hold/Retain role gate
- New `src/lib/holdRetainRoles.ts`:
  - `DISMISSAL_HOLD_RETAIN_ROLES` = `pickup_staff` | `rcc_operator` (mirrors cloud-api `services/cloud-api/src/auth/roles.ts`).
  - `canUseHoldRetainControls(roles)` reads the same strings as GET `/v1/me` membership roles on `ActorSession.roles`. No client-side mode invent.
- `DismissalCard` takes `allowHoldRetain` (default **false**, fail-closed). Hold and Retain buttons are **hidden** (not merely disabled) when false.
- Classroom and pickup pages pass `allowHoldRetain={canUseHoldRetainControls(actor.roles)}`. Dialogs for hold/retain are gated the same way.
- `classroom_staff` alone no longer sees Mark held / Retain. Actors with `pickup_staff` or `rcc_operator` (e.g. Oak RCC) keep Retain on pickup. Dual-role classroom+pickup still sees both on classroom.

### Session restore before redirect
- New `src/lib/sessionRestore.ts` `decideWorkspaceRoute`: while `StaffProvider.loading` is true, decision is `wait` — no redirect.
- `/classroom` and `/pickup` both wait for restore, show a "Restoring session…" banner, then redirect to `/` only if there is still no actor. Cross-workspace redirects (classroom↔pickup) also wait.
- Fixes reload bounce: actor is null until async sessionStorage + optional remint/`getMe` finishes, so the old `if (!actor) router.replace('/')` ran too early.

### Tests
- `test/hold-retain-gate.test.ts` — role gate (hide for classroom_staff; allow pickup/rcc; dual-role) + restore decisions (wait / home / ready / cross-workspace).

## Files changed
- `apps/teacher-web/src/lib/holdRetainRoles.ts` (new)
- `apps/teacher-web/src/lib/sessionRestore.ts` (new)
- `apps/teacher-web/src/components/DismissalCard.tsx`
- `apps/teacher-web/src/app/classroom/page.tsx`
- `apps/teacher-web/src/app/pickup/page.tsx`
- `apps/teacher-web/test/hold-retain-gate.test.ts` (new)
- `apps/teacher-web/package.json`, `README.md`
- `evidence/handoffs/TASK-P2-060.md`
- `evidence/test-runs/2026-10-15-p2-060-teacher-hold-gate/`

**Not edited:** `services/cloud-api`, `packages/*`, RCC, Parent, display, teacher-mobile.

## Verification
Evidence: `evidence/test-runs/2026-10-15-p2-060-teacher-hold-gate/`

| Check | Result |
|-------|--------|
| typecheck | PASS (exit 0) |
| unit | **72/72** pass (12 suites; +10 new) |
| next build | PASS (`/`, `/classroom`, `/pickup`) |
| integration-live | **6/6** vs temp cloud-api `127.0.0.1:4150` (isolated sql.js; signed mint JWT; killed after) |

## Server gaps (reported, not fixed)
1. **Hold control placement vs roles.** API hold/retain allow `pickup_staff` | `rcc_operator`. Teacher-web still only places the **Hold** button on the classroom workspace. `rolesToWorkspaces` maps those roles to **pickup** (not classroom) unless the actor also has `classroom_staff`, so a typical Oak RCC sees Retain on pickup but has no classroom Hold button. Client now correctly hides Hold/Retain from classroom_staff; it does not relocate Hold onto pickup.
2. **cloud-api was not changed.** Role strings already match. No Backend edit in this branch.

## Non-claims
- No merge and no push (D02). No G1. No bay UI. display / teacher-mobile not touched. Synthetic only.
- Ports **4000** and **3002** were not called. Shared demo not restarted.
- Temp API on **4150** only; process killed and `/tmp/p2060/teacher-it.sqlite` deleted after integration.

## Tip stamp
