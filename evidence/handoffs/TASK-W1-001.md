# Engineering handoff

Task ID and requirement IDs: **TASK-W1-001 / RG-006** (PRD-002, PRD-006; INV-01, INV-04–07 where exercised)
Author and reviewer: RG Backend (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/W1-001-backend-persist` @ `2437347f3784b135a34a050a30139187740180df` (branch tip; feature commit 1ec1475)
Specification and contract revisions read: `docs/architecture/DECISIONS.md` (ADR-001–009), `packages/contracts/openapi/openapi.yaml`, `database/schema.sql`, `packages/domain`, specs 02–05 / 18 via source-package

## What is implemented
- Runnable `services/cloud-api` (Fastify + TypeScript + **sql.js SQLite**) with real persistence for tenant/school/roster, dismissal session, vehicle visit, student dismissal, batch, observation, signal_command (proposed only).
- Domain transitions from `@rideguard/domain` wired on visit/dismissal/batch mutations.
- Synthetic two-school seed (Oakridge + Pinecrest); school scope on every query; Idempotency-Key; optimistic versioning.
- Standard + Enhanced Security modes only; PRD-004 bay fields rejected; Enhanced release denied without driver verification.
- Postgres migration path documented (`database/sqlite/README.md`, cloud-api README).

## Files changed
- `services/cloud-api/**` (app, routes, services, db, tests, README)
- `database/sqlite/schema.sqlite.sql`, `database/sqlite/README.md`, `database/README.md`
- `database/migrations/0001_m0_core.sql` (pointer to SQLite adapter)
- Root `package.json` scripts (`test`, `test:api`, `start:api`, …)
- `evidence/handoffs/TASK-W1-001.md`, `evidence/status/DAILY_STATUS.md`, `evidence/test-runs/2026-09-17-w1-001-cloud-api/*`
- `docs/delivery/BACKLOG.md`, `docs/delivery/tasks.csv` (status)

## Interfaces and migrations
- HTTP under `/v1/*` aligned with OpenAPI M0 skeleton (+ list sessions/visits/dismissals helpers).
- Local auth: `Authorization: Bearer <app_user_id>` + `X-School-Id` (not OIDC).
- SQLite adapter schema; Postgres remains ADR-003 source of truth.

## How to run
```bash
cd /workspace/rideguard-wt-backend   # or this worktree
npm install
npm run build -w @rideguard/domain
npm start -w @rideguard/cloud-api   # http://127.0.0.1:4000
```

## Exact verification commands
```bash
npm test -w @rideguard/domain
npm test -w @rideguard/cloud-api
# optional live curl: see evidence/test-runs/2026-09-17-w1-001-cloud-api/curl-demo.txt
```

## Observed pass fail blocked or not run results
- Domain: **17 pass / 0 fail**
- API: **11 pass / 0 fail** (success, Enhanced denial, duplicate idempotency, stale version, cross-school, bay forbid, observation duplicate, school-scoped list)
- Curl demo: **pass** (same negative cases + full Standard handoff → exit_authorized / signal proposed)
- Postgres live concurrency / RLS: **not run** (Docker/psql absent — L01)

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-w1-001-cloud-api/domain-npm-test.txt`
- `evidence/test-runs/2026-09-17-w1-001-cloud-api/api-npm-test.txt`
- `evidence/test-runs/2026-09-17-w1-001-cloud-api/curl-demo.txt`
- `evidence/test-runs/2026-09-17-w1-001-cloud-api/SUMMARY.txt`
- `evidence/test-runs/2026-09-17-w1-001-backend-persist/` (npm test full capture)

## Negative case and side-effect evidence
- Cross-school membership and student attach → 403 `CROSS_SCHOOL_DENIED`
- Stale `expectedVersion` → 409 `VERSION_CONFLICT`
- Duplicate Idempotency-Key → replay same body
- Duplicate device sequence → `duplicate: true`
- Enhanced without driver verification → 403 `DRIVER_VERIFICATION_REQUIRED`
- `bayId` payload → 400 `BAY_FORBIDDEN`

## Security privacy and operational implications
- Synthetic IDs only; no real student data
- Signal commands **proposed** only; actuation remains disabled
- SQLite single-process serialization ≠ Postgres MVCC race proof

## Known limitations and unresolved decisions
- L01 Postgres/Docker still open
- No OIDC / SSE; Enhanced driver-verification POST not fully exposed (denial path covered)
- Delegation/QR consumption (RG-011) deferred
- Offline edge authority out of scope for this slice

## Rollback and compatibility
- Disposable SQLite files under `services/cloud-api/data/` (gitignored)
- Postgres migrations unchanged aside from comment pointer; no production deploy

## Next owner and concrete next task
- **RG Edge (TASK-W1-003)**: device simulators emitting observations into `/v1/observations`
- **RG RCC / Teacher**: consume these HTTP APIs (blocked until W1 design/edge as planned)
- Optional Backend follow-up: Postgres adapter + concurrency evidence when L01 resolved

## Readiness stage
**implemented** (local simulated persistence) — **not** production-ready / not field-tested
