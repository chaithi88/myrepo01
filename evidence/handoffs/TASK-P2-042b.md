# TASK-P2-042b — emitted event payloads vs P2-041 contract schemas (Backend)

- Branch: `task/P2-042b-event-payloads` (local only, not pushed, not merged)
- Worktree: `/workspace/rideguard-wt-backend-p2042b` (node_modules symlinked from `/workspace/rideguard`, excluded via `.git/info/exclude`)
- Parent: `2933d6045751cfd65c15953a53d61bafd03f2881` (main, P2-042 merged)
- Impl: `76d5dbacb345dec99a08dc936f0193882b66478b` (test + test-run evidence only)
- Tip: this handoff commit (see `git log -1`)

No policy change. No emitter change. No contract schema edit. Live demo untouched (no restart, no migration, no seed). userOakRcc unchanged; no exception_operator in Oak seed. RG-016 open. SEC-004 open. G1 unchanged.

## Schemas and emitters checked

| Event type (outbox `event_type`) | Contract payload schema | Fixture | Emitter |
|---|---|---|---|
| `session.closed` | `packages/contracts/events/session-closed.payload.schema.json` | `fixtures/events/session-closed.event.json` | `services/cloud-api/src/services/sessionService.ts` `closeSession` → `insertSessionOutbox` |
| `session.reopened` | `packages/contracts/events/session-reopened.payload.schema.json` | `fixtures/events/session-reopened.event.json` | `sessionService.ts` `reopenSession` → `insertSessionOutbox` |
| `exception.secondary_approved` | `packages/contracts/events/exception-secondary-approved.payload.schema.json` | `fixtures/events/exception-secondary-approved.event.json` | `exceptionsService.ts` `approveExceptionSecondary` → `insertOutbox` |

All three event names exist in the contract (README + fixtures `type`), and all three have a payload schema (draft 2020-12, `additionalProperties: false`). Envelope: `events/event-envelope.schema.json`.

## Per-event result

| Event | Result |
|---|---|
| `session.closed` | **Matched.** All 18 required keys present, no extra keys, consts (`actorRole=school_admin`, `delegatedRccClose=false`, `immutable=true`, `clearsHolds/resolvesCases/marksCollected/writesSignalState=false`) and uuid/date-time formats valid. Key set equals the fixture's. |
| `session.reopened` | **Matched.** All 16 required keys, no extras, consts valid, `closureReportUnchanged=true`. Key set equals the fixture's. |
| `exception.secondary_approved` | **Matched.** All 18 required keys, no extras; `exceptionType` and `proposedResolution` within the enums; `reviewerRole` enum; `authorizesResolution=false`, `c3Action=unsupported`, `breakGlass=false`. Key set equals the fixture's. |

No drift, so no payload fix was needed. Verified on sql.js and on PGlite (JSONB payload column).

Drift detection was proven by temporary mutation (not committed): adding `custodyNarrative` to `session.closed`, removing `closureReportUnchanged` from `session.reopened`, and adding `reviewerName` to `exception.secondary_approved` made the new test fail 6/10 with `must NOT have additional properties` / `must have required property 'closureReportUnchanged'`. The source files were restored byte-for-byte afterwards.

## Test

`services/cloud-api/test/event-payloads-p2-042b.test.ts`, run once per driver (sql.js in-memory and PGlite in-memory):
- Test-local synthetic identities: `…4b201` school_admin (session create/start/close/reopen), `…4b202` exception_operator proposer/owner, `…4b203` a different exception_operator reviewer. Nothing added to the seed.
- Real routes: `POST /v1/sessions`, `/start`, `/close`, `/reopen`, `POST /v1/exceptions`, `POST /v1/exceptions/{id}/secondary-approvals` (201).
- Validates each stored outbox payload with ajv `Ajv2020` + `ajv-formats` (the same transitive deps `packages/contracts/scripts/validate-schemas.mjs` uses, via fastify; no new dependency). Also asserts the payload key set equals the contract fixture's, `event_type` equals the fixture `type`, and builds an envelope from the outbox columns and validates it against `event-envelope.schema.json`.
- Strictness check: extra key, missing key, wrong const, and empty `sessionId` are rejected by the validators.

## Commands and counts (worktree root `/workspace/rideguard-wt-backend-p2042b`)

| Command | Result |
|---|---|
| `cd services/cloud-api && node --import tsx --test test/event-payloads-p2-042b.test.ts` | 10 tests, 2 suites, 10 pass, 0 fail |
| `cd services/cloud-api && npm test` | 194 tests, 48 suites, 194 pass, 0 fail (P2-042 baseline 184 + 10 new) |
| `cd services/cloud-api && npx tsc -p tsconfig.json --noEmit` | exit 0 |
| `cd packages/contracts && npm test` | passed=31 failed=0 |
| packages/domain | not touched; not rebuilt |

Outputs: `evidence/test-runs/2026-10-09-p2-042b-event-payloads/`.

## Architect follow-ups (no change made; Architect owns the contract)

1. **Outbox does not persist the full envelope.** `outbox_event` stores `event_id, tenant_id, school_id, session_id, aggregate_id, aggregate_version, event_type, payload, recorded_at`. The envelope also requires `schemaVersion`, `occurredAt`, `source`, `actorId`, `correlationId`, and none of those are stored. No code in cloud-api assembles the envelope today. The test fills them (`schemaVersion=1`, `source=cloud`, `occurredAt`/`actorId` from the payload's `closedAt|reopenedAt|approvedAt` and `actorId|reviewerUserId`, `correlationId=eventId`) only to prove that the persisted columns fit the envelope. This applies to every outbox event, not only these three. Architect and Backend need to decide whether a publisher assembles the envelope or the outbox gains columns (a schema change, so it is out of scope here).
2. **`exception.secondary_approved.sessionId` is `format: uuid` and required**, but `approveExceptionSecondary` falls back to `''` when `exception_case.session_id` is NULL (the column is nullable). This can't happen through the API, because `POST /v1/exceptions` requires a session (`assertSession`), so it is not drift today. If session-less cases are ever allowed, the payload would break the schema, and the PG outbox `session_id UUID` insert would fail. The same fallback exists in `exception.resolved`. Architect should decide whether to use the sentinel session id from the README or to make the field optional.
3. **`proposalDigest` form.** The emitter sends a bare sha256 hex digest. The fixture shows `sha256:<…>`. The schema only requires `minLength: 1`, so this is valid. Architect may want to pin a pattern.
