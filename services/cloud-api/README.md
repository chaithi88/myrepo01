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
- Auth (local): **signed synthetic HS256 JWT** (`AUTH_MODE=signed-synthetic` default) + required `X-School-Id` — see below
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


## Synthetic auth tokens (TASK-P2-018 / SEC-003 local hardening)

**LOCAL DEMO ONLY.** Not production IdP/OIDC/MFA (ADR-006 remains **proposed**). This change does **not** close SEC-003 for networked/pilot exposure.

Default `AUTH_MODE=signed-synthetic` rejects raw `Authorization: Bearer <app_user.id>` (`UNSIGNED_TOKEN_REJECTED`). Clients must send a compact **HS256 JWT** with claims `sub` (app_user id), `aud`, `exp`, `iat`, `syn: true`, signed with HMAC-SHA256.

| Variable | Default | Notes |
|----------|---------|-------|
| `AUTH_MODE` | `signed-synthetic` | Opt-in `legacy-user-id` accepts raw user ids (**emergency local debug only**; labeled insecure) |
| `SYNTHETIC_AUTH_HMAC_SECRET` | documented insecure default | **Never** use default beyond trusted local demo |
| `SYNTHETIC_AUTH_AUD` | `rideguard-local` | Token `aud` must match |
| `SYNTHETIC_AUTH_TTL_SEC` | `86400` | Mint helper TTL |

```bash
# Mint a demo token for a seed user
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333301

# Seed also prints truncated sample tokens
npm run seed -w @rideguard/cloud-api

# Programmatic (Node)
import { mintSyntheticToken } from '@rideguard/cloud-api/auth/syntheticToken';
const token = mintSyntheticToken(appUserId);
// Authorization: Bearer ${token}
```

Residual: Security re-check + policy own SEC-003 close for any networked/pilot path. **No G1.**

## Seed fixture (two schools)

See `src/db/ids.ts` — Oakridge + Pinecrest synthetic IDs only.

```bash
# Default sql.js demo path (recreates local sqlite file)
npm run seed -w @rideguard/cloud-api

# TCP Postgres (DevOps owns migrate; Pool needs only driver + URL — no SSL/search_path/timeout for local)
CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud \
  npm run seed -w @rideguard/cloud-api

# Sticky TCP / PGlite reseed (truncate app tables; does not drop schema)
CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud \
  npm run seed -w @rideguard/cloud-api -- --force
```

`seed-cli` logs the active **driver** and target (sqljs file path, redacted `pg` URL, or pglite data dir). Without `--force`, if any tenant row already exists the seed **skips** with a clear message (pass `--force` to wipe rows and reseed). sql.js/PGlite evidence stays separate from TCP proof; keep `SIGNAL_ACTUATION_ENABLED=false` for local stacks.

## Parent / guardian APIs (TASK-P2-002 — provisional)

Architect **P2-000** OpenAPI for parent/guardian/delegation was not merged on this branch tip (`52de941`). Until contracts land, cloud-api exposes these **provisional** `/v1` routes (family-scoped; synthetic Quinn family seed). Do not treat as final contract names.

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| GET | `/v1/relationships` | `guardian` | Linked children for current guardian (school-scoped); no sibling/household expansion (SEC-012) |
| GET | `/v1/relationships/pending` | `school_admin`, `rcc_operator` | Pending school-approval invitations |
| POST | `/v1/relationships/self-link` | `guardian` | Always `403 LINK_REVIEW_REQUIRED` (verified phone ≠ guardianship; SEC-013) |
| GET | `/v1/invitations` | `guardian` (own) or `school_admin`/`rcc_operator` (school pending) | Role-filtered list |
| POST | `/v1/invitations` | `school_admin` | School-issued invitation + opaque `acceptToken` (hash stored; TTL; `Idempotency-Key`) |
| POST | `/v1/invitations/accept` | `guardian` | One-time accept of invite token — does **not** create relationship (SEC-013) |
| POST | `/v1/invitations/:id/approve` | `school_admin` | Approve → creates relationship; self-approve forbidden |
| POST | `/v1/invitations/:id/deny` | `school_admin` | Deny open invitation |
| GET | `/v1/parent/today` | `guardian` | Today for linked + pending-own children only; pending is `relationshipStatus: pending-school-approval`; `?schoolDate=YYYY-MM-DD` |

Auth: signed synthetic Bearer JWT + `X-School-Id` (TASK-P2-018). No cross-family data. P2-004 Enhanced reserve/commit implemented (see below). Not G1 / live-school.

Seed guardians: `userOakGuardianAvery`, `userOakGuardianCasey` (Oakridge Quinn); pending invite Casey→Riley.






## Parent pickup-plan + delegation status (TASK-P2-020a — provisional additive)

