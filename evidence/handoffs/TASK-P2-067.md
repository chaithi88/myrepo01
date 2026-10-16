# Engineering handoff

Task ID: **TASK-P2-067**, TeacherView pickup Hold status visibility (read-only)
Author and reviewer: RG Teacher (implementer). Reviewer: RG Coordinator.
Branch: `task/P2-067-teacher-pickup-hold-visibility`. Base `86e6093ab209b93b2565074da5efd449c3e3200e` (main tip at start; ≥ 86e6093; P2-060 already on main as `be3adc5`). Implementation `80559aa3826e46959ae1c36152e4d6195382a15f`. The tip is the commit that adds this handoff.
Worktree: `/workspace/rideguard-wt-teacher-p2067`

## What changed (apps/teacher-web only)

### Pickup Hold visibility (read-only)
- New `src/lib/pickupHoldVisibility.ts`:
  - `canViewPickupHoldStatus(roles)` — `pickup_staff` | `rcc_operator` (same set as DISMISSAL_HOLD_RETAIN; not widened). `classroom_staff` alone → false.
  - `pickupHoldStatusView(d)` — status from `state === 'held'`; operational `reason` / `responsibleStaffId` when the live-board DTO carries them; otherwise honest unavailable. **Timing** always unavailable (no `heldAt` on DismissalRow / toDto).
  - `pickupHoldStatusMayBeStale` + `PICKUP_HOLD_STALE_MESSAGE` when the live board is stale or offline.
  - `handoffBlockedByActiveHold` — authorize-release / handoff stays blocked while held.
  - Forbidden custody-narrative keys listed; never rendered.
- New `PickupHoldStatusList` on `/pickup` when `canViewPickupHoldStatus` — held rows from `useLiveBoard` only. **No** create / clear / override / Mark held controls.
- Classroom Hold gating (`allowHoldRetain` + classroom-only Mark held) unchanged.
- `DismissalCard` handoff explicitly disabled when held/retained; `commitHandoff` refuses held rows client-side (server already has no authorize_release from `held`).

### Types note
- `DismissalDto.reason` / `responsibleStaffId` comments updated: list/snapshot/SSE may carry them after P2-050b when stored.

## Files changed
- `apps/teacher-web/src/lib/pickupHoldVisibility.ts` (new)
- `apps/teacher-web/src/components/PickupHoldStatusList.tsx` (new)
- `apps/teacher-web/src/app/pickup/page.tsx`
- `apps/teacher-web/src/components/DismissalCard.tsx`
- `apps/teacher-web/src/lib/types.ts`
- `apps/teacher-web/test/pickup-hold-visibility.test.ts` (new)
- `apps/teacher-web/package.json`
- `evidence/handoffs/TASK-P2-067.md`
- `evidence/test-runs/2026-10-15-p2-067-teacher-pickup-hold-visibility/`

**Not edited:** `services/cloud-api`, `packages/*`, RCC, Parent, display, teacher-mobile, classroom Hold UI gate.

## Verification
Evidence: `evidence/test-runs/2026-10-15-p2-067-teacher-pickup-hold-visibility/`

| Check | Result |
|-------|--------|
| typecheck | PASS (exit 0) |
| unit | **85/85** pass (17 suites; +13 new) |
| next build | PASS (`/`, `/classroom`, `/pickup`) |
| integration-live | **6/6** vs temp cloud-api `127.0.0.1:4167` (isolated sql.js; signed mint JWT; killed after) |

## Server gaps (reported, not fixed)
1. **No hold timing on DismissalRow / toDto.** There is no `heldAt` (or equivalent) on list/snapshot/SSE. Pickup shows "Hold timing unavailable (not in server list)".
2. **Reason / responsibleStaffId** are present only when the server stored hold detail (P2-050b). Pre-0015 or detail-less held rows still show unavailable reason/staff — status chip still comes from `state`.
3. **Hold create/clear/override** remain classroom / API concerns; pickup intentionally has no mutation UI. Domain `held` still has no `authorize_release` transition.

## Non-claims
- No merge and no push (D02). No G1. No bay UI. Synthetic only.
- Ports **4000** and **3002** were not called by this task. Temp API on **4167** only; process killed and temp DB deleted.
- `services/cloud-api` was not edited.

## Tip stamp
