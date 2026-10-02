# Engineering handoff

Task ID and requirement IDs: **TASK-P2-030** — Teacher classroom filter by authorized assignments (RG-009, RG-013)
Author and reviewer: RG Teacher (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/P2-030-teacher-classroom-filter` — implementation `b54a44e5c7ee1ebec78bf91ba76776d577674855`; base `ebbb905497bb7b999e48c29e9118dbf3bf5e075f`
Specification and contract revisions read: `docs/delivery/BACKLOG.md` P2-030; `docs/source-package/specs/08_TeacherView_Two_Modes.md` (assigned students only); `docs/design/screens/teacher-classroom-staging.md`; `evidence/handoffs/TASK-W1-009.md` residual; `evidence/handoffs/TASK-P2-023.md` freshness contract; live read-only probe of `GET /v1/me`, dismissals, and session snapshot on local cloud-api

## What is implemented
- Classroom workspace projects the session board through `projectClassroomBoard` / `boardAfterReconnect`
- Visible rows are only students in the **selected classroom that the signed-in actor is authorized for**
- Oakridge classroom staff (`userOakTeacher`) is assigned **only** to `room-101` (synthetic seed mirror). The UI does not offer another classroom
- A picked classroom that is not in the actor's assignments is discarded (`resolveSelectedClassroomId`)
- Switching classrooms replaces the visible set. Previous-room dismissal ids are not unioned in
- SSE/snapshot reconnect uses replace semantics (`boardAfterReconnect` ignores the previous visible list)
- Session or actor change clears `useLiveBoard` dismissals/visits before the next snapshot so the prior session cannot linger
- Unknown students (no roster classroom and no DTO `classroomId`) stay hidden
- If a dismissal DTO includes `classroomId`, that field wins over the local roster mirror
- Actors with no assignment see an empty board and a denied banner — the unfiltered session roster is not shown
- Card grid is keyed by the selected classroom so a switch remounts cards
- Riley Quinn added to the local roster mirror as `room-101`, matching seed `student.classroom_id`

### Explicit non-claims
- **No merge to main.** Local branch only. No push.
- **display / teacher-mobile:** N/A — not touched
- **No G1.** Simulated local only
- **No bay UI.** No offline release replay
- Standard vs Enhanced unchanged (server-pinned). Classroom vs pickup remain roles. Pickup workspace is not classroom-filtered
- **Not server-enforced.** cloud-api still returns the school-scoped dismissal list. Filtering is teacher-web only until Backend publishes assignments

## Files changed
- `apps/teacher-web/src/lib/classroomFilter.ts` (new)
- `apps/teacher-web/src/lib/classroom-assignments.ts` (new)
- `apps/teacher-web/src/lib/synthetic-roster.ts`, `actors.ts`
- `apps/teacher-web/src/app/classroom/page.tsx`, `globals.css`
- `apps/teacher-web/src/hooks/useLiveBoard.ts` (clear board on session/actor change)
- `apps/teacher-web/test/classroom-filter.test.ts` (new)
- `apps/teacher-web/package.json`, `README.md`
- `evidence/handoffs/TASK-P2-030.md`
- `evidence/test-runs/2026-10-02-p2-030-teacher-classroom-filter/`

**Not edited:** `services/cloud-api`, `packages/*`, RCC, Parent, display, teacher-mobile.

## How filtering works
1. Authorized classrooms come from `assignmentsForActor(actorId)` — a local synthetic catalog, not from the API.
2. Oak classroom staff → `[{ classroomId: 'room-101', label: 'Room 101 (synthetic)' }]` only.
3. Each dismissal's classroom is `dismissal.classroomId` when present, else `rosterClassroomId(studentId)` (seed mirror: Alice/Bob/Jordan/Riley `room-101`, Carol `room-202`).
4. `projectClassroomBoard` keeps rows whose classroom equals the selected **and** authorized id. Anything else is dropped.
5. One assignment → static label, no extra options. Zero assignments → empty board.

## Server gap (blocker for a real assignment API)
Live read-only probe (2026-10-02 CDT, signed synthetic JWT, Oak classroom staff):
- `GET /v1/me` membership keys: `schoolId`, `roles`, `tenantId`. Roles `['classroom_staff']`. No classroom assignment list.
- Dismissal keys: `dismissalId`, `sessionId`, `schoolId`, `studentId`, `visitId`, `state`, `releaseCommitId`, `version`. **No `classroomId`.**
- Session snapshot keys do not include assignments. `student.classroom_id` remains in the DB only (seed).
Same gap called out in `evidence/handoffs/TASK-W1-009.md`. TeacherView does not take Backend paths. A future DTO `classroomId` is already preferred when present.

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-teacher-p2030
git rev-parse HEAD
npm run typecheck -w @rideguard/teacher-web
npm test -w @rideguard/teacher-web
npm run build -w @rideguard/teacher-web
```
`test:integration` was **not** re-run: it mutates the shared local cloud-api. Classroom filter tests do not need the network.

## Observed results (2026-10-02 17:28 CDT)
| Check | Result |
|-------|--------|
| typecheck | PASS |
| unit | PASS — **40** tests / 0 fail (10 new classroom-filter tests) |
| next build | PASS (`/`, `/classroom`, `/pickup`) |
| integration-live | not run (shared API mutation) |

Evidence: `evidence/test-runs/2026-10-02-p2-030-teacher-classroom-filter/`

## Residuals
1. Server does not authorize or filter by classroom. A modified client can still call dismissal APIs for other students in the school. Needs Backend assignment + query scope.
2. Until that API exists, Oak staff authorization is the synthetic catalog above, aligned to seed `room-101`, not a live assignment record.
3. Dual-classroom switch is covered by unit fixtures. The seeded Oak teacher has one classroom, so the demo UI does not show a switcher.
4. Do **not** mark G1 from this handoff.

## Rollback
- Revert the branch commits under `apps/teacher-web` and this evidence. No schema change.

## Next owner
- **RG Coordinator**: integrate when ready. Do not mark G1. Display and teacher-mobile stay out of scope.
- **RG Backend** (separate task): expose staff classroom assignments and `classroomId` on dismissal/snapshot (or a scoped roster query). Teacher-web will prefer DTO `classroomId` without a client roster guess.

## Readiness stage
**simulated** — local teacher-web filter green; **not** server-enforced; **not** networked/pilot / G1.

## Tip stamp
Base: `ebbb905497bb7b999e48c29e9118dbf3bf5e075f`
Implementation: `b54a44e5c7ee1ebec78bf91ba76776d577674855`
(Branch tip = the docs-stamp commit after this file; `git rev-parse task/P2-030-teacher-classroom-filter`.)