Parent UI (P2-020) integrated demo on **one identity**: Avery Quinn guardian + Jordan + Oakridge Enhanced session (already seeded).

### Pickup-plan APIs

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| GET | `/v1/pickup-plans` | `guardian` | Linked students only; `?schoolDate=&studentId=` |
| GET | `/v1/pickup-plans/:studentId` | `guardian` | Plan + cutoff context; relationship-gated |
| GET | `/v1/pickup-plans/:studentId/change-requests` | `guardian` | Own change requests for date |
| POST | `/v1/pickup-plans/:studentId/change-requests` | `guardian` (+ `request_plan_change`) | Idempotent; see policy below |
| POST | `/v1/pickup-plan-change-requests/:id/decide` | `school_admin` | approve \| reject pending review; `expectedVersion` required (P2-029) |
| POST | `/v1/pickup-plan-change-requests/:id/cancel` | `guardian` (own + `request_plan_change`) or `school_admin` | `pending_school_review` → `cancelled`; does not change live plan |
| GET | `/v1/pickup-plan-change-requests` | `school_admin`, `rcc_operator` | School queue and history, including `cancelled` |

**Demo policy (documented):**
- **Demo-safe apply:** `toMethod` ∈ {`car`,`walker`} + within cutoff (school-local `PICKUP_PLAN_CUTOFF_HHMM`, default `13:30`) → disposition `applied` (mutates `pickup_plan`).
- **School review:** `bus` **or** past cutoff → `pending_school_review` (does **not** silently mutate live plan).
- Never grants cross-school / unrelated students. Casey (restricted, no `request_plan_change`) → 403.

**Cancel (P2-029, semantics doc is source of truth):** only `pending_school_review` → `cancelled`. `applied` / `approved` / `rejected` / `cancelled` → 409 `ALREADY_DECIDED`. Stale `expectedVersion` while still pending → 409 `STALE_VERSION`. First writer wins against decide. Original `reason` is kept; cancel text is `cancelReason`. Emits `pickup-plan-change.cancelled`. `rcc_operator` can read history but cannot cancel.

OpenAPI additive under `/pickup-plans*` (Architect still owns wholesale evolution).

### Delegation Parent status + expiry

Existing `/v1/delegations*` (create/list/get/revoke) now also return **`parentStatus`** chip:

| Domain `state` | `parentStatus` |
|----------------|----------------|
| `proposed`, `pending_guardian_approval`, `pending_school_approval` | `pending` |
| `active`, `consumed` | `completed` |
| `revoked` | `revoked` |
| `expired` | `expired` |
| other | `failed` |

Domain `state` remains authoritative for Enhanced protocol. Parent uses `parentStatus` for chips; use `state` to distinguish active vs consumed.

**Server-enforced expiry (lazy):** when backend clock is past `window_end` and state is still `active`, list/get/claim/validate/reserve/commit **lazy-expire → `expired`** then **fail closed** (claim outcome `expired`; reserve/commit 409; mint returns `presentation: null`). Not UI-only.

**Claim `wrong-window` vs `expired` (P2-021e):** past `window_end` → grant lazy-expires → claim outcome **`expired`**. Grant still `active` but now **before** `window_start` (wrong day / too early) → claim outcome **`wrong-window`** (no mint). Spec 09 / design chips keep both keys distinct.

**Create** returns one-time plaintext `claimToken` (+ `claimExpiresAt` = window end); DB stores hash only (same pattern as invitations / seed `synth-claim-jordan`).

### Integrated demo path (Avery → Jordan → Enhanced)

Reuse seed IDs (relative TTLs — never fixed Sep-17 rot):

| Key | Value |
|-----|-------|
| schoolOak | `22222222-2222-4222-8222-222222222201` |
| userOakGuardianAvery | `33333333-3333-4333-8333-333333333306` |
| studentJordan | `44444444-4444-4444-8444-444444444404` |
| sessionOakEnhanced | `bbbb2222-2222-4222-8222-222222222201` |
| delegationJordanActive | `cccc3333-3333-4333-8333-333333333301` |
| claimTokenJordanLive | `synth-claim-jordan` |
| qrOpaqueTokenJordan | `synth-qr-opaque-jordan-2026-09-17` |

Flow: Parent create (or use seed claim) → delegate-web `/d/{claimToken}` → approve-access → mint QR → Teacher validate → reserve → commit-consumption → physical handoff (P2-015 dismissal) → Parent Today + RCC same Jordan outcome.

```bash
# AUTH_MODE=signed-synthetic (default)
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333306
# curl -H "Authorization: Bearer <token>" -H "X-School-Id: 22222222-2222-4222-8222-222222222201" \
#   "http://127.0.0.1:4000/v1/parent/today"
# curl http://127.0.0.1:4000/v1/claims/synth-claim-jordan
```


