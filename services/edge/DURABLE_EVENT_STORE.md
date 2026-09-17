# Edge durable event store — design note (DRAFT)

**Status:** draft + **W1-007 implemented slice** (journal/forwarder/Fastify) · **Path:** SIMULATED development only  
**Owner:** RG Edge · **Date:** 2026-09-17 (America/Chicago)  
**Branch intent:** docs only under `services/edge` — **no implementation in this change**  
**Does not modify:** `packages/contracts`, `packages/domain`, cloud-api schemas

## Problem

W1-003 ships `InMemoryEventLog` (`services/edge/src/event-log.ts`): persist-before-ack **within one process**. A crash, restart, or deploy loses accepted observations and signal command phases. Specs/06 require: persist accepted events before acknowledging; bound queues and disk; on unsafe capacity, stop accepting critical transitions and surface health.

## Nonnegotiables (carry forward)

- Plate / RFID / LPR evidence is **not** driver authorization.
- Signal lifecycle stays **requested → acknowledged → observed** (or unverified/failed); never infer physical light from a successful write.
- Stale `controllerEpoch` and expired commands must not actuate (INV-09 / INV-10); consume Backend `@rideguard/domain` guards — do not fork transitions.
- Timeouts never auto-green. Reconnect discards expired commands.
- Label SIMULATED until bench/field gates; live actuation stays off without commissioning.

## Current vs target

| Layer | Today (W1-003) | Target (post W1-001) |
|-------|----------------|----------------------|
| Observation log | In-memory array + monotonic `logSequence` | Append-only durable journal + optional Postgres rows |
| Ack semantics | Persist in RAM then ack adapter | `fsync`/commit durable record **then** ack |
| Signal commands | Simulator phases in adapters | Same phases persisted with epoch + idempotency key |
| Outbox to cloud | None | Durable outbox; Backend/cloud consume idempotently |
| Capacity | Unbounded memory | Soft/hard disk and queue bounds + inhibit |

## Proposed store shape (local edge)

**Primary recommendation:** SQLite (or embedded Postgres later) for the pilot edge host, plus an append-only file journal as the crash-safety spine.

### 1. Append-only journal (source of truth for recovery)

- Path under school-local data dir (env `EDGE_DATA_DIR`), e.g. `events/journal.ndjson` or length-prefixed binary.
- One record per accepted observation, duplicate marker, signal command phase change, health inhibit event.
- Fields (conceptual — **not** a new shared contract yet): `logSequence`, `eventId` (uuid), `persistedAt` (UTC), `schoolId`/`sessionId`, payload type, payload hash, `controllerEpoch` when applicable.
- Write path: serialize → append → `fsync` (or equivalent) → update in-process checkpoint → **then** ack upstream adapter / return success to local API.
- Rotation: size/time based; never delete un-checkpointed segments.

### 2. Relational mirror (query + outbox)

- Prefer **edge Postgres** when available (ADR-003); until Docker/`psql` land (L01), **SQLite** is an acceptable SIMULATED/dev stand-in behind the same repository interface.
- Tables (names illustrative; Backend owns formal migrations when shared): `observation_log`, `signal_command`, `outbox`, `checkpoint`.
- Idempotency: unique on `(deviceId, deviceSequence)` and on signal `idempotencyKey` / `commandId`.
- Outbox rows published only after local commit; consumers use event id + sequence checkpoints (specs/02).

### 3. Repository interface (owned by Edge)

Keep a small port in `services/edge` (not in `packages/domain`):

- `appendObservation(obs) → LoggedObservation`
- `appendSignalPhase(commandId, phase, meta)`
- `getCheckpoint() / setCheckpoint()`
- `listSince(sequence)` for RCC/local replay later
- `diskPressure(): { ok, usedBytes, limitBytes, inhibitCritical }`

`InMemoryEventLog` remains the default for unit tests; durable impl behind the same port.

## Capacity and inhibit

- Config: `EDGE_JOURNAL_MAX_BYTES`, `EDGE_QUEUE_MAX_PENDING`.
- When free disk below threshold or journal over max: set health `criticalStorage`, **refuse** new critical transitions (visit accept / signal dispatch); still allow read health and manual hold paths as designed with Backend.
- Surface inhibit on existing health summary; never silently drop.

## Restart / reconnect / clock

- On boot: replay journal from last checkpoint; rebuild in-memory indexes; **do not** replay expired signal commands to actuators.
- Device reconnect: resume from last acked `deviceSequence` per device; duplicates stay duplicate-safe.
- Device clock is advisory; ordering uses edge `receivedAt` + `logSequence` (specs/02).
- If trusted time cannot be established, refuse time-sensitive QR validation (Enhanced) — coordinate with Backend/Security; out of scope for this note’s implementation.

## Dependency on Backend W1-001

| Need from Backend | Why |
|-------------------|-----|
| Stable ingest/guards for observations & signal commands | Edge persists then applies domain transitions; no forked rules |
| Session / school identity on local API | Journal rows must be scoped |
| Outbox/event envelope conventions already in contracts | Edge emits; cloud consumes — Edge must not invent competing schemas |

Until W1-001 lands: this note only; keep `InMemoryEventLog`.

## Explicit non-goals (this draft)

- No Nest host, no RCC WebSocket/SSE, no live hardware drivers.
- No edits to OpenAPI / event JSON Schema (Architect).
- No database migration files under `database/` (Backend).
- No claim of bench/field durability until crash-recovery tests exist.

## Suggested verification when implemented

1. Kill process mid-write → no ack without journal record; restart recovers accepted set.
2. Duplicate `(deviceId, deviceSequence)` after restart → still duplicate-safe.
3. Stale epoch / expired command after restart → still rejected via domain guards.
4. Fill disk to inhibit threshold → critical accept blocked; health shows reason.
5. Label evidence **simulated** until run on named hardware + controls review.

## Open questions for Coordinator / Architect / Backend

1. Confirm SQLite-as-dev vs wait for edge Postgres (L01) before first durable impl.
2. Whether observation ingest schema stays command-as-today or gains an edge-local envelope field set (Architect lease if contract change needed).
3. Shared vs edge-only migration ownership for edge tables (default: Backend serializes migrations; Edge proposes DDL in handoff).

## Readiness

**Simulated (partial)** — W1-007 landed DurableEventLog NDJSON + ObservationForwarder + Fastify host. Not bench-tested, not field-tested, not approved. SQLite mirror / signal-phase journal / RCC still open.
