# Daily engineering status

Date and repository revision: **2026-09-17 CT** — local `/workspace/rideguard` on `main` after W1-001..005 integrations (plus Edge durable-store design note). **No remotes** (D02 stays local).

Current milestone and release gate: **M1 vertical slice in progress** / **G0→G1** (not G1 complete). Not production-ready.

Completed requirement IDs and evidence:
- PRD-001..010 in `docs/product/REQUIREMENTS_TRACEABILITY.md`
- Domain INV tests: `npm run test -w @rideguard/domain` → **17/17**
- **RG-006 / TASK-W1-001**: Fastify + sql.js SQLite cloud-api; `npm test -w @rideguard/cloud-api` → **11/11**; handoff `evidence/handoffs/TASK-W1-001.md`
- **RG-005 / TASK-W1-002**: UI tokens 8/8; integrated
- **RG-007 / TASK-W1-003**: device-adapters 15/15 simulated; integrated
- **TASK-W1-009 / RG-009**: teacher-web Next.js vs real API; unit 6/6; handoff `evidence/handoffs/TASK-W1-009.md`
- **TASK-W1-008 / RG-008**: RCC Live Vite app vs real cloud-api; vitest 9/9; handoff `evidence/handoffs/TASK-W1-008.md`
- **TASK-W1-007**: durable NDJSON log + ObservationForwarder + Fastify edge host; edge **27/27**; handoff `evidence/handoffs/TASK-W1-007.md`
- **TASK-W1-006**: observation ingest + Enhanced verification write; cloud-api **19/19**; handoff `evidence/handoffs/TASK-W1-006.md`
- **TASK-W1-005**: ParentView Today state matrix (docs-first) integrated @ `9065ca0`/`07f3a13`
- **TASK-W1-004**: Enhanced verification + delegate QR matrices; integrated

Active tasks and owners:
- TASK-W1-001 / RG-006 — **done** (on main)
- TASK-W1-002 / RG-005 — **done**
- TASK-W1-003 / RG-007 simulators — **done (simulated)**; Nest host / durable store / RCC streams next
- TASK-W1-004 — **done**
- TASK-W1-005 — **done** (ParentView Today); Design standing by for RCC/Teacher component specs
- TASK-W1-006 Backend observation ingest — **done** (cloud-api 19/19 on main)
- TASK-W1-007 Edge durable + forwarder — **done** (edge 27/27 on main; Fastify host, not Nest)
- TASK-W1-008 / RG-008 RCC Live — **done (simulated local)**
- TASK-W1-009 / RG-009 Teacher staging/handoff — **done (Standard simulated local)**

Failed tests and unresolved risks:
- Domain, UI, device-adapters, cloud-api suites green on this box
- Postgres MVCC/RLS concurrency **not proven** (sql.js interim; L01)
- Synthetic bearer auth (no OIDC); no SSE yet
- D02 remote ownership deferred (stay local); D03 logo temporary; D07 offline freshness open
- RG-003 threat model still partial

Decisions needed with proposed defaults:
- L01 Postgres when Docker/server available; SQLite documented interim
- L03 NestJS deferred — Fastify used for M1 API
- D03 logo when available

Actual integrations versus simulations:
- Persistence: **sql.js SQLite (local)**, not Postgres
- Auth: **synthetic bearer user id**, not OIDC
- Edge adapters: **simulated**
- Devices/SMS/SIS/signal actuation: **not connected**
- Domain logic: **wired to HTTP + SQLite**

Usage or cost status if available:
- No paid cloud resources; npm public installs only

Next runnable demonstration:
```bash
cd /workspace/rideguard
npm install
npm run build -w @rideguard/domain
npm test -w @rideguard/domain && npm test -w @rideguard/cloud-api && npm run test -w @rideguard/device-adapters && npm run test -w @rideguard/ui
npm start -w @rideguard/cloud-api   # http://127.0.0.1:4000
```
