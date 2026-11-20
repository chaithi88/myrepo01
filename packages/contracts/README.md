# RideGuard contracts

Expanded from `docs/source-package/contracts/` during M0; Parent/guardian surfaces added in P2 (TASK-P2-000).

| Artifact | Status |
|----------|--------|
| `events/authorization-revoked.payload.schema.json` | Concrete payload (M0) |
| `events/batch-exit-authorized.payload.schema.json` | Concrete payload (M0) |
| `events/delegation-created.payload.schema.json` | Parent payload (P2 draft) |
| `events/delegation-revoked.payload.schema.json` | Parent payload (P2 draft) |
| `events/event-envelope.schema.json` | Envelope (from package) |
| `events/guardian-linked.payload.schema.json` | Parent payload (P2 draft) |
| `events/handoff-committed.payload.schema.json` | Concrete payload (M0) |
| `events/invitation-approved.payload.schema.json` | Parent payload (P2 draft; school approve) |
| `events/invitation-denied.payload.schema.json` | Parent payload (P2 draft; school deny) |
| `events/invitation-created.payload.schema.json` | Parent payload (P2 draft) |
| `events/staging-requested.payload.schema.json` | Concrete payload (M0) |
| `events/pickup-plan-change-cancelled.payload.schema.json` | Parent payload (P2-029; pending change cancel) |
| `events/exception-created.payload.schema.json` | Exception payload (P2-031a; case opened) |
| `events/exception-resolved.payload.schema.json` | Exception payload (P2-031a; exception_operator resolve) |
| `events/session-closed.payload.schema.json` | Session payload (P2-041; school_admin close) |
| `events/session-reopened.payload.schema.json` | Session payload (P2-041; school_admin reopen) |
| `events/exception-secondary-approved.payload.schema.json` | Exception payload (P2-041; secondary approval, does not authorize resolve) |
| `events/visit-created.payload.schema.json` | Concrete payload (M0) |
| `commands/observation.schema.json` | Envelope/command schema |
| `commands/signal-command.schema.json` | Envelope/command schema |
| `openapi/openapi.yaml` | `/v1` + Parent surfaces + pickup-plan cancel (P2-029) + Exceptions/audit/memberships (P2-031a) + session close/reopen and secondary approval (P2-041) + B1 proposals and secondary-review read (P2-041d) + Enhanced reserve/commit (P2-004 additive) |
| `fixtures/events/*` | Synthetic fixtures for schema validation |
| `scripts/validate-schemas.mjs` | Offline ajv (draft 2020-12) validation — no network |

**Not authorized for runtime hardware control.** Signal command schemas are internal edge/controller contracts. Architect owns schema evolution; consumers must pass contract tests before relying on fields.

Forbidden fields: `bayId`, `pickupBay`, `bayAssignment` (PRD-004).

## Parent / management events

Dismissal-session operational events use a real `sessionId`. Parent linking/delegation management events may use the sentinel session id `00000000-0000-4000-8000-000000000000` in the shared envelope until a future envelope revision makes `sessionId` optional for non-session aggregates.

## Validation

```bash
node packages/contracts/scripts/validate-schemas.mjs
# or:
npm test -w @rideguard/contracts
```

Local auth label: OpenAPI bearer scheme is **synthetic** `app_user.id` (SEC-003) — not production OIDC.

## Invitation lifecycle note (aligned with Backend P2-002 provisional)

School-admin **approve** / **deny** are the authoritative invitation decisions (`POST /v1/invitations/{id}/approve|deny`).
Event payloads use `invitation.approved` and `invitation.denied`. The earlier draft `invitation.accepted` (guardian-centric accept) was removed to match provisional Backend routes.
After approve, `guardian.linked` remains the relationship-active signal.

## Pickup-plan change cancel (P2-029)

Cancel is **pending review only** (`pending_school_review` → `cancelled`). It does not revert an applied or approved live plan. See `docs/architecture/PICKUP_PLAN_CHANGE_SEMANTICS.md`.

`POST /v1/pickup-plan-change-requests/{id}/cancel` requires `expectedVersion` and `Idempotency-Key`. Guardian (own request + `request_plan_change`) or `school_admin`. `rcc_operator` may read the school queue (`GET /v1/pickup-plan-change-requests`) but cannot cancel. Event type: `pickup-plan-change.cancelled`.

## Exceptions / Admin (P2-031a)

School-scoped ExceptionCase routes are specified in `docs/architecture/EXCEPTIONS_CONTRACTS.md`.

- `GET/POST /v1/exceptions`, `GET /v1/exceptions/{id}`, `POST /v1/exceptions/{id}/resolve`
- `GET /v1/audit-events`
- `POST /v1/memberships` (`school_admin` only)

Resolve is **`exception_operator` only**. `rcc_operator` may list and create cases but cannot resolve or assign roles. Events: `exception.created`, `exception.resolved`. No bay fields. Resolve does not write signal state.

## RG-016 close and resolutions (P2-041)

See `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md`. RG-016 is not closed.

- `POST /v1/sessions/{sessionId}/close` and `/reopen` — `school_admin` only. Delegated RCC close disabled.
- `POST /v1/exceptions/{exceptionId}/resolution-proposals` (P2-041d) — `exception_operator` only. Stores the server-owned proposal, revision, and evidence revision.
- `POST /v1/exceptions/{exceptionId}/secondary-approvals` — `{expectedVersion, proposalId}`; a different current `exception_operator` or `school_admin` who is not the proposer, case creator, or owner. Does not enable `custody_restriction` or `staff_disagreement`.
- `GET /v1/exceptions/{exceptionId}/secondary-review` (P2-041d) — read-only proposal and approval state.
- Resolve stays `exception_operator` only. Five C3 actions are blocked (`correct_misread_plate`, `reconcile_duplicate_visit`, `retain_missing_student`, `reject_invalid_delegation`, `reschedule_pickup_method`); only `disassociate_false_observation` is executable.
- Events: `session.closed`, `session.reopened`, `exception.secondary_approved`. Exception event `sessionId` is uuid or null (P2-041d). Known gap: the outbox does not store the full envelope.

## Driver verification client guidance (P2-120g; Security C4/C6)

For `POST /v1/visits/{visitId}/driver-verifications`, clients should **omit
`authorizationRevision`** rather than send `null` or a guessed default (`?? 1`,
0, etc.). If deliberately sending a revision, send the actual observed integer
from the authorization context; a mismatch retains 409 `STALE_AUTHORIZATION`.
Explicit `null` is **422 `VALIDATION`**, not omission, under the P2-120f contract.
No coercion: strings, booleans, arrays, non-integers and out-of-int32 values also
remain 422. Do not substitute an invented revision for a missing QR result.

**Rollout:** the optional-field contract is ahead of the server at `7142e4f3`:
omission still returns 400 `INVALID_VERIFICATION` until Backend implements AR-1/2/3.
Deploy the server before switching clients to omit; current genuine observed
revision input remains supported. Changing requiredness is **OPEN for Chandra**.
This guidance is not approval to change Teacher code in the Architect task.
See ADR-013 **INV-AR-TERMINAL**, and
`docs/architecture/P2-120g_REVISION_INVARIANT_AU3.md` for the Security conditions.

AU-3 audit_event design (not outbox events): `audit/audit-events.p2-120g.json`.
These eight events are ahead of Backend; the six P2-120f
AU-1/AU-2 events (including invitation expiry) must not be emitted a second time.
