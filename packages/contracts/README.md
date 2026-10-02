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
| `events/visit-created.payload.schema.json` | Concrete payload (M0) |
| `commands/observation.schema.json` | Envelope/command schema |
| `commands/signal-command.schema.json` | Envelope/command schema |
| `openapi/openapi.yaml` | `/v1` + Parent surfaces + pickup-plan cancel (P2-029) + Exceptions/audit/memberships (P2-031a) + Enhanced reserve/commit (P2-004 additive) |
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
