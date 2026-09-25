# Architecture decision records

Status legend: **proposed** (package default, not yet owner-approved) · **accepted** (reviewed for this workspace) · **superseded**.

Stack source: `docs/source-package/specs/02_Architecture_and_Stack.md`.  
Versions were selected at bootstrap against currently installed Node v20; NestJS/Next.js major lines are proposed and must be re-verified before production pinning.

---

## ADR-001 — Modular monolith + separate edge service

| Field | Value |
|-------|-------|
| Status | **proposed** (package guidance) |
| Date | 2026-09-17 |
| Owner | RG Architect |
| Reviewers | RG Security, RG Backend, Chandra (product) |
| Problem | Avoid premature microservice sprawl while keeping school-local authority. |
| Decision | Cloud modular monolith (`services/cloud-api`) + per-school edge (`services/edge`). Typed contracts between planes. No service mesh for pilot. |
| Failure/recovery | Single active edge writer with controller epoch fencing (INV-09). |
| Security | Edge outbound to cloud; no unauthenticated inbound internet management port. |
| Evidence | Specs/02; layout under `/workspace/rideguard`. |

## ADR-002 — TypeScript monorepo with npm workspaces

| Field | Value |
|-------|-------|
| Status | **accepted for local M0** (tooling constraint) / stack libs still **proposed** |
| Date | 2026-09-17 |
| Problem | Package proposes pnpm-friendly monorepo; box has npm, not pnpm/yarn. |
| Options | (a) npm workspaces (b) install pnpm (c) separate repos |
| Decision | Use **npm workspaces** for M0. Applications: NestJS (APIs), Next.js/React (staff/web) remain **proposed** until Architect review after dependency inventory. |
| Versions (resolved at install) | See root lockfile after `npm install`. Node engine `>=20` (verified v20.19.2). |
| Note | Do not invent NestJS/Next.js patch versions in docs; lockfile is source of truth. |

## ADR-003 — PostgreSQL as authoritative store

| Field | Value |
|-------|-------|
| Status | **proposed** |
| Problem | Need relational integrity for dismissals, idempotency, outbox. |
| Decision | PostgreSQL for cloud and edge DBs (separate URLs). Schema in `database/schema.sql`. |
| Constraint | `psql` and Docker **not** available on this box today — schema is authored but not migrated against a live instance. |

## ADR-004 — Deterministic domain package owns transitions

| Field | Value |
|-------|-------|
| Status | **accepted for M0 implementation** |
| Decision | `@rideguard/domain` implements pure state transition functions. No LLM in release/signal path. Clients must not write operational rows directly. |
| Evidence | `packages/domain`, `tests/state-machine/*` (runnable). |

## ADR-005 — Realtime: WebSocket or SSE for live screens

| Field | Value |
|-------|-------|
| Status | **proposed** |
| Decision | Prefer SSE or WebSocket for RCC/Teacher live views; reconnect uses sequence checkpoints (specs/04). Choice deferred until M1 RCC spike. |

## ADR-006 — Identity via OIDC (+ MFA for privileged staff)

| Field | Value |
|-------|-------|
| Status | **proposed** |
| Decision | OIDC IdP; school-scoped memberships. No production IdP configured in this workspace. |

## ADR-007 — Infrastructure as code / containers

| Field | Value |
|-------|-------|
| Status | **proposed** |
| Decision | Containers + Terraform for eventual AWS (or equivalent via ADR). **Not applied.** Docker absent locally — simulation env incomplete (see OPEN_DECISIONS / ACCESS_INVENTORY). |
| Signal actuation | `SIGNAL_ACTUATION_ENABLED=false` until commissioning gate. |

## ADR-008 — Authorization commit protocol (Enhanced)

| Field | Value |
|-------|-------|
| Status | **proposed** (specs/05) |
| Decision | Edge obtains short-lived cloud reservation → cloud commit serializes consumption → edge durably records `releaseCommitId` → staff confirms physical handoff separately. |
| Implementation | M2 (RG-011). M0 only models authorization states. |

## ADR-009 — No pickup-bay entities

| Field | Value |
|-------|-------|
| Status | **accepted** (established product rule PRD-004) |
| Decision | Forbid bay fields in schema, OpenAPI, events, and UI. Lane + batch membership only. |

## ADR-010 — Parent-web stack (Next.js) for P2

| Field | Value |
|-------|-------|
| Status | **accepted for P2** (Chandra confirmed 2026-09-17 CT) |
| Date | 2026-09-17 |
| Owner | RG Architect |
| Reviewers | Chandra (product), RG Parent, RG Security |
| Problem | Parent-web scaffold is empty. Specs/02 propose Next.js for staff/web; RCC M1 used Vite+React; Teacher-web is Next 16. OPEN_DECISIONS D08 (parent-web stack section; **now D16**) asked Architect to recommend. |
| Options | (a) Next.js matching Teacher-web + specs/02 (b) Vite+React matching RCC (c) defer |
| Decision | **Freeze parent-web on Next.js** (`apps/parent-web`; eventually `apps/delegate-web` as a Next route or sibling Next app) to match Teacher-web and specs/02. Reuse `@rideguard/ui` Kit tokens. Do **not** invent a competing design system. |
| Auth for local demo | Reuse **synthetic Bearer `app_user.id`** labeled synthetic (SEC-003). Specs propose OIDC (ADR-006); production IdP is **not** configured — do not install a production IdP for the P2 demo. |
| Backend policy (conflict recorded, not changed) | Specs propose **NestJS** for cloud/edge APIs; this workspace's `services/cloud-api` is **Fastify** (accepted local M1 pattern). **Do not change stack policy and do not fork a new parent backend.** Parent/guardian clients must consume the existing cloud-api `/v1` contracts. NestJS remains a proposed package default until an explicit future ADR supersedes Fastify for cloud-api. |
| Constraints | D02 local only; Standard/Enhanced only; no pickup-bay fields (PRD-004); no QR-consume claims until RG-011/SEC-002. |
| Evidence | `docs/source-package/specs/02_Architecture_and_Stack.md`; `apps/teacher-web` (Next 16); `evidence/status/PARENT_ACTIVATION.md`; TASK-P2-000 contracts; Chandra chat confirmation 2026-09-17. |
| Follow-up | OPEN_DECISIONS D08 parent-web stack marked accepted; RG Parent scaffolds on Next.js per P2-001. **Cross-ref (2026-09-25):** accepted stack decision ID is now **D16** (D08 retained for Guardian/carpool custody). |
