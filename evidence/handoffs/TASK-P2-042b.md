# TASK-P2-042b: emitted event payloads vs P2-041 contract schemas, plus sessionId null (Backend)

- Branch: `task/P2-042bd-events-and-b1-a2-fixes` (renamed from `task/P2-042b-event-payloads`; shared with P2-042d). Local only, not pushed, not merged.
- Worktree: `/workspace/rideguard-wt-backend-p2042b` (node_modules symlinked from `/workspace/rideguard`, excluded via `.git/info/exclude`)
- Parent: `adac5e03b017986d522eb26ccdceaee6cf476004` (main with RCC P2-044 merged; it contains `1c4b32c` P2-041c, `0198d6f`, and `2933d60`). The branch was first cut from `2933d60` and then rebased onto `0198d6f`, then `1c4b32c`, then `adac5e0`.
- P2-042b commits after the rebase:
  - `ac64008ef10dae2629a72670f679b25ff426538a` adds the event payload contract test
  - `4d4355c5148478ee3c7ec04689361a75c21242b9` is the first handoff (superseded by this file)
  - `8886570c3610d780fa1edb6ec78d663b9b268f75` fixes sessionId so it is null, never `''`
- Tip: the last handoff commit on the branch (see `git log -1`). P2-042d is in `TASK-P2-042d.md` on the same branch.

No policy change. No contract file edited. Live demo untouched. userOakRcc unchanged; no exception_operator in Oak seed. RG-016 open. SEC-004 open. G1 unchanged.

## Event payloads vs schemas

| Event (`outbox_event.event_type`) | Schema | Emitter | Result |
|---|---|---|---|
| `session.closed` | `events/session-closed.payload.schema.json` | `sessionService.closeSession` | **Matched.** All 18 required keys are present. No extra keys. Consts and formats are valid. The key set equals the fixture's. |
| `session.reopened` | `events/session-reopened.payload.schema.json` (P2-041c changed only its description) | `sessionService.reopenSession` | **Matched.** All 16 keys. Consts are valid. |
| `exception.secondary_approved` | `events/exception-secondary-approved.payload.schema.json` | `exceptionsService.approveExceptionSecondary` | **Matched.** All 18 keys. The enums and consts are valid. After P2-042d, `proposedResolution`, `evidenceRevision` (server-owned, e.g. `r1:evidence:none`), `proposalDigest`, and `proposerUserId` come from the stored proposal. They still match the schema. |

All three event names have a schema. I found no drift, so no emitter fix was needed. I checked on sql.js and on PGlite. A temporary mutation (an extra key, a removed required key) made the test fail 6/10. The mutation was reverted.

## sessionId null (scope addition)

`exceptionsService` returned `sessionId: ''` for a case with no session in three places: the DTO (`toCaseDto`) and the resolve and secondary-approval paths. Those paths feed the event payload, `outbox_event.session_id`, and `audit_event.session_id`. A new `sessionIdOrNull` now returns null for NULL and also maps any legacy `''` to null. With `''`, the outbox and audit `session_id` insert would also have failed on the Postgres UUID column. Storage semantics are unchanged: create still requires a session (contract and P2-041c), and `''` cannot be stored at all (FK on sql.js, UUID on PG).

The test inserts a session-less case directly, then checks:
- GET detail and every list item return `sessionId === null`, and each passes the P2-041c OpenAPI `ExceptionCase` schema. The same object with `''` is rejected.
- A secondary approval on that case writes `payload.sessionId = null`, `outbox_event.session_id = NULL`, and `audit_event.session_id = NULL`.
- Resolve still returns 422 (retain stays blocked).

Before the fix, the test fails 2/12.

The reopened `Session` response (status `reopened`) is also validated against the P2-041c `Session` schema.

## Tests (worktree root)

