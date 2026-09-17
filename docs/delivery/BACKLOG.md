# RideGuard delivery backlog

See also [PROGRESS_ACCOUNTING.md](./PROGRESS_ACCOUNTING.md) — do not equate row counts with product completion.

Expanded from `docs/source-package/templates/initial_backlog.csv`.  
Owners use roster names from `docs/source-package/agents/ROSTER.json`.

## Milestone overview

| Milestone | Intent | Gate |
|-----------|--------|------|
| M0 | Foundation: contracts, schema, ADRs, CI, inventory | G0 |
| M1 | Standard vertical slice (sim arrival → handoff → sim exit) | G1 partial |
| M2 | Enhanced authz + delegate + verifier | G1 Enhanced |
| M3 | Full product surfaces | G1 complete |
| M4 | Integrations, hardware bench, ops | G2 |
| M5–M6 | Shadow/pilot/production evidence | G3–G5 |

## First implementation wave (after M0 review) — max 3 non-overlapping

| Task ID | Backlog | Owner | Paths | Dependencies | Acceptance (summary) | Evidence path |
|---------|---------|-------|-------|--------------|----------------------|---------------|
| TASK-W1-001 | RG-006 | **RG Backend** | `services/cloud-api`, `packages/domain`, `database/` | M0 reviewed (RG-002/004) | **Done locally**: sql.js persistence + API tests; Postgres path documented (L01) | `evidence/handoffs/TASK-W1-001.md`, `evidence/test-runs/2026-09-17-w1-001-cloud-api/` |
| TASK-W1-002 | RG-005 | **RG Design** | `packages/ui`, `docs/design/` | RG-001 | Tokens + critical states: normal, stale, error, denied for RCC/Teacher key screens; no bay UI | `evidence/handoffs/TASK-W1-002.md`, `docs/design/` — **integrated on main @ 78fa722** |
| TASK-W1-003 | RG-007 (simulators only) | **RG Edge** | `services/edge`, `packages/device-adapters`, `tests/device-fixtures` | Soft: domain types from M0; full workflow host waits on W1-001 | Simulated RFID/LPR/loop adapters emit normalized observations; duplicate-safe fixture tests; labeled **simulated** | `evidence/handoffs/TASK-W1-003.md` — **integrated on main** (device-adapters 15/15) |

