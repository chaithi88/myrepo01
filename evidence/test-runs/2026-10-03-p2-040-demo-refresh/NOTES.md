# P2-040 loopback demo refresh — 2026-10-03 CT

## Measured before restart

- Repo main: `eaf688462cddf3205e969dd151edc7153a8ff773` (Merge P2-039 demo apply evidence).
- Serving checkout was `/workspace/rideguard-wt-devops-p2038` worktree HEAD `16e2d040eeaf480f31774bf4e58d2456b53bdeb5`. That commit is docs-only on product `bc9bc0180bc3cc23f79da30693a61af8bfa65c01`. Listeners: cloud-api 1596951, edge 1596949, RCC 1596902, TeacherView 1596971, Postgres 1596321. Started 13:55 CT. Health: cloud `persistence: pg`, edge `actuationEnabled: false`, RCC/Teacher HTTP 200.
- Parent UI port 3003 was not listening. LOCAL_DEMO does not start `apps/parent-web`.

## Backup (before any SQL)

`evidence/test-runs/2026-10-03-p2-040-demo-refresh/backup/`

JSON row dumps plus `_columns.json` for `rideguard_cloud` and `rideguard_edge`. Embedded Postgres has no `pg_dump`/`psql`. Taken 2026-10-03 23:34 CT (`manifest.json` timestamp `2026-10-04T04:34:36.815Z`). Cloud counts: users 9, memberships 9, tenants 1, pickup_plan 2, change requests 0. `idempotency_record.response_status` already present on cloud (integer NOT NULL default 0) and absent on edge.

## Rebuild

New worktree `/workspace/rideguard-wt-devops-p2040` at main tip. `infra/tcp-postgres/data` symlinked to the preserved cluster. Did not `--reset`, did not `seed`, did not `seed --force`. Postgres PID 1596321 was not restarted.

App ports 4000, 4100, 5173, 3002 were restarted from this checkout at 23:37 CT. `SIGNAL_ACTUATION_ENABLED=false`. `EDGE_DATA_DIR` still `/workspace/rideguard-wt-devops-p2038/services/edge/data` (journal not wiped).

Listeners after restart: cloud-api pid 1761882, edge 1761881, RCC 1761840, TeacherView 1761904. cwd is this worktree. Health unchanged: pg persistence, `actuationEnabled: false`, RCC/Teacher HTTP 200.

## Migration

`database/migrations/0012_p2_039_idempotency_response_status.sql` re-executed on **rideguard_cloud only** after the backup. `ADD COLUMN IF NOT EXISTS` — column already present, no row change. `npm run migrate` was **not** run (it also applies SQL to `rideguard_edge`). Edge still has no `response_status`. Not destructive. See `migration.json`.

## Cancel probe

API create of a guardian change request did **not** succeed.

- `GET /v1/pickup-plans/44444444-4444-4444-8444-444444444404` as Avery (`33333333-3333-4333-8333-333333333306`), school Oak: **403** `RELATIONSHIP_DENIED`.
- `POST /v1/pickup-plans/{studentId}/change-requests` `toMethod=bus`: **403** `RELATIONSHIP_DENIED` "No active guardian relationship for student/school".

The relationship row is present and active (`effective_from` 2026-09-01, `effective_to` null, permissions include `request_plan_change`). Reproduced outside the API: node-pg returns `timestamptz` as a `Date`, and `isActiveInterval` compares `String(date)` to an ISO `now`. That locale string sorts after the ISO timestamp, so the interval looks not-yet-started. See defect below.

To still hit cancel with a real pending row (not a missing id), inserted one synthetic `pending_school_review` request `bbbb0400-0400-4400-8400-040000000040` (Avery, Jordan, `to_method=bus`, version 1, plan_date 2026-10-03) via SQL. Live plans before: both `car` version 1 on 2026-09-25.

- Unauthorized `userOakRcc` `POST .../cancel` with `Idempotency-Key` and `expectedVersion: 1`: **403** `ROLE_DENIED` (roles `rcc_operator`, `pickup_staff`).
- Guardian Avery `POST .../cancel` with `Idempotency-Key`, `expectedVersion: 1`: **403** `RELATIONSHIP_REQUIRED` "No active guardian-student relationship".
- Row stayed `pending_school_review` version 1. Live plans unchanged (`car` / version 1). No idempotency row.
- Probe row deleted after the negative result. Counts restored: change requests 0, idempotency 0, plans 2, users 9, tenants 1.

Persisted status is **not** cancelled. Do not treat this as a passing cancel.

## Parent UI

Not checked. Nothing is listening on 127.0.0.1:3003. `apps/parent-web` `src/app/page.tsx` is a client component, so an HTML fetch would not show a persisted disposition even if the dev server were up. No product change was made to start it. No UI claim.

## Defect (not implemented)

`services/cloud-api/src/services/guardianService.ts` `isActiveInterval` string-compares Postgres `Date#toString()` with `new Date().toISOString()`. On this TCP demo that makes every `effective_from` look future, so guardian pickup-plan reads, creates, and cancels fail closed (`RELATIONSHIP_DENIED` / cancel's `RELATIONSHIP_REQUIRED`) even when the relationship is active. Proposed fix: compare instants (`getTime()` or `toISOString()`), or return ISO text from the pg type parser. SQLite text timestamps hide this in unit tests. Not caused by migration 0012.

## Not claimed

G1 not claimed. SEC-004 stays open. RG-016 stays open. No remote, tunnel, or actuation.
