# TASK-P2-038 loopback demo rebuild

**When:** 2026-10-03 13:57 CT  
**Serving checkout:** `/workspace/rideguard-wt-devops-p2038`  
**Commit actually serving:** `bc9bc0180bc3cc23f79da30693a61af8bfa65c01` (`git rev-parse HEAD`)  
**Branch:** `task/P2-038-local-demo-rebuild`  
**Scope:** loopback only. No public tunnel. `SIGNAL_ACTUATION_ENABLED=false`.  
**Not claimed:** G1, RG-016 close.

Previous demo listeners were on `rideguard-wt-devops-p2032` (tip `96b846b`). Those app processes were stopped. Postgres was stopped with `npm run stop` (**no `--reset`**) and started again from this checkout. `infra/tcp-postgres/data` is a symlink to `/workspace/rideguard-wt-devops/infra/tcp-postgres/data` (same cluster as P2-032).

## Data preserved

| | before stop | after migrate + seed |
|--|--|--|
| tenants | 1 (`Synthetic District Alpha`) | 1 |
| app_user | 8 | 8 |
| students | 5 | 5 |
| membership | 8 | 8 |
| pickup_plan_change_request | 0 | 0 |

`npm run seed` logged `seed skipped: tenant already present`. No `--force`. No `--reset`.

Migration `0011` added `membership.version` (column was absent before). That is additive, not a wipe. `userOakExceptionCover` (`33333333-3333-4333-8333-3333333333a6`) was **not** in the preserved rows and was not inserted.

## Health

- Postgres 18.4 `127.0.0.1:5432` — `npm run health` PASSED (cloud tenant_rows=1, multi_connection_probe PASS)
- cloud-api http://127.0.0.1:4000/health → `{"ok":true,"service":"cloud-api","persistence":"pg"}`
- edge http://127.0.0.1:4100/health → `actuationEnabled: false`, `signalActuationEnabled: false`
- RCC http://127.0.0.1:5173/ → HTTP 200
- TeacherView http://127.0.0.1:3002/ → HTTP 200

## API checks (running process, not repo-only)

Staff actor for 1/3/4: `userOakRcc` `33333333-3333-4333-8333-333333333301`, `X-School-Id` Oak `22222222-2222-4222-8222-222222222201`. Tokens minted locally and not stored.

| # | Check | Result | Evidence |
|---|--------|--------|----------|
| 1 | GET /v1/me `membership.version` | **PASS** | HTTP 200, `memberships[0].version` = 1 |
| 2 | POST `/v1/pickup-plan-change-requests/{id}/cancel` exists | **PASS (route registered)** | HTTP 500 `INTERNAL` / "Unexpected server error" — not Fastify 404. Probe id `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01`, actor `userOakAdmin`, `expectedVersion: 1`. Cause: `beginIdempotent` selects `response_status`, which is **not** a column on TCP `idempotency_record` (matches `database/schema.sql`). The column exists only in `database/sqlite/schema.sqlite.sql`. |
| 3 | `classroomAssignments` on GET /v1/me | **PASS** | HTTP 200, key present, value `[]` |
| 4 | GET /v1/exceptions for a staff actor | **PASS** | HTTP 200, body keys `["exceptions"]` (userOakRcc holds `rcc_operator`) |
| 5 | `userOakExceptionCover` is pickup_staff only | **FAIL** | HTTP 401 `UNAUTHENTICATED` "Unknown or deactivated synthetic actor". User row not in preserved DB. Seed skipped. Did not `--force`. |
| 6 | edge actuation off | **PASS** | `actuationEnabled: false` |

## Listeners left running

| Service | Port | Listener PID | npm PID |
|---------|------|--------------|---------|
| postgres | 5432 | 1596321 | — |
| cloud-api | 4000 | 1596951 | 1596831 |
| edge | 4100 | 1596949 | 1596832 |
| RCC | 5173 | 1596902 | 1596833 |
| TeacherView | 3002 | 1596971 | 1596834 |

Cloud-api cwd: `.../rideguard-wt-devops-p2038/services/cloud-api`. Postgres data dir is the preserved cluster (symlink).
