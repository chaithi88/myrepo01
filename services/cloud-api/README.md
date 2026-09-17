# @rideguard/cloud-api

Local **M1** cloud API with real persistence for tenant/school/roster, dismissal sessions, vehicle visits, student dismissals, and batches.

**Not production-ready.** Synthetic data only.

## Stack

- Node 20+, TypeScript, **Fastify** (NestJS deferred per ADR-002 until dependency inventory)
- Persistence via **`DbClient`** adapters (W1-022):
  - **sql.js** (default demo) — `database/sqlite/schema.sqlite.sql`
  - **PGlite** (preferred in-workspace Postgres-compatible) — applies `database/schema.sql` + migrations via DevOps sql-prep patterns
  - **pg** Pool (optional TCP) — when `CLOUD_DATABASE_URL=postgresql://...` is reachable
- Domain transitions: `@rideguard/domain` (optimistic versioning + guards)
- Auth (local): `Authorization: Bearer <app_user_id>` + required `X-School-Id`
- Mutations require `Idempotency-Key`

## Database driver selection

| Variable | Values | Notes |
|----------|--------|-------|
| `CLOUD_DB_DRIVER` | `sqljs` (default) \| `pglite` \| `pg` | Explicit driver |
| `CLOUD_DATABASE_URL` | `postgresql://...` or `pglite://rideguard_cloud` | Infers `pg` / `pglite` when driver unset |
| `CLOUD_SQLITE_PATH` | file path | sql.js only |

```bash
# Demo (default)
npm start -w @rideguard/cloud-api

# PGlite against infra data dir (run infra migrate first)
cd infra/pglite && npm run verify
CLOUD_DB_DRIVER=pglite npm start -w @rideguard/cloud-api

# TCP Postgres (Docker/GHA) — schema via ./infra/scripts/postgres-migrate-tcp.sh
CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@localhost:5432/rideguard_cloud \
  npm start -w @rideguard/cloud-api
```

### What PGlite proves vs TCP Postgres

| Capability | PGlite | TCP Postgres (`pg`) |
|------------|--------|---------------------|
| Authoritative `database/schema.sql` dialect | Yes | Yes |
| Seed / INV-01 / version CAS / school scope | Yes (see `test/pglite-store-w1-022.test.ts`) | Yes |
| Single-process parallel await races | Yes (serialized on one connection) | Yes |
| Multi-connection races / `FOR UPDATE` | **Not proven** | Required |
| Stock Nest/`pg` TCP URL | No (in-process only) | Yes |

sql.js remains the default demo adapter.

## Seed fixture (two schools)

See `src/db/ids.ts` — Oakridge + Pinecrest synthetic IDs only.

```bash
npm run seed -w @rideguard/cloud-api
```

## Run

```bash
npm install
npm run build -w @rideguard/domain
npm start -w @rideguard/cloud-api
# http://127.0.0.1:4000
```

| Variable | Default |
|----------|---------|
| `PORT` | `4000` |
| `HOST` | `127.0.0.1` |
| `CLOUD_DB_DRIVER` | `sqljs` |
| `CLOUD_SQLITE_PATH` | `services/cloud-api/data/rideguard-local.sqlite` |
| `CLOUD_DATABASE_URL` | (unset; use for `pg` / `pglite://` infer) |

## Tests

```bash
npm test -w @rideguard/domain
npm test -w @rideguard/cloud-api
# or from root: npm test
```

Covers success, denial, duplicate idempotency, stale version, cross-school scope, Enhanced driver-verification denial, bay forbidden (PRD-004).


**W1-012 (RCC API gaps):** hold/retain + batch list + poll snapshot.

**W1-017 (live freshness):** SSE `GET /v1/sessions/:sessionId/events` + explicit freshness fields on snapshot.

| Method | Path | Notes |
|--------|------|-------|
| GET | `/v1/batches?sessionId=` | School-scoped batch list for session refresh |
| POST | `/v1/batches/:batchId/hold` | Domain `hold` → `held`; `expectedVersion` + optional `reason`; Idempotency-Key |
| POST | `/v1/dismissals/:dismissalId/hold` | Domain `hold` → `held`; optional `reason` |
| POST | `/v1/dismissals/:dismissalId/retain` | Domain `dismiss_other` → `dismissed_other_method`; requires `reason`, `responsibleStaffId`, `safeDisposition` (never marks collected) |
| GET | `/v1/sessions/:sessionId/snapshot` | Poll aggregate + freshness: `{session,visits,batches,dismissals,etag,generatedAt,serverTime,recommendedStaleAfterMs}`; `If-None-Match` → 304 |
| GET | `/v1/sessions/:sessionId/events` | **SSE** (`text/event-stream`). Auth: Bearer + `X-School-Id`. Events: `hello`, `snapshot` (full aggregate + freshness), `ping` (heartbeat). Query: `heartbeatMs` (default 15000), `pollMs` (default 2000), optional `maxDurationMs` (closes stream; useful for tests). Emits new `snapshot` when etag changes. |

**W1-006:** Edge-shaped `POST /v1/observations` (+ `/batch`), fixture replay helper, `POST /v1/visits/:visitId/driver-verifications` (Enhanced write). Edge host must supply `sessionId` in body or `X-Session-Id`. Plate/RFID match creates visits but is **not** driver authorization. RG-011 (delegation/QR consume) not in this slice.


## Freshness contract (RCC / Teacher)

Shared by `GET …/snapshot` and SSE `snapshot` events:

| Field | Meaning |
|-------|---------|
| `generatedAt` | ISO timestamp when the aggregate was computed. Use for stale age: `now - generatedAt`. |
| `serverTime` | ISO server wall clock at emit/response time (equals `generatedAt` on snapshot GET; may differ on `ping`). |
| `recommendedStaleAfterMs` | Client guidance (currently **10000**). Show a stale banner if `Date.now() - Date.parse(generatedAt) > recommendedStaleAfterMs`. |
| `etag` | Opaque fingerprint of session/visits/batches/dismissals versions. Unchanged ⇒ no material change; use with `If-None-Match` on GET. |

SSE event types:

1. **`hello`** — once: `{ sessionId, serverTime, recommendedStaleAfterMs, heartbeatIntervalMs, pollIntervalMs }`
2. **`snapshot`** — initial + whenever etag changes (full poll body + freshness fields)
3. **`ping`** — heartbeat: `{ serverTime, etag, recommendedStaleAfterMs }` so clients detect stalled connections (no ping within ~2× `heartbeatIntervalMs` ⇒ reconnect)

Clients may still poll `GET …/snapshot` if SSE is unavailable.

## Gaps

- No OIDC; bearer is synthetic user id
- Enhanced driver-verification **write** exposed for M1 (`POST /v1/visits/:id/driver-verifications`); RG-011 still deferred
- Delegation/QR consume protocol deferred (RG-011)
- SSE live push available at `GET /v1/sessions/:sessionId/events`; polling snapshot remains supported
- Batch `resume_forming` from `held` not yet exposed as HTTP (domain supports it)
- Signal actuation off; offline edge authority out of scope for this cloud slice
- True multi-connection Postgres / `FOR UPDATE` race evidence still requires TCP Postgres (PGlite single-connection limits; W1-022 documents residual)
