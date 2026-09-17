# Engineering handoff

Task ID and requirement IDs: **TASK-P2-000** / Parent activation contracts (specs/04, /09, /18; PRD-004; SEC-003; aligns P2-001/P2-002). Related open: RG-011 / SEC-002 (QR consume not claimed).
Author and reviewer: RG Architect (author); RG Coordinator (integrator review)
Repository branch and commit: `task/P2-000-architect-parent-contracts` — input tip `52de941`; delivery commit is branch HEAD after Architect commit (see `git log -1 --oneline`)
Specification and contract revisions read: AGENTS.md; specs/02, 04, 05, 09, 18; docs/architecture/DECISIONS.md (ADR-001–009); docs/delivery/OPEN_DECISIONS.md (D08 parent-web section); packages/contracts/*; evidence/status/PARENT_ACTIVATION.md; services/cloud-api routes/auth (synthetic Bearer + X-School-Id); HANDOFF template

## What is implemented
- OpenAPI parent/guardian surfaces for first demo: `GET /v1/parent/today`, relationships list, invitations list/accept, delegations list/get/create/revoke (`getDelegation` included) — aligned with existing `/v1` style, Idempotency-Key, version fields, X-School-Id, synthetic Bearer `app_user.id` (labeled synthetic; no OIDC).
- Explicit PRD-004 forbid of `bayId` / `pickupBay` / `bayAssignment`; no QR-consume implementation claims (RG-011/SEC-002 remain open).
- Event payload schemas + fixtures: guardian-linked, invitation-created/accepted, delegation-created/revoked (existing event-envelope pattern; management events may use sentinel sessionId).
- ADR-010: **Recommend Next.js** for parent-web (match Teacher-web + specs/02); NestJS-vs-Fastify conflict recorded without changing policy; synthetic auth for local demo.
- OPEN_DECISIONS D08 parent-web stack section updated to point at ADR-010.
- Offline contract validation script (`ajv` draft 2020-12) with fixtures; `npm test -w @rideguard/contracts`.

## Files changed
- `packages/contracts/openapi/openapi.yaml`
- `packages/contracts/events/guardian-linked.payload.schema.json`
- `packages/contracts/events/invitation-created.payload.schema.json`
- `packages/contracts/events/invitation-accepted.payload.schema.json`
- `packages/contracts/events/delegation-created.payload.schema.json`
- `packages/contracts/events/delegation-revoked.payload.schema.json`
- `packages/contracts/fixtures/events/*`
- `packages/contracts/scripts/validate-schemas.mjs`
- `packages/contracts/package.json`
- `packages/contracts/README.md`
- `docs/architecture/DECISIONS.md` (ADR-010)
- `docs/delivery/OPEN_DECISIONS.md` (D08 parent-web stack pointer)
- `evidence/handoffs/TASK-P2-000.md` (this handoff)

## Interfaces and migrations
- **HTTP (contract only — not implemented in cloud-api this task):** Parent Today, relationships, invitations accept, delegations CRUD/list/revoke under `/v1` with school scope + synthetic auth.
- **Events (schemas only):** `guardian.linked`, `invitation.created`, `invitation.accepted`, `delegation.created`, `delegation.revoked` payloads.
- **No DB migrations** and **no cloud-api handlers / parent-web UI** in this task (owned by Backend / Parent agents).

## How to run
```bash
cd /workspace/rideguard-wt-architect
npm test -w @rideguard/contracts
# equivalent:
node packages/contracts/scripts/validate-schemas.mjs
```

## Exact verification commands
```bash
npm test -w @rideguard/contracts
rg -n "bayId:|pickupBay:|bayAssignment:" packages/contracts/openapi/openapi.yaml || true
rg -n "ADR-010|Next.js|NestJS|Fastify" docs/architecture/DECISIONS.md
```

## Observed pass fail blocked or not run results
- `npm test -w @rideguard/contracts`: **17 pass / 0 fail** (10 schema compiles + 5 fixtures + bay-forbidden negative + openapi bay property scan).
- OpenAPI bay property definitions: **none** (PASS).
- cloud-api handler implementation / parent-web UI: **not run** (out of scope — other agents).
- Live Postgres / OIDC: **not run** (D02 local; SEC-003 synthetic only).

## Screenshots logs and test artifacts
- Console output saved at `evidence/test-runs/2026-09-17-p2-000-architect-contracts/validate-schemas.txt` (passed=17 failed=0). No screenshots fabricated.

## Negative case and side-effect evidence
- Fixture `delegation-created.bay-forbidden.payload.json` rejected by both `additionalProperties: false` and explicit PRD-004 bay-key walk.
- OpenAPI scan rejects property definitions for forbidden bay keys.

## Security privacy and operational implications
- Auth remains synthetic Bearer `app_user.id` labeled synthetic (SEC-003); no production IdP.
- Parent Today is relationship-scoped (no schoolwide queue / other-family leakage in contract).
- Delegation create does not claim QR mint/consume (RG-011/SEC-002 open).
- Synthetic data only.

## Known limitations and unresolved decisions
- Chandra confirmation of ADR-010 Next.js recommendation still open.
- NestJS (specs) vs Fastify (cloud-api) conflict recorded; policy unchanged — Parent must consume existing cloud-api.
- Invitation table not yet in DB schema — Backend must add persistence when implementing P2-002.
- Enhanced E2E QR consume blocked on RG-011/SEC-002 (P2-004/P2-007).
- Management events use sentinel `sessionId` until envelope evolution.

## Rollback and compatibility
- Revert this commit; no runtime consumers of new parent paths yet. Additive OpenAPI/event schemas only.

## Next owner and concrete next task
- **RG Backend (P2-002):** Implement guardian Today + relationship/invitation + delegation handlers against these contracts; seed synthetic guardian relationships; keep Fastify cloud-api (do not fork NestJS).
- **RG Parent (P2-001):** Scaffold parent-web on **Next.js** per ADR-010; wire synthetic auth + Today read against contracts (mocks OK until Backend lands).
- **RG Security (P2-007):** Parent threat model + SEC-003 synthetic labeling review; do not disrupt SEC-001; QR consume remains SEC-002/RG-011.

## Readiness stage: **specified**
Contracts + ADR recommended; not implemented in services/apps; not simulated E2E; not field-tested; not approved for any named environment.
