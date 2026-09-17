# RideGuard

Private local engineering workspace for the RideGuard school dismissal coordination product.

**Status:** M0 foundation in progress (specified / partially implemented). Not production-ready. Synthetic data only.

Prepared from the RideGuard AI Engineering Build Package (v1.0, 16 September 2026). Package originals remain under `/workspace/RideGuard_AI_Agent_Build_Package/` and are mirrored read-only under `docs/source-package/`.

## Hard product boundaries

- Operating modes: **Standard** and **Enhanced Security** only (PRD-001)
- **No pickup-bay assignment** (PRD-004)
- Per-student authorization (siblings/carpools evaluated independently)
- One-time delegated QR with explicit consumption protocol
- Explicit offline restrictions (no stale replay after reconnect)
- Synthetic data only at this stage

## Repository layout

| Path | Purpose |
|------|---------|
| `apps/*` | Client surfaces (RCC, Teacher, Parent, Delegate, Website) |
| `services/cloud-api` | Cloud control plane (NestJS, proposed) |
| `services/edge` | Per-school edge authority (NestJS, proposed) |
| `packages/domain` | Shared deterministic state machines and guards |
| `packages/contracts` | OpenAPI + JSON Schema event/command payloads |
| `database/` | PostgreSQL schema and migrations |
| `docs/` | Product, architecture, delivery, security, acceptance |
| `tests/` | Unit, state-machine, simulation, e2e |
| `evidence/` | Daily status, handoffs, test-run artifacts |
| `infra/` | Deployment plans (no live cloud resources created) |

## Stack (proposed — see `docs/architecture/DECISIONS.md`)

TypeScript (strict), NestJS APIs, Next.js/React staff apps, PostgreSQL, npm workspaces monorepo. Versions pinned at bootstrap; choices marked **proposed** until architecture review accepts them.

## Quick start (local, synthetic)

```bash
cd /workspace/rideguard
npm install
npm test
```

No remote Git origin is configured. Do not deploy, send real messages, import real student data, or actuate live hardware from this workspace without scoped release approval.

## Milestone map

- **M0** — Foundation: contracts, schema, ADRs, CI, backlog, access inventory (this commit)
- **M1** — Standard vertical slice: arrival → queue → staging → handoff → simulated exit
- **M2+** — Enhanced security, full surfaces, integrations, field evidence

See `docs/delivery/M0_CHECKLIST.md` and `docs/delivery/BACKLOG.md`.
