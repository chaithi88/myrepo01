# Engineering handoff

Task ID and requirement IDs: **TASK-P2-030b** — Teacher classroom board uses API classroom assignments (RG-009, RG-013)
Author and reviewer: RG Teacher (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/P2-030b-teacher-use-assignment` — implementation `450425dd8433d156b6cd252cfd360c8a55a14b22`; base `db206636b21a5f22dc9e2610a9887f45bdbd08bb`
Specification and contract revisions read: Coordinator assignment P2-030b; `services/cloud-api` `classroomAssignmentService.ts` and `GET /v1/me` as published on `db20663` (read-only; not edited); prior `evidence/handoffs/TASK-P2-030.md`

## What is implemented
- Teacher-web no longer keeps a local seed-roster classroom mirror (`rosterClassroomId` / `assignmentsForActor` removed).
- Assignments are read from `GET /v1/me` membership `classroomAssignments: [{ classroomId }]`.
  - Sign-in copies that list onto the actor session (ids only; the API has no label).
  - A restored session that predates the field calls `GET /v1/me` once. If that call fails, the field stays unset and the classroom board stays hidden. It does not fall back to student names.
- Oak classroom staff is `room-101` only when that is what membership returns. The client does not add `room-202` or any other room.
- Scope matches the API:
  - One assignment and no pick → that classroom (query and board).
  - Two or more and no pick → `CLASSROOM_REQUIRED` (400). The board stays empty. Rooms are not unioned. The roster is not loaded until a choice is made.
  - Unknown or out-of-assignment pick → `CLASSROOM_DENIED` (403). Students stay hidden. The client does not fall back to the first room.
  - Zero assignments and no pick → empty board (not the school roster).
- A dismissal is visible only when `dismissal.classroomId` equals the scoped room and that room is in the actor's assignments. A missing `classroomId` stays hidden.
- Filter switch and SSE/snapshot reconnect replace the visible set (`boardAfterReconnect` / `projectClassroomBoard` do not merge `previousVisibleIds`). Session or actor change still clears the live board first. A classroom change aborts the previous stream and queries the new `classroomId`.
- Pickup does not send `classroomId` and is not classroom-filtered.

### Explicit non-claims
- **No merge to main.** Local branch only. No push (D02).
- **display / teacher-mobile:** not touched.
- **No G1.** Simulated local only.
- **No bay UI.** No offline release replay.
- Standard vs Enhanced unchanged (server-pinned). Classroom vs pickup remain roles.
- **Port 4000 was not called.** cloud-api was not started. `test:integration` was not run.
- **cloud-api was not edited.** This branch only consumes the contract already on `db20663`.

## Files changed
- `apps/teacher-web/src/lib/classroomFilter.ts`
- `apps/teacher-web/src/lib/classroom-assignments.ts`
- `apps/teacher-web/src/lib/synthetic-roster.ts` (display names only; classroom ids removed)
- `apps/teacher-web/src/lib/types.ts`, `api.ts`, `sse.ts`
- `apps/teacher-web/src/hooks/useLiveBoard.ts`
- `apps/teacher-web/src/app/classroom/page.tsx`, `page.tsx`
- `apps/teacher-web/src/components/StaffProvider.tsx`, `DismissalCard.tsx`
- `apps/teacher-web/test/classroom-filter.test.ts`
- `apps/teacher-web/README.md`
- `evidence/handoffs/TASK-P2-030b.md`
- `evidence/test-runs/2026-10-02-p2-030b-teacher-assignment-api/`

**Not edited:** `services/cloud-api`, `packages/*`, RCC, Parent, display, teacher-mobile.

## How assignments are read
1. `assignmentsFromMembership` normalizes `membership.classroomAssignments`. Blank ids are dropped. Duplicates collapse. No actor-id catalog.
2. `resolveClassroomScope(assignments, picked)` returns `scoped` | `required` (400 `CLASSROOM_REQUIRED`) | `denied` (403 `CLASSROOM_DENIED`) | `none`.
3. When scoped, snapshot, dismissal list, and SSE include `classroomId`. Otherwise the classroom board does not query.
4. `projectClassroomBoard` filters the returned rows by DTO `classroomId` again so a missing or unauthorized classroom cannot appear.

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-teacher-p2030b
git rev-parse HEAD
npm run typecheck -w @rideguard/teacher-web
npm test -w @rideguard/teacher-web
npm run build -w @rideguard/teacher-web
```
Do not run `test:integration`. Do not start cloud-api. Do not call port 4000.

## Observed results (2026-10-02 CDT)
| Check | Result |
|-------|--------|
| typecheck | PASS (exit 0) |
| unit | PASS — **46** tests / 0 fail |
| next build | PASS (`/`, `/classroom`, `/pickup`) |
| integration-live | not run |
| port 4000 | not called |

Evidence: `evidence/test-runs/2026-10-02-p2-030b-teacher-assignment-api/`

## Residuals
1. Classroom mutations (ack/ready/hold/retain) still do not send `classroomId`. The server enforces assigned-classroom on those routes itself (P2-030a). This task did not change mutation bodies.
2. A teacher with two assignments must pick a room in the UI before any roster loads. There is no seeded dual-room Oak teacher in this client.
3. Display names remain a local synthetic map. They are not used as a classroom.
4. Do **not** mark G1 from this handoff.

## Rollback
- Revert the branch commits under `apps/teacher-web` and this evidence. No schema change.

## Next owner
- **RG Coordinator**: integrate when ready. Do not mark G1. Display and teacher-mobile stay out of scope.

## Readiness stage
**simulated** — local teacher-web against the published assignment contract; unit-only; **not** networked/pilot / G1.

## Tip stamp
Base: `db206636b21a5f22dc9e2610a9887f45bdbd08bb` (`db20663`; main HEAD at branch time; no later main commits were included)
Implementation: `450425dd8433d156b6cd252cfd360c8a55a14b22`
(Branch tip = the docs-stamp commit after this file.)