| Command | Result |
|---|---|
| `cd services/cloud-api && node --import tsx --test test/event-payloads-p2-042b.test.ts` | 12 tests, 2 suites (sql.js, PGlite), 12 pass, 0 fail |
| `cd services/cloud-api && npm test` | 248 tests, 61 suites, 248 pass, 0 fail (whole branch: P2-042b and P2-042d) |
| `cd services/cloud-api && npx tsc -p tsconfig.json --noEmit` | exit 0 |
| `cd packages/contracts && npm test` | passed=47 failed=0 |

Outputs are in `evidence/test-runs/2026-10-09-p2-042bd/`. The earlier `2026-10-09-p2-042b-event-payloads/` run predates the sessionId fix and P2-042d.

## Architect follow-ups

1. **The outbox does not persist the full envelope.** `schemaVersion`, `occurredAt`, `source`, `actorId`, and `correlationId` are not stored. The test fills them only to check the persisted columns. This affects every outbox event. A decision is needed: assemble the envelope in a publisher, or add outbox columns.
2. **`exception.secondary_approved.sessionId` is required `format: uuid`.** For a session-less case Backend now emits `null`, which the event schema rejects. The P2-041c fix made `ExceptionCase.sessionId` nullable but not this event field, and `exception.resolved` has the same issue. A session-less case cannot be created through the API today, so this is latent. Architect should make the field nullable to match P2-041c, or say otherwise.
3. **`proposalDigest` / `evidenceRevision` format.** These are now server-owned (P2-042d). Consider pinning the patterns (`r<n>:evidence:none`, hex digest).

## RCC real-API check on `adac5e0` (RCC P2-044 merged)

`npx vitest run realapi --root apps/rcc --reporter=verbose` gives 6 tests: 4 pass, 2 fail (`evidence/test-runs/2026-10-09-p2-042bd/rcc-realapi.txt`). The full RCC suite, `cd apps/rcc && npx vitest run`, gives 16 files and 112 tests: 110 pass, 2 fail (the same two). The cloud-api exports that test imports are unchanged (`buildApp`, `openCloudDb`, `seedSyntheticFixture`, `IDS`).

Both failures come from the P2-042d B1 server change (Security obs a/b/c). They are not test-only assertions: the request body is built by RCC product code. `apps/rcc/src/lib/secondaryApproval.ts` `planSecondaryApproval` sends `{expectedVersion, proposedResolution, evidenceRevision: 'evidence:none', evidenceIds}`, and `CloudApiClient.approveSecondary` posts it. The server now returns 422 `PROPOSAL_SERVER_OWNED` for that body. **No apps/rcc file was changed.** For RG RCC (product change needed, after Architect contracts it):

1. Add a propose step: `POST /v1/exceptions/{id}/resolution-proposals` `{expectedVersion, proposedResolution}` (exception_operator only).
2. Approve with `{expectedVersion, proposalId}`. Never send `proposedResolution`, `evidenceRevision`, `proposalDigest`, or `proposerUserId`.
3. Read approval state from `GET /v1/exceptions/{id}/secondary-review`.
4. Test expectations:
   - "a changed proposal by another eligible person": the change is now a new proposal by an exception_operator; school_admin cannot propose.
   - "shows NO_ELIGIBLE_REVIEWER" (proposer is the only eligible person) now returns 403 `SELF_APPROVAL_FORBIDDEN` (obs c ordering).
   - Approver = case creator or owner is also 403.
   - Server codes to explain: `PROPOSAL_SERVER_OWNED`, `EVIDENCE_REVISION_SERVER_OWNED`, `PROPOSAL_SUPERSEDED`, `SECONDARY_APPROVAL_STALE`, `RESOLVER_IS_APPROVER`.

Close/reopen, VERSION_REQUIRED, reconciliation-at-close, disassociation, and harness tests pass unchanged.

Re-run on `adac5e0`: cloud-api `npm test` 248/248 (61 suites); `tsc --noEmit` exit 0; contracts 47/47.
