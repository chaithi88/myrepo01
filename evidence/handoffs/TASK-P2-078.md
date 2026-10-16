# Engineering handoff

Task ID: **TASK-P2-078**, Teacher checkpoint UI for Option A guardian arrival (RG-016 / ADR-012 / P2-076)
Author and reviewer: RG Teacher (implementer). Reviewer: RG Coordinator.
Branch: `task/P2-078-teacher-guardian-arrival`. Base `a6110a43439a2d6c7ea3ea5e7a55ffac9c74a143` (main tip ≥ a6110a4; P2-076 merged). Implementation `4a734e2d7f5b682bcc8505619ad43c51b65489c4`. The tip is the commit that adds this handoff.
Worktree: `/workspace/rideguard-wt-teacher-p2078`

## Dependency: Backend P2-077 **not on main**
- `docs/delivery/tasks.csv` P2-077 status: **assigned** (pending).
- OpenAPI note: "Not implemented in cloud-api yet".
- Probe on isolated temp cloud-api `:4178`: `POST /v1/visits/.../guardian-arrival` → **404** route not found.
- Client is typed to P2-076 OpenAPI (`GuardianArrivalRequest` / `GuardianArrivalResponse`) and unit-tested with a **mocked** `fetch`. Live guardian-arrival path waits on P2-077.

## What changed (apps/teacher-web only)
- `src/lib/guardianArrival.ts` — role gate (`pickup_staff` | `enhanced_verifier`), Enhanced-only visibility, synthetic linked-guardian catalog (name only; Casey→Jordan restricted → See office), post-confirm copy, authority-flag checks (arrival never enables handoff / clears holds), staff-safe error formatting.
- `src/lib/api.ts` — `confirmGuardianArrival` → `POST /v1/visits/{visitId}/guardian-arrival` with **Idempotency-Key**; body only `{ studentId, guardianUserId }`.
- `src/components/GuardianArrivalPanel.tsx` — checkpoint UI on the Enhanced visit card.
- Wired into `EnhancedVerifierPanel` (shown only when pickup page is Enhanced). Standard mode does not surface the action.
- Synthetic guardian IDs on `SYNTHETIC_IDS` (Avery / Casey).

### Hard constraints honored
- Arrival UI does **not** imply pickup authority, handoff confirmation, or hold clear.
- Does **not** enable handoff controls from arrival.
- No GPS / geofence / hardware / QR bypass / Parent writes.
- Restricted guardian → **See office** only (no restrictionDetail).
- Holds stay visible via existing pickup Hold visibility (P2-067); arrival does not mutate them.

## Files
- `apps/teacher-web/src/lib/guardianArrival.ts` (new)
- `apps/teacher-web/src/components/GuardianArrivalPanel.tsx` (new)
- `apps/teacher-web/src/components/EnhancedVerifierPanel.tsx`
- `apps/teacher-web/src/app/pickup/page.tsx`
- `apps/teacher-web/src/lib/api.ts`, `types.ts`, `actors.ts`
- `apps/teacher-web/test/guardian-arrival.test.ts` (new)
- `apps/teacher-web/package.json`
- `evidence/handoffs/TASK-P2-078.md`
- `evidence/test-runs/2026-10-15-p2-078-teacher-guardian-arrival/`

**Not edited:** `services/cloud-api`, contracts, Parent, RCC, display.

## Verification
Evidence: `evidence/test-runs/2026-10-15-p2-078-teacher-guardian-arrival/`

| Check | Result |
|-------|--------|
| typecheck | PASS |
| unit | **97/97** (mocked guardian-arrival client + role/list/restricted/copy/holds/handoff tests) |
| next build | PASS |
| integration regression | **6/6** on temp `:4178` (existing paths) |
| guardian-arrival live | **blocked** — P2-077 absent (404) |

## Gaps
1. **P2-077 Backend** must land before live confirm works.
2. **No staff list-guardians API** — UI uses a synthetic seed-mirror catalog (name + restricted flag only). Replace when Backend publishes a staff-safe linked-guardian read.
3. OpenAPI guardian-arrival parameters do not list `Idempotency-Key`; client still sends it per task / local mutation convention — confirm with Backend when implementing P2-077.
4. Q1–Q4 from P2-076 remain open (identity practice, restriction values, QR overwrite, corrections).

## Non-claims
- No merge, no push. No G1. **RG-016 and SEC-004 stay open.**
- Ports **3002** and **4000** not called. Temp **4178** only; killed after.
- Synthetic only.

## Tip stamp
