# TASK-P2-086a — Handoff association + consumption codes (for Backend P2-086)

- **Base:** main `9490a10`. Coordinator named `52b2d14`; main had moved on by docs/board-only commits (P2-085d `2123bf1`, `e3c9af0`, merge `c9be5d3`, board `9490a10`), with nothing touching handoff or reservations. Branched with Coordinator approval. Branch `task/P2-086a-handoff-codes`. Local only: no remotes, nothing pushed. Synthetic only.
- **Scope:** contracts/docs/fixtures/handoff only. No product code. QA files not edited. P2-076/076b/083a/084a semantics unchanged. RG-016 and SEC-004 stay open.
- **Sources read:** QA `tests/acceptance/p2-085/handoff-r1-r2.test.ts` at `b1d9c02` (not on main; read via `git show`); Security `TASK-P2-084s-security-recheck.md` / findings summary; `dismissalService.ts` (`authorizeRelease`, `applyTransition`); `authorizationProtocolService.ts` (`visitMismatch`, `assertVisitStudentLink`, `httpStatusForCode`); domain `studentDismissal.ts`; migration 0004 `release_reservation`.

## What cloud-api does today (main 9490a10)
- `authorizeRelease` (dismissalService.ts ~396–447): dismissal bound to another visit → 409 `VISIT_MISMATCH`; then `VISIT_DISASSOCIATED`. Passes `associatedWithVisit: true` unconditionally, so a null-visit dismissal accepts any school visit (R-2). No visit_student or session check.
- Enhanced: `authorizationValid` = any active `authorized_driver` for the student; no reserve/commit required (R-1).
- `applyTransition` maps domain `NOT_ASSOCIATED`, `AUTHORIZATION_INVALID`, `DRIVER_VERIFICATION_REQUIRED`, `RELEASE_HOLD`, `NOT_READY`, `NOT_AUTHORIZED` → 403.

## Decisions
1. Enhanced handoff without committed consumption → **403 `AUTHORIZATION_INVALID`** (existing domain code).
2. Dismissal bound to A, handed off under B → **409 `NOT_ASSOCIATED`** (replaces VISIT_MISMATCH on this route only).
3. `NOT_ASSOCIATED` → **409**, defined as: visit not in dismissal's session, or no `visit_student` (visit, student), or dismissal bound to a different visit.
Rationale: `docs/architecture/HANDOFF_ASSOCIATION_AND_CONSUMPTION_CODES.md`.

## QA alignment
QA's tests align fully; no QA change needed. R1-a/R1-b assert any 4xx + no state change (403 satisfies). R2-a..R2-e assert `code === 'NOT_ASSOCIATED'` + 4xx + no state change (409 satisfies). QA's header comment ("HTTP status assumed 409 — TBD", "Refusal code: TBD") can be updated to cite this contract at QA's discretion.

## Backend changes needed (P2-086)
1. `dismissalService.ts authorizeRelease`:
   - Replace the `row.visit_id !== body.visitId` → `VISIT_MISMATCH` throw with `ApiError(409, 'NOT_ASSOCIATED', 'Student is not associated with this visit')`.
   - Add before `assertVisitNotDisassociated`: visit's `session_id` must equal dismissal `session_id`, and `visit_student (visitId, row.student_id)` must exist; else 409 `NOT_ASSOCIATED`. Re-run the same check in `guardInTx`.
   - Pass `associatedWithVisit` = the computed result (stop forcing `true`).
2. Enhanced (R-1): set `authorizationValid` only when a `release_reservation` row exists with `student_id = row.student_id`, `visit_id = body.visitId`, `release_commit_id IS NOT NULL` (and, if `body.delegationId` is given, `delegation_id = body.delegationId`). Otherwise domain returns `AUTHORIZATION_INVALID` (403). Re-check inside the tx. Do not consume or modify the delegation here. Recommended: set `student_dismissal.release_commit_id` to that reservation's `release_commit_id` rather than a fresh uuid, so confirm-physical-handoff matches the protocol commit (Backend to confirm; flag if it breaks existing tests).
3. `applyTransition` status map: move `NOT_ASSOCIATED` from 403 to 409.
4. No change to reserve/commit/arrival (`VISIT_MISMATCH` stays). Existing tests asserting `VISIT_MISMATCH` on handoff A/B (if any) must move to `NOT_ASSOCIATED`.

## OPEN (not decided)
- **OPEN-1:** Enhanced pickups with no delegation (guardian picking up in person). Today there's no consumption path without `/delegations/{id}`. R-1 as specified blocks such handoffs. Is that intended, or should guardian Enhanced pickups have their own committed path? Needs Chandra/Security; Backend must surface any seeded flows this blocks.
- **OPEN-2:** whether the dismissal `release_commit_id` must equal the protocol commit (recommended above).
- **OPEN-3:** confirm-physical-handoff association: not changed here (it already requires `releaseCommitId`); revisit if Security asks.
- **C1** (Standard per-person eligibility), **R-3** (delegate pass/QR wording), Q1–Q4, Q2 restriction values: unchanged, with Chandra.

## Files
- `packages/contracts/openapi/openapi.yaml` (authorizeHandoff description, 403/404/409 + examples)
- `packages/contracts/scripts/validate-schemas.mjs` (P2-086a block, 5 tests)
- fixtures/responses: `authorize-handoff.not-associated.error.json`, `authorize-handoff.no-committed-consumption.error.json`, `authorize-handoff.visit-mismatch-superseded.invalid.json`, `authorize-handoff.not-associated-leak.invalid.json`
- `docs/architecture/HANDOFF_ASSOCIATION_AND_CONSUMPTION_CODES.md` (new), `docs/architecture/ARCHITECTURE_STATUS.md`

## Tests
packages/contracts `npm test`: before 155/0; after 160/0 (+5 P2-086a).
