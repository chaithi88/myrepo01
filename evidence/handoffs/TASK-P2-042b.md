# TASK-P2-042b: emitted event payloads vs P2-041 contract schemas, plus sessionId null (Backend)

- Branch: `task/P2-042bd-events-and-b1-a2-fixes` (renamed from `task/P2-042b-event-payloads`; shared with P2-042d). Local only, not pushed, not merged.
- Worktree: `/workspace/rideguard-wt-backend-p2042b` (node_modules symlinked from `/workspace/rideguard`, excluded via `.git/info/exclude`)
- Parent: `1c4b32caecb689bf73a1226001d432dc50e0b74c` (main with the P2-041c contract freezes; it contains `0198d6f` and `2933d60`). The branch was first cut from `2933d60` and then rebased twice: onto `0198d6f`, then onto `1c4b32c`.
- P2-042b commits after the rebase:
  - `0fe0c4f849fcad7f8119e7f9245640458ff51f94` adds the event payload contract test
  - `f00e15a8303ca23198877677a2603f40d39ac26c` is the first handoff (superseded by this file)
  - `c623e5a17a4b93d5416a68d84c062711a9ce2f8b` fixes sessionId so it is null, never `''`
- Tip: the handoff commit that adds this file (see `git log -1`). P2-042d is in `TASK-P2-042d.md` on the same branch.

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