## Synthetic CSV roster/guardian import (TASK-P2-017 / SEC-005)

Documented schema: `docs/integrations/synthetic-csv-import.md`. Fixtures under `fixtures/imports/`.

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| POST | `/v1/imports` | `school_admin` | Upload CSV JSON `{csv,filename?}`; validate; reject privilege/unknown columns |
| GET | `/v1/imports/:id` | `school_admin`, `rcc_operator` | Job status + preview/commit audit |
| GET | `/v1/imports/:id/preview` | `school_admin`, `rcc_operator` | Live counts; missing rows ≠ deletions |
| POST | `/v1/imports/:id/commit` | `school_admin` | Idempotent by checksum+school; relationship diffs → pending invitation (no auto guardianship) |

**Non-claims:** does not close SEC-005; no G1; SEC-003 remains open for networked/pilot (local signed-synthetic only); synthetic only.

## Enhanced authorization protocol (TASK-P2-004 / RG-011 / SEC-002)

Implements ADR-008 reservation → cloud commit → consume for **Enhanced** sessions only.
Standard authorize-release / handoff paths are unchanged and do **not** require this protocol.
Validate does **not** consume. Physical handoff remains a separate dismissal flow.
No live SMS / actuation / G1 claim.

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| GET | `/v1/delegations` | `guardian` | Own delegations (school-scoped) |
| POST | `/v1/delegations` | `guardian` (+ `create_delegation` perm) | Create active grant (synthetic default) |
| GET | `/v1/delegations/:id` | `guardian` | Own only |
| POST | `/v1/delegations/:id/revoke` | `guardian` | `confirmed` \| `already_committed` (+ `staffAlertRecommended`) |
| POST | `/v1/qr-presentations/validate` | `enhanced_verifier` \| `pickup_staff` | Does **not** consume |
| POST | `/v1/delegations/:id/reserve-release` | `pickup_staff` | Short-lived reservation; Enhanced-only |
| POST | `/v1/delegations/:id/commit-consumption` | `pickup_staff` | Linearization; immutable `releaseCommitId` |

Seed: Oak Enhanced session `sessionOakEnhanced`, active Jordan delegation, opaque token `IDS.qrOpaqueTokenJordan` (hash stored), Jordan `ready_for_pickup` dismissal `dismissalJordanEnhanced` on `visitOakEnhanced` with authorized driver + seeded verification (P2-015 physical-after-consume). Pickup window / claim TTL are relative (`now-1h`…`now+7d`); QR presentation far-future — never fixed Sep-17 anchors.

OpenAPI: additive `/delegations/{id}/reserve-release` and `/commit-consumption` (Architect contract-ahead; specs/04).




## Delegate claim / presentation mint (TASK-P2-010 / P2-012 / SEC-014)

Public (possession-of-claim-token) HTTP for Parent `delegate-web` live claim/mint.

| Method | Path | Auth | Notes |
|--------|------|------|-------|
| GET | `/v1/claims/:claimToken` | public (opaque claim) | Resolve snapshot; `presentation` always null |
| POST | `/v1/claims/:claimToken/approve-access` | public | Possession step; sets `access_approved_at`; minimized `childLabel` |
| POST | `/v1/claims/:claimToken/presentations` | public | Mint short-TTL QR; **requires prior approve-access**; `mockMint:false` |
| POST | `/v1/claims/:claimToken/presentations/renew` | public | Rotate when already approved; prior opaque fails validate |
| POST | `/v1/qr-presentations/validate` | `enhanced_verifier` \| `pickup_staff` | Unchanged; validate ≠ consume |

- Seed claim plaintext: `synth-claim-jordan` (hash only in DB) → Oakridge Jordan active grant.
- Presentation TTL: `PRESENTATION_TTL_MS` (default 60000).
- **Possession gate (P2-012 / PD-T4):** mint and renew without `access_approved_at` → **403** `ACCESS_NOT_APPROVED`.
- **Rate limit (P2-012):** in-process limiter on all four public claim routes.
  - Keys: `claim:{sha256(claimToken)}` and `ip:{request.ip}` (both enforced).
  - Over limit → **429** `RATE_LIMITED` + `Retry-After` seconds.
  - Env: `CLAIMS_RATE_LIMIT_WINDOW_MS` (default `60000`), `CLAIMS_RATE_LIMIT_MAX_PER_CLAIM` (default `30`), `CLAIMS_RATE_LIMIT_MAX_PER_IP` (default `90`), `CLAIMS_RATE_LIMIT_DISABLED=1` (debug bypass only).
