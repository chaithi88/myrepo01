# RideGuard contracts

Expanded from `docs/source-package/contracts/` during M0.

| Artifact | Status |
|----------|--------|
| `events/event-envelope.schema.json` | Envelope (from package) |
| `events/*.payload.schema.json` | Concrete payloads (M0 draft) |
| `commands/signal-command.schema.json` | Envelope (from package) |
| `commands/observation.schema.json` | Observation ingest (M0 draft) |
| `openapi/openapi.yaml` | `/v1` skeleton (M0 draft) |

**Not authorized for runtime hardware control.** Signal command schemas are internal edge/controller contracts. Architect owns schema evolution; consumers must pass contract tests before relying on fields.

Forbidden fields: `bayId`, `pickupBay`, `bayAssignment` (PRD-004).
