# @rideguard/cloud-api

Local **M1** cloud API with real persistence for tenant/school/roster, dismissal sessions, vehicle visits, student dismissals, and batches.

**Not production-ready.** Synthetic data only. Docker/Postgres are absent on the agent box; this service uses **sql.js (SQLite)** adapted from `database/schema.sql`.

## Stack

- Node 20+, TypeScript, **Fastify** (NestJS deferred per ADR-002 until dependency inventory)
- Persistence: **sql.js** SQLite file (no native build toolchain required)
- Domain transitions: `@rideguard/domain` (optimistic versioning + guards)
- Auth (local): `Authorization: Bearer <app_user_id>` + required `X-School-Id`
- Mutations require `Idempotency-Key`

## Postgres migration path (L01 / ADR-003)

1. Keep `database/schema.sql` + `database/migrations/` as the **authoritative** PostgreSQL DDL.
2. Local SQLite dialect lives in `database/sqlite/schema.sqlite.sql` (UUID→TEXT, timestamptz→TEXT, arrays/jsonb→TEXT JSON).
3. When Docker/Postgres is available: point `CLOUD_DATABASE_URL` at Postgres, replace `src/db/client.ts` with a `pg` pool, and run `database/migrations/0001_m0_core.sql`.
4. Service interfaces stay DB-agnostic enough to swap the client.
5. Re-run concurrency/RLS suites against live Postgres — deferred under L01 (do not fabricate).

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
| `CLOUD_SQLITE_PATH` | `services/cloud-api/data/rideguard-local.sqlite` |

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
- True multi-connection Postgres race evidence deferred (L01)