- Client must not put claim/presentation secrets in analytics / SW cache (Backend documents; Parent enforces UI).
- **No G1. No live SMS.** SEC-014 remains open until Security re-check (Parent leakage / AB-PD-11 + these Backend controls).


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
| `PRESENTATION_TTL_MS` | `60000` |
| `CLAIMS_RATE_LIMIT_WINDOW_MS` | `60000` |
| `CLAIMS_RATE_LIMIT_MAX_PER_CLAIM` | `30` |
| `CLAIMS_RATE_LIMIT_MAX_PER_IP` | `90` |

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

## Exceptions / audit / membership (TASK-P2-031b)

Contract: `docs/architecture/EXCEPTIONS_CONTRACTS.md`. Synthetic signed bearer only.

| Method | Path | Roles |
|--------|------|-------|
| GET | `/v1/exceptions` and `/v1/exceptions/:id` | `exception_operator`, `rcc_operator`, `school_admin` |
| POST | `/v1/exceptions` | same three |
| POST | `/v1/exceptions/:id/resolve` | `exception_operator` only |
| GET | `/v1/audit-events` | same read roles as list |
| POST | `/v1/memberships` | `school_admin` only |

Resolve does not write signal state and does not accept bay fields. Oak `userOakRcc` stays `rcc_operator` + `pickup_staff` (no seeded `exception_operator`). P2-036b seeds `userOakExceptionCover` (`33333333-3333-4333-8333-3333333333a6`) as `pickup_staff` only, with `membership.version` 1, so RCC can read `GET /v1/me` before a school_admin grant. That seed row does not include `exception_operator`.

Preserved TCP databases skip seed when the tenant already exists. `database/backfill/p2_039_user_oak_exception_cover.sql` inserts that same user and `pickup_staff` membership only if absent (`ON CONFLICT DO NOTHING`). It does not grant `exception_operator` and does not reseed. Run `npm run backfill:oak-exception-cover -w @rideguard/cloud-api` against `CLOUD_DATABASE_URL` (Postgres only; refuses `--force` and `--reset`).


## P2-131 dispositions, cancel, discard, and revert

Contract: ADR-014 / P2-131a3 / P2-131a4 / P2-131a4b / P2-131a5. Recording or reverting a disposition never releases a student, clears holds, resolves cases, or grants authority. Local synthetic only.

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| POST | `/v1/visits/:visitId/cancel` | `rcc_operator` | Server-verified `reasonCode` (`all_students_non_car` \| `false_detection`); Idempotency-Key; never a release. `false_detection` unbinds expected dismissals; leftover `visit_student` is historical. A visit in a `held` batch is 409 `INVALID_STATE` / `batch_held` (with `student_held` when a bound student is also held); nothing is written. |
| POST | `/v1/batches/:batchId/discard` | `rcc_operator` | Close a batch whose member visits are all cancelled (or none), from `forming`\|`locked`\|`staging`\|`loading`\|`release_ready` only. A `held` batch is 409 `INVALID_TRANSITION` (even when every member is cancelled); zero writes. Body `{expectedVersion}` only; no physical exit. Idempotency-Key. Q-A1 stays OPEN: no force-close. |
| POST | `/v1/dismissals/:dismissalId/mark-absent` | `classroom_staff` (assigned classroom) or `school_admin` (school-scoped, required closed `reasonCode`) | Does not clear `visit_id`. |
| POST | `/v1/dismissals/:dismissalId/dismiss-other-method` | same as mark-absent | `method` bus\|walker; 409 `METHOD_MISMATCH` when the live plan differs, is missing, or the row is visit-bound. |
| POST | `/v1/dismissals/:dismissalId/revert` | `school_admin` only | Body `{expectedVersion, reasonCode}` (`recorded_in_error` \| `plan_changed`). Always clears `visit_id` and `other_method`. Refuses a live visit binding and any same-date release. |

Q-A3 fail-closed: driver-verification, QR validate, presentation mint/renew, and guardian-arrival return 409 `STUDENT_UNAVAILABLE` for an absent / bus / walker student and write nothing. The same refusal already applies to reserve, both commits, handoff, confirm-physical, and visit create.

## Gaps

- No OIDC; bearer is synthetic user id
- Enhanced driver-verification **write** exposed for M1 (`POST /v1/visits/:id/driver-verifications`); RG-011 still deferred
- Delegation/QR consume protocol deferred (RG-011)
- SSE live push available at `GET /v1/sessions/:sessionId/events`; polling snapshot remains supported
- Batch `resume_forming` from `held` not yet exposed as HTTP (domain supports it)
- Signal actuation off; offline edge authority out of scope for this cloud slice
- True multi-connection Postgres / `FOR UPDATE` race evidence still requires TCP Postgres (PGlite single-connection limits; W1-022 documents residual)
