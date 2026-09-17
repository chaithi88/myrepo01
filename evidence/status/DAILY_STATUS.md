# Daily engineering status

Date and repository revision: **2026-09-17 CT** — main at `78fa722` (W1-002 integrated). Local `/workspace/rideguard`, no remote.

Current milestone and release gate: **M0 → M1 wave 1** / gate **G0** partial. Not G1.

Completed requirement IDs and evidence:
- PRD-001..010 captured in `docs/product/REQUIREMENTS_TRACEABILITY.md`
- INV-02, INV-04, INV-05, INV-06, INV-07, INV-09, INV-10 exercised in `tests/state-machine/` (`npm test` → 17/17)
- **TASK-W1-004**: Enhanced verification + delegate QR state matrices (docs-first) integrated @ `aa183cd`
- **RG-007 / TASK-W1-003**: simulated RFID/LPR/loop adapters + fixtures; `npm run test -w @rideguard/device-adapters` → **15/15**; handoff `evidence/handoffs/TASK-W1-003.md`
- **RG-005 / TASK-W1-002**: temporary `@rideguard/ui` tokens + RCC Live / Teacher staging / handoff state matrices; `npm run test -w @rideguard/ui` → **8/8**; handoff `evidence/handoffs/TASK-W1-002.md`; integrated to main
- ADR set, schema, OpenAPI, role matrix, access inventory (Docker/psql still absent)

Active tasks and owners:
- TASK-W1-001 RG Backend — in progress (SQLite/local Fastify path; L01)
- TASK-W1-002 RG Design — **done / integrated**
- TASK-W1-003 RG Edge — **done (simulated)** / integrated; Nest host & RCC streams wait on Backend

Failed tests and unresolved risks:
- Domain + UI token suites green
- Integration/DB tests blocked without Docker/Postgres (L01)
- D02 remote ownership unresolved; D03 logo temporary; D07 Enhanced offline freshness unresolved
- RG-003 threat model still partial

Decisions needed with proposed defaults:
- D02 remote/cloud owner before any push
- L01 Postgres without Docker (SQLite alternative accepted for W1-001)
- D03 authoritative logo when available

Actual integrations versus simulations:
- Devices/SMS/SIS/cloud: **not connected**
- Design tokens: **implemented** (temporary brand)
- Domain: **unit-tested**; HTTP persistence: **in progress**

Usage or cost status if available:
- No paid cloud resources created

Next runnable demonstration:
- `cd /workspace/rideguard && npm test` (domain)
- `cd /workspace/rideguard && npm run test -w @rideguard/ui` (tokens)
- M1 API demo still pending W1-001/W1-003

