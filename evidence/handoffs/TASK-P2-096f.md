# TASK-P2-096f — RCC: stageBatch student list validation (Backend P2-103)

- Owner: RG RCC (web). Wave: Oct 25 completion (authorized by Chandra 2:15 PM CT, relayed by RG Coordinator).
- Branch: `task/P2-096f-rcc-stage-validation` from main `75b8c78`. Worktree `/workspace/rideguard-wt-rcc-p2096f`. Local commit only, not pushed.
- Contract: P2-097g `11e0899` (StageBatchRequest.studentIds required, minItems 1, uniqueItems, uuid → 422 VALIDATION before any lookup). Server: Backend P2-103 on 75b8c78 (`assertStageStudentIds`, batchService.ts). No server code was changed.

## The bug
`apps/rcc/src/App.tsx` onStage built `studentIds` with a bare `flatMap` over the batch's visits, so it could send `[]` (batch whose visits have no students) or repeats (a student on two visits). Since P2-103 the server answers both with 422 VALIDATION; before, `[]` staged nobody with a 200.

## Change (apps/rcc only)
- `src/lib/stageBatch.ts` (new):
  - `stageStudentIds(batch, visits)`: students on the batch's visits, same visit order as before, repeats dropped (first spelling kept; compared case-insensitively, as the server compares uuid values).
  - `planStageBatch(batch, visits)` → `{send:true, body:{expectedVersion, studentIds}}` or `{send:false, code:'STAGE_NO_STUDENTS', message}`.
  - `isStageValidationError` (422 + `VALIDATION`) and `explainStageError` → `VALIDATION: <plain words> (server detail: <server message>)`; the detail is added only when the server body carried a message (new `CloudApiError.serverMessage`, additive), so HTTP status text is never shown as server detail. Other codes fall through to `explainServerCode`.
- `src/hooks/useLiveWorkspace.ts`: `stageBatch(batch)` plans from the hook's own visits. Planner refusal → error text + failed action, returns before any client call. 422 VALIDATION → the readable text above; every other error still goes to `applyError` (unchanged classification).
- `src/components/BatchCard.tsx`: Stage ("Request staging") is also disabled when the plan would not send, title = reason; when staging is otherwise eligible a visible hint `data-testid="stage-blocked-<batchId>"` shows the reason. An existing eligibility reason (held / not locked) still wins. Who sees Stage is unchanged (same render condition, still disabled by `highImpactDisabled`).
- `src/App.tsx`: `onStage={() => void live.stageBatch(b)}`.
- No role, authorization, resolve, guardian, or server change. userOakRcc keeps rcc_operator + pickup_staff.

## Message texts
- Empty (client, nothing sent): `STAGE_NO_STUDENTS: No students on this batch's visits, so there's nothing to stage.`
- 422 empty (real server): `VALIDATION: The server rejected the staging request: the student list must name at least one student, with no repeats. (server detail: studentIds must name at least one student)`
- 422 duplicate (real server): `VALIDATION: The server rejected the staging request: the student list must name at least one student, with no repeats. (server detail: studentIds must not contain duplicates)`
- 422 without a server message: `VALIDATION: The server rejected the staging request: the student list must name at least one student, with no repeats.`

## Tests
- Unit `src/lib/p2096fStageValidation.test.tsx` (13): empty list → planner refuses, button disabled with reason, hint shown, onStage not called, hook returns before `client.stageBatch`; App no longer assembles the list; held batch keeps its own reason; duplicates (across and within visits, and case-only) de-duped in order and the request body is de-duped; 422 VALIDATION text with and without server detail, classified `other` (not denied/conflict); other codes not treated as validation; normal path identical ids/order to the old flatMap, Stage enabled, no hint; highImpactDisabled still disables.
- Real-API `realapi/p2096f.realapi.test.ts` (6, in-process cloud-api at 75b8c78, ephemeral port): harness/roles; TEST-ONLY raw `[]` → 422 VALIDATION, batch state/version unchanged; TEST-ONLY raw `[Bob, Bob]` → 422 VALIDATION, unchanged; real locked batch with a student-less visit → planner refuses, Stage disabled, zero stage calls; normal path (shared student on two visits) → planner sends each once, server stages (batch v2→v3, dismissals `staging_requested`; dismissal rows test-local `expected`); guardrails (no resolve, no guardian routes, never 4000/5173).

## Results @ 75b8c78 + this change (logs in `evidence/test-runs/2026-10-25-p2-096f-rcc-stage-validation/`)
| Step | Log | Result |
|---|---|---|
| npm ci | setup-npm-ci.log | exit 0 |
| package builds | setup-package-builds.log | ok, no FAIL |
| tsc | tsc.log | exit 0 |
| build | build.log | exit 0 |
| vitest full | vitest-full.log | 30 files, 266/266 (23 unit files = 208, 7 real-API files = 58) |
| real-API all, RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1 | vitest-realapi-all.log | 7 files, 58/58: p2044 12, p2048c 10, p2048h 11, p2070b 7, p2096 10, p2096f 6, p2096pending 2 (both probes present, FORCED) |
| message capture | p2096f-realapi-messages.log | texts above |

## Backend notes (recorded, not worked around)
- None new. Observed (pre-existing, unchanged by P2-103): a listed student with no dismissal row in the session gets 403 `CROSS_SCHOOL_DENIED` from stage, after the batch UPDATE (rolled back). Out of scope for this task; the RCC only sends students from the batch's own visits.

## Still open
RG-016 and SEC-004 stay open. No push. Ports 4000/5173 and the running demo untouched.
