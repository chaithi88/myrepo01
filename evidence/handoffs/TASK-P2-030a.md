# Engineering handoff

Task ID and requirement IDs: **TASK-P2-030a** — publish scoped classroom assignment (RG-009, RG-013). Teacher-web can drop the seed-roster mirror after integrate. Does not close P2-030 UI.
Author and reviewer: RG Backend (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/P2-030a-classroom-assignment` — parent **`ce9a30068408eb021c4ef5491f7d1396d50e702d`** (main tip, includes P2-029a). Implementation **`e89292a679d9332f11f8f3a3160d3ef55383d651`**. Tip SHA is the docs-stamp commit after this file (`git rev-parse HEAD`).
Specification and contract revisions read: `docs/source-package/specs/08_TeacherView_Two_Modes.md` (show only the teacher's assigned students unless a broader role is explicitly granted); `docs/source-package/specs/18_API_Permissions_and_Configuration.md` (classroom staff acknowledges staging and readiness for assigned students; only assigned classroom staff or explicitly delegated staff may act; RCC class assignments); `docs/design/screens/rcc-admin.md` (teacher ↔ class linkage); `evidence/handoffs/TASK-P2-030.md` (client gap); `database/schema.sql` `student.classroom_id`. No new policy beyond that rule.

## Rule followed

`docs/source-package/specs/08_TeacherView_Two_Modes.md` (assigned students only, unless a broader role is explicitly granted) and `docs/source-package/specs/18_API_Permissions_and_Configuration.md` (staging/ready only for assigned classroom staff, or explicitly delegated staff).

Broader roles already named in specs/18 and `services/cloud-api/src/auth/roles.ts`: `school_admin`, `rcc_operator`, `pickup_staff`, `enhanced_verifier`, `exception_operator`. Those reads stay school-scoped. Classroom-only staff are scoped to `staff_classroom_assignment` rows in the actor's school.

## API shape

- `GET /v1/me` membership gains `classroomAssignments: [{ classroomId }]`. Oak classroom staff seed: `room-101` only. No `label` (spec does not define one). Other actors: `[]`.
- Dismissal DTO gains `classroomId` from existing `student.classroom_id` (`null` when unset).
- `GET /v1/dismissals?sessionId=&classroomId=`
- `GET /v1/sessions/:sessionId/snapshot?classroomId=`
- `GET /v1/sessions/:sessionId/events?classroomId=`
- Snapshot adds `classroomAssignments` and `classroomScope: { mode, classroomId }`.
  - `assigned` — exactly one classroom (the query, or the sole assignment when the query is omitted).
  - `none` — classroom staff with zero rows. Dismissals and visits are empty. Not the school roster.
  - `broader_role` — school-scoped. `classroomId` query is ignored (not a new filter).
- More than one assignment and no `classroomId` → `400 CLASSROOM_REQUIRED` (list, snapshot, SSE). Response is not the union.
- `classroomId` not in the actor's rows → `403 CLASSROOM_DENIED`.
- `POST .../acknowledge-staging` and `POST .../ready` → `403 CLASSROOM_DENIED` unless the student's `classroom_id` is an assignment row. No delegated-staff bypass.
- Cross-school header stays `403 CROSS_SCHOOL_DENIED`. Other school's session stays `404 SESSION_NOT_FOUND`.
- Seed: Oak teacher → `room-101` only (`staff_classroom_assignment`).

Switch/reconnect: each snapshot/SSE payload is one applied classroom. A second request for the other classroom does not include the first room's dismissal or visit student ids.

## Files

- `database/schema.sql`, `database/sqlite/schema.sqlite.sql`, `database/migrations/0010_p2_030a_staff_classroom_assignment.sql`
- `services/cloud-api/src/services/classroomAssignmentService.ts` (new)
- `services/cloud-api/src/services/dismissalService.ts`, `snapshotService.ts`, `sessionEventsService.ts`
- `services/cloud-api/src/routes/register.ts`, `src/db/seed.ts`, `src/db/pglite-store.ts`
- `services/cloud-api/test/classroom-assignment-p2-030a.test.ts`
- `evidence/handoffs/TASK-P2-030a.md`

Domain and device-adapters were not changed (no domain rebuild).

## Tests (2026-10-02 17:44 CDT)

| Suite | Result |
|-------|--------|
| focused `classroom-assignment-p2-030a.test.ts` | **5/5** pass |
| `@rideguard/domain` | **24/24** pass |
| `@rideguard/device-adapters` | **19/19** pass |
| `@rideguard/cloud-api` | **149/149** pass |
| cloud-api typecheck | pass |
| PGlite memory migrate | `staff_classroom_assignment` present |

Did not start or migrate the demo process on port 4000.

## Fail-closed gaps (not invented)

1. **No display label.** Specs do not name one. Clients may show `classroomId`.
2. **Explicitly delegated staff** is in specs/18 and has **no table or API**. Staging does not bypass assignment.
3. **`student.classroom_id` null** is not an assignment. Hidden from classroom staff. Staging returns `CLASSROOM_DENIED`.
4. **No write API** for class assignments (RCC admin screen describes the linkage; specs/18 does not specify a mutation). Seed and the table only.
5. **Broader roles** still receive every dismissal in the school, now with `classroomId`. A `classroomId` query does not filter them.
6. **`GET /v1/dismissals` still has no role gate** for non-classroom actors (pre-existing). This task did not add one.
7. **Batches** on the snapshot stay session-scoped. Batch rows have no student id.
8. Visits in `assigned` / `none` scope: student ids outside the applied classroom are removed; visits with none of those students are omitted. `familyId` / `vehicleId` remain on a visit that still includes an assigned student.

## Non-claims

- No merge, no push, no CloudAgent, no G1, no pickup-bay, no SEC-004.
- Teacher-web still has the local seed mirror until a client task reads `classroomAssignments` and `dismissal.classroomId`.
- P2-029a was already on parent `ce9a300`. This branch does not change cancel-plan behavior.
- Standard and Enhanced only. Domain transitions unchanged.

## Next owner

- **RG Coordinator**: integrate `task/P2-030a-classroom-assignment`. Do not mark G1.
- **RG Teacher**: drop `assignmentsForActor` / roster classroom mirror once this API is on the tip the client uses. Prefer `dismissal.classroomId` and pass `classroomId` when the actor has more than one assignment.

## Tip stamp

Parent: `ce9a30068408eb021c4ef5491f7d1396d50e702d`
Implementation: `e89292a679d9332f11f8f3a3160d3ef55383d651`
(Branch tip = the docs-stamp commit after this file.)
