# @rideguard/edge

**SIMULATED** local edge host for W1-003 / W1-007 / W1-014 (durable ingest + signal journal).

- Device registry for SimulatedRfidAdapter, SimulatedLprAdapter, SimulatedLoopAdapter, SimulatedSignalController
- **DurableEventLog**: append-only NDJSON journal under `EDGE_DATA_DIR` (default `services/edge/data/`) with fsync best-effort persist-before-ack; in-memory index reloaded on boot
- `InMemoryEventLog` remains available behind the same `EventLogPort` for unit tests
- Disk/queue bounds + `diskPressure()` / inhibit critical accepts
- **ObservationForwarder** → cloud-api `POST /v1/observations` and `/v1/observations/batch` (Idempotency-Key, **signed synthetic Bearer**, X-School-Id, X-Session-Id; body sessionId also sent)
- **SignalDispatcher** + durable `signal_phase` journal records (requested → acknowledged → observed / unverified / failed / rejected); live actuation DISABLED
- **Fastify** HTTP host: `GET /health` (actuationEnabled:false), `POST /v1/local/observations`, `POST /v1/local/signals/dispatch`, `POST /v1/local/signals/feedback`
- Scenario runner for two-lane synthetic arrival/exit fixtures

No RCC streams. No live hardware. Soft dep on M0/M1 contracts only.

## Design notes

- [Durable event store (DRAFT)](./DURABLE_EVENT_STORE.md) — W1-007 implements the first journal + forwarder + Fastify slice (journal + in-memory index; SQLite mirror deferred).

## Auth (TASK-P2-019d — LOCAL DEMO ONLY)

cloud-api default `AUTH_MODE=signed-synthetic` rejects raw `Authorization: Bearer <app_user.id>` (`UNSIGNED_TOKEN_REJECTED`).

`loadEdgeConfig` therefore:

1. Reads `EDGE_ACTOR_ID` (default Oakridge RCC seed `userOakRcc`) as JWT `sub`
2. If `EDGE_BEARER_TOKEN` is set **and** looks like a compact JWT (3 dot-separated segments), uses it
3. Else mints via `resolveLocalSyntheticBearer` / `mintSyntheticToken` from `@rideguard/api-client`

**Never** sends a raw UUID as Authorization Bearer by default. Align `SYNTHETIC_AUTH_HMAC_SECRET` / `SYNTHETIC_AUTH_AUD` / `SYNTHETIC_AUTH_TTL_SEC` with cloud-api (insecure local defaults match when unset).

**Not OIDC. Not a production IdP.** Do **not** set `AUTH_MODE=legacy-user-id` except emergency local debug — prefer mint. Does **not** close SEC-004. No G1.

```bash
# Optional CLI pre-mint (paste into EDGE_BEARER_TOKEN):
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333301
```

## Env

| Variable | Default |
|----------|---------|
| `EDGE_DATA_DIR` | `services/edge/data` |
| `EDGE_JOURNAL_MAX_BYTES` | `10485760` |
| `EDGE_QUEUE_MAX_PENDING` | `1000` |
| `CLOUD_API_BASE_URL` | `http://127.0.0.1:4000` |
| `EDGE_SCHOOL_ID` | Oakridge synthetic seed |
| `EDGE_SESSION_ID` | _(empty — forwarder disabled until set)_ |
| `EDGE_ACTOR_ID` | Oakridge RCC synthetic user (`sub` for mint) |
| `EDGE_BEARER_TOKEN` | _(optional pre-minted JWT; raw UUID → auto-mint)_ |
| `SYNTHETIC_AUTH_HMAC_SECRET` | insecure local default (must match cloud-api) |
| `SYNTHETIC_AUTH_AUD` | `rideguard-local` |
| `SYNTHETIC_AUTH_TTL_SEC` | `86400` |
| `EDGE_HOST` / `EDGE_PORT` | `127.0.0.1` / `4100` |
| `SIGNAL_ACTUATION_ENABLED` | `false` (ignored for enablement — always disabled in W1) |

## Run

```bash
npm run build -w @rideguard/api-client
npm run build -w @rideguard/edge
npm start -w @rideguard/edge
npm run test -w @rideguard/edge
npm run smoke:signed-token -w @rideguard/edge
```

## Node fsync limits

`DurableEventLog` appends a line then `fsync`s the file descriptor. This is **best-effort** in Node: OS/device write caches may still lose the last record on sudden power loss; a crash mid-write can leave a partial trailing line (skipped on reload). Not bench-tested; label remains **SIMULATED**.

## Product boundaries

- Plate/tag ≠ authorization
- Acknowledged ≠ observed (signals stay simulated as W1-003)
- Timeouts never auto-green; stale/expired commands are not auto-actuated on restart (signal phases are not replayed to actuators in this slice)
