# Daily engineering status

Date and repository revision: **2026-09-17 CT** — branch `task/W1-001-backend-persist` (worktree `/workspace/rideguard-wt-backend`). Revision: see `git rev-parse HEAD` after W1-001 commit.

Current milestone and release gate: **M1 vertical slice start** / still **G0→G1** (not G1 complete). Not production.

Completed requirement IDs and evidence:
- PRD-001..010 captured in `docs/product/REQUIREMENTS_TRACEABILITY.md` (M0)
- INV-02, INV-04, INV-05, INV-06, INV-07, INV-09, INV-10 in `tests/state-machine/` — `npm test -w @rideguard/domain` → **17/17**
- **RG-006 / TASK-W1-001**: local cloud-api + SQLite persistence
  - `npm test -w @rideguard/cloud-api` → **11/11**
  - Curl: success + cross-school + stale version + duplicate + bay forbid
  - Evidence: `evidence/test-runs/2026-09-17-w1-001-cloud-api/`, `evidence/handoffs/TASK-W1-001.md`

Active tasks and owners:
- TASK-W1-001 RG Backend/Coordinator: **implemented locally** (handoff filed)
- TASK-W1-002 RG Design: in progress / queued on parallel branch
- TASK-W1-003 RG Edge simulators: queued (can consume `/v1/observations`)

Failed tests and unresolved risks:
- State-machine + API suites green on this box
- True Postgres concurrency / RLS **not runnable** (no Docker/psql) — L01
- RG-003 threat model still partial
- D02 remote ownership unresolved — no origin added

Decisions needed with proposed defaults:
- D02 remote/cloud owner before any push
- L01 Postgres: prefer install/server or remote sandbox when available; SQLite adapter documents interim path
- L03 NestJS deferred — Fastify used for M1 API

Actual integrations versus simulations:
- Persistence: **sql.js SQLite (simulated local DB)**, not Postgres
- Auth: **synthetic bearer user id**, not OIDC
- Devices/SMS/SIS/signal actuation: **not connected**
- Domain logic: **wired to HTTP + SQLite**

Usage or cost status if available:
- No paid cloud resources; npm public installs only

Next runnable demonstration:
```bash
cd /workspace/rideguard-wt-backend
npm test
npm start -w @rideguard/cloud-api
```