| TASK-W1-004 | Design follow-on | **RG Design** | `docs/design/screens/` | W1-002 | Enhanced verification + delegate QR state matrices (docs-first) | `evidence/handoffs/TASK-W1-004.md` — **integrated on main @ aa183cd** |
| TASK-W1-005 | Design follow-on | **RG Design** | `docs/design/screens/` | W1-002 | ParentView Today state matrix (docs-first) | `evidence/handoffs/TASK-W1-005.md` — **integrated** |
| TASK-W1-006 | Backend follow-on | **RG Backend** | `services/cloud-api` | W1-001 | Edge observation ingest + Enhanced verification write | `evidence/handoffs/TASK-W1-006.md` — **integrated** |
| TASK-W1-007 | Edge follow-on | **RG Edge** | `services/edge` | W1-006 | Durable NDJSON log + observation forwarder + Fastify host (simulated) | `evidence/handoffs/TASK-W1-007.md` — **integrated** |
| TASK-W1-008 | RG-008 | **RG RCC** | `apps/rcc` | W1-005/W1-007 | RCC Live vs real cloud-api | `evidence/handoffs/TASK-W1-008.md` — **integrated** |
| TASK-W1-009 | RG-009 | **RG Teacher** | `apps/teacher-web` | W1-008 soft | TeacherView M1 Standard staging + handoff | `evidence/handoffs/TASK-W1-009.md` — **integrated** |
| TASK-W1-011 | Design D03 doc-align | **RG Design** | `docs/design`, `packages/ui/README` | brand pack | Scrub TEMPORARY/D03-unresolved wording after Kit theme accept | `evidence/handoffs/TASK-W1-design-d03-doc-align.md` — **integrated** |
| TASK-W1-010 | RG-010 | **RG QA** | `tests/`, `evidence/test-runs/`, `docs/acceptance/` | RG-008/009 | Standard slice failure + reconnect evidence | `evidence/handoffs/TASK-W1-010.md` — **done (priority SIMULATED; T02–T11,T13–T16 not-run)** |
| TASK-W1-012 | Backend polish | **RG Backend** | `services/cloud-api` | W1-008/009 gaps | Hold/retain + GET /v1/batches + session snapshot (SSE deferred) | `evidence/handoffs/TASK-W1-012.md` — **integrated** |
| TASK-W1-013 | Design components | **RG Design** | `docs/design/components/` | brand+logo | Shared RCC/Teacher/Parent component specs | `evidence/handoffs/TASK-W1-013.md` — **integrated** |
| TASK-W1-015 | RG-008 polish | **RG RCC** | `apps/rcc` | W1-012 | Live hold/batches/snapshot + brand logo | `evidence/handoffs/TASK-W1-015.md` — **integrated** |
| TASK-W1-014 | Edge signals | **RG Edge** | `services/edge` | W1-007 | Signal journal + sim feedback | `evidence/handoffs/TASK-W1-014.md` — **integrated (SIMULATED; actuation off)** |
| TASK-W1-016 | RG-010 expand | **RG QA** | `tests/`, `docs/acceptance/` | W1-010/012 | Expanded G1 evidence | `evidence/handoffs/TASK-W1-016.md` — **integrated (SIMULATED; G1 still open)** |
| TASK-W1-017 | Backend freshness | **RG Backend** | `services/cloud-api` | W1-012 | SSE events + snapshot freshness fields | `evidence/handoffs/TASK-W1-017.md` — **integrated** |
| TASK-W1-018 | Teacher hold UI | **RG Teacher** | `apps/teacher-web` | W1-012 | Hold/retain UI | `evidence/handoffs/TASK-W1-018.md` — **integrated** |
| TASK-W1-019 | DevOps Postgres | **RG DevOps** | `infra/` | L01 | PGlite disposable PG path + CI job | `evidence/handoffs/TASK-W1-019.md` — **integrated (PGlite)** |
| TASK-W1-021 | RCC SSE | **RG RCC** | `apps/rcc` | W1-017 | Adopt SSE + freshness | `evidence/handoffs/TASK-W1-021.md` — **integrated** |
| TASK-W1-022 | Backend PG wire | **RG Backend** | `services/cloud-api` | W1-019 | PGlite/pg store swap | `evidence/handoffs/TASK-W1-022.md` — **integrated (sql.js default; PGlite/pg optional)** |
| TASK-W1-023 | Backend SEC-001 | **RG Backend** | `services/cloud-api` | SEC-001 | Per-route role gates + denial tests | `evidence/handoffs/TASK-W1-023.md` — **integrated @ 895dd0f** (SEC-001 open until Security re-check) |
| TASK-W1-024 | RCC vitest | **RG RCC** | `apps/rcc` | W1-020 | Safe vitest upgrade | `evidence/handoffs/TASK-W1-024.md` — **integrated @ 990c0d9** |
| TASK-W1-025 | Teacher SEC-006 | **RG Teacher** | `apps/teacher-web` | W1-020/SEC-006 | Clear next/postcss high advisories | `evidence/handoffs/TASK-W1-025.md` — **integrated; SEC-006 closed** |
| TASK-W1-020 | Security TM | **RG Security** | `docs/security/` | RG-003 | Threat model + vuln review | `evidence/handoffs/TASK-W1-020.md` — **integrated (findings open)** |

Integrator: **RG Coordinator**. Wave-1 implementation trio was W1-001..003; W1-004 is Design follow-on (docs-only). D02: stay local (user skipped remote-owner prompt).

## Full backlog (status after M0 scaffolding)

| task_id | milestone | owner | deliverable | status |
|---------|-----------|-------|-------------|--------|
| RG-001 | M0 | RG Product | Requirements and traceability | **done** (`docs/product/REQUIREMENTS_TRACEABILITY.md`) |
| RG-002 | M0 | RG Architect | Authority schema and state contracts | **done** (OpenAPI + payloads + domain transitions) |
| RG-003 | M0 | RG Security | Threat model and access matrix | **done (specified+sim)** — SEC-001..005 open for remediations |
| RG-004 | M0 | RG DevOps | Repository CI and simulation environment | **partial→PGlite done** (TCP Docker optional) |
| RG-005 | M0 | RG Design | Design tokens and critical screen states | **done** (integrated `78fa722`; tokens + state matrices; UI selfcheck 8/8) |
| W1-004 | Design | RG Design | Enhanced verification + delegate QR matrices | **done** (docs; `aa183cd`) |
| RG-006 | M1 | RG Backend | Tenant roster session and domain core | **implemented (local SQLite)** — see `evidence/handoffs/TASK-W1-001.md` |
| RG-007 | M1 | RG Edge | Device simulators and local authority | **done (simulated)** — adapters+fixtures integrated; Nest host/RCC streams next |
| RG-008 | M1 | RG RCC | Live queue and batch operations | **done (simulated local)** — Live app; gaps: hold API, GET batches, SSE, observed signal |
| RG-009 | M1 | RG Teacher | Classroom staging and pickup confirmation | **done (simulated local Standard)** — gaps: hold API, classroom filter, Enhanced UI M2 |
| RG-010 | M1 | RG QA | Standard slice and failure evidence | **expanded SIMULATED** — browser E2E not-run; G1 not claimed |
| RG-011–RG-027 | M2–M6 | (see tasks.csv) | per initial backlog | not_started |

## Definition of done (reminder)

Runnable implementation, meaningful tests with observed results, no fabricated evidence, simulated vs verified labeled, no production-ready claim without gate evidence.
