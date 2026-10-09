# Engineering handoff

Task ID: **TASK-P2-050**, TeacherView hold reason / disposition drops after refresh
Author and reviewer: RG Teacher (implementer). Reviewer: RG Coordinator.
Branch: `task/P2-050-teacher-hold-reason`. Base `1a47a2fa0fb973ba5f721c5a0eae8805c52a6732` (main at start). Implementation `ea580c32da87ee99ea2b3a22864ae1b362ce7676`. The tip is the commit that adds this handoff.
Worktree: `/workspace/rideguard-wt-teacher-p2050`

## Root cause: BOTH (mostly server)

### Server (Backend gap, not edited)
All three refresh paths share one DTO, and it has no hold or retain detail:
- `services/cloud-api/src/services/dismissalService.ts` L30-48 `toDto` returns only `dismissalId, sessionId, schoolId, studentId, visitId, state, releaseCommitId, version, classroomId`.
- `listDismissals` (same file L288-307) maps every row through `toDto`. It is used by:
  - `GET /v1/dismissals?sessionId=` (`src/routes/register.ts` L561-575)
  - `GET /v1/sessions/:id/snapshot` (`src/services/snapshotService.ts` L90, L107)
  - the SSE `snapshot` event (`src/services/sessionEventsService.ts` L103, L112, which reuse `getSessionSnapshot`)
- Only the action responses add the detail:
  - `holdDismissal` (L371-376) adds `disposition: 'held'`, `reason`, `responsibleStaffId`.
  - `retainDismissal` (L452-458) adds `disposition: 'retained'`, `reason`, `responsibleStaffId`, `safeDisposition`.
- Persistence is part of the gap too. The hold `reason` is written only to `audit_event.reason` (L357-370). The retain `reason`/`safeDisposition` exist only inside the concatenated audit string (L436). `student_dismissal` (`database/schema.sql` table at ~L344-357) has `held_responsible_staff_id` but no reason or safe-disposition columns. `toDto` does not expose `held_responsible_staff_id` either.
- The snapshot etag (`snapshotService.ts` L93-100) is version-only. That is fine here, because a hold bumps the version.
- No existing cloud-api test asserts hold or retain fields on list or snapshot rows.

**Backend ask (route via Coordinator):** persist and expose on the list, snapshot and SSE dismissal DTO for held or retained rows:
- `disposition` (`'held' | 'retained'`)
- `reason`
- `safeDisposition` (retain)
- `responsibleStaffId` (hold: `held_responsible_staff_id`; retain: from the body)

Teacher-web already renders these fields when they are present, so no client change is needed once Backend adds them.

### Client (fixed in this branch)
- `DismissalCard` showed `Reason:` and safe disposition only when present, so after a refresh the detail vanished silently. Nothing said it was unavailable.
- In `useLiveBoard`, SSE and poll snapshots replaced rows without a version check. A snapshot built before the hold commit could land after the hold response and briefly paint the row at an older, unheld state.
- Field names and the replace logic were otherwise correct. The client was not discarding any field the server sends.

## What changed (apps/teacher-web only)
- New `src/lib/holdDisplay.ts`:
  - `supervisionView` / `supervisionSummary`: held or retained status comes from `state`, which is on every DTO. Reason and safe disposition are `known` only when the server row carries them. Otherwise they show an explicit "… unavailable (not in server list)" text. Nothing is invented and nothing is cached client-side.
  - `reconcileDismissals`: replace, not union (rows missing from the incoming list are dropped). For a matching id, the incoming row wins unless the current row has a strictly higher server version. The next snapshot at that version replaces it and drops the action-only fields.
  - `applyActionDismissal`
- `useLiveBoard.ts`: live poll and SSE snapshots use `reconcileDismissals`. An explicit `refresh()` and session/classroom/actor switches still replace outright or clear first (the P2-030b behavior is unchanged).
- `DismissalCard.tsx` shows the Held or Retained chip from state, plus the reason and safe disposition lines, or the italic unavailable state.
- The classroom supervised list and the pickup retained list use `supervisionSummary`. Pickup's retain path uses `applyActionDismissal`.
- `types.ts` adds `responsibleStaffId?` and documents `reason` as action-only today.
- Retained (`dismissed_other_method`) still maps to "not collected" / broad `other`, never `completed`. `handed_over` has no supervision view.

## Verification
Evidence: `evidence/test-runs/2026-10-09-p2-050-teacher-hold-reason/`
- typecheck: exit 0
- unit: **62/62** pass (10 suites). `test/hold-reason.test.ts` adds 16 tests:
  - fixture keys match `toDto`
  - hold response shows the reason
  - refresh, live snapshot replace and reconnect each keep held with an unavailable reason
  - a late older snapshot cannot regress held
  - a newer version wins
  - no union
  - a blank reason is never invented
  - server detail is used when present
  - retained: response detail, unavailable after refresh, never collected, `handed_over` ≠ retained ≠ held
- `next build`: exit 0

## Non-claims
- `services/cloud-api` was not edited. cloud-api was not started. Ports 4000 and 3002 were not called, and the shared :3002 process was not touched. `test:integration` was not run.
- No merge and no push (D02). No G1. No bay UI. Display and teacher-mobile were not touched. Synthetic only.
- After a refresh, the reason really is unavailable to Teacher until the Backend change lands. This branch makes that visible; it does not restore the data.
