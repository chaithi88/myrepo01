# Engineering handoff

Task ID and requirement IDs: **TASK-P2-041c** / RG-016 A2 and B1 (contract freezes from RG Coordinator rulings 1, 2, 5 on P2-041b). Docs/OpenAPI/contract fixtures and validation only. No product code. No policy change.
Author and reviewer: RG Architect (author); RG Coordinator (integrator review)
Repository branch: `task/P2-041c-contract-freezes`
- Base: `0198d6fc6a3ddd1b8a82c48d6f4d5a6359794fdc` (`0198d6f`, main with P2-041b `a2631f1` merged)
- Local only (D02). Not pushed. No remotes. Synthetic data only.

RG-016 stays **open**. SEC-004 open. D08 open. Simulated G1 unchanged.

## Source of truth read

`services/cloud-api/src/services/sessionService.ts` (`requireExpectedVersion`, `closeSession`, `reopenSession`, `toSessionDto`, `ClosureReport`), `services/cloud-api/src/services/exceptionsService.ts` (`approveExceptionSecondary`, `assignMembership`, `createException`, `toCaseDto`), `services/cloud-api/src/routes/register.ts`, `database/schema.sql` (`dismissal_session`, `session_closure_report`, `exception_case.session_id`).

## Frozen

1. **409 `VERSION_REQUIRED`** when `expectedVersion` is omitted (or null) on `POST /sessions/{sessionId}/close`, `POST /sessions/{sessionId}/reopen`, `POST /exceptions/{exceptionId}/secondary-approvals`. Mirrors `POST /memberships`. Non-integer or < 1 is 422 `VALIDATION`. Confirmed in cloud-api (`sessionService.requireExpectedVersion`, `exceptionsService.approveExceptionSecondary`).
2. **`reopened` status.** New `SessionStatus` enum `[draft, ready, active, closed, reopened]`; `Session.status` refs it. Close after reopen inserts a new immutable `session_closure_report` row (new id); prior reports untouched. `SessionClosureReport`, `Session.closureReportId`, `ReopenSessionResponse.closureReportId`, close/reopen descriptions and the `session.reopened` event description updated so none imply a single report per session. Close 409 list now also names `INVALID_STATE` (Backend emits it for other statuses).
3. **`ExceptionCase.sessionId`** is `uuid` + `nullable: true`, still required. `''` rejected. `CreateExceptionRequest.sessionId` stays required (cloud-api create requires it too; no sessionless create exists).

## Not done (by ruling)

- **Event payloads vs schemas: pending Backend P2-042b.** Event payload schemas are not changed here beyond one description sentence on `session.reopened`. Freeze after Backend reports; align or report drift, do not loosen.
- **Retain stays blocked.** `POST /dismissals/{id}/retain` is not in OpenAPI. `retain_missing_student` stays `blocked` / `WORKFLOW_MISSING`. exception_operator gets no retain. Coordinator is raising it with Chandra.

## Backend mismatch found

- `exceptionsService.toCaseDto` returns `sessionId: ''` when `exception_case.session_id` is NULL. Contract now requires `null`; `''` is a defect (Coordinator already told Backend).
- `SessionStatus` `ready` is accepted by start/close but never written by cloud-api today (create writes `draft`). Contract lists it because Backend accepts it; no new transition added.

## Unchanged

exception_operator-only resolve; school_admin-only memberships/close/reopen; delegated RCC close disabled; Oak `userOakRcc` untouched; no bay; no signal writes; forbidden resolutions out of the enum; D1/E1; C3 map.

## Tests

`npm test -w @rideguard/contracts` → passed=47 failed=0 (was 42). New: positive `exception-case.no-session.json` (`sessionId: null`), `session.reopened.json`; negative `exception-case.empty-session-id.invalid.json` (`sessionId: ''`), `session.unknown-status.invalid.json`; structural check for VERSION_REQUIRED on the three routes + memberships, SessionStatus, nullable-but-required sessionId, create still requiring sessionId, and no retain route.
