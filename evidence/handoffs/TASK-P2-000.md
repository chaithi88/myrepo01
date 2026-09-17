# Engineering handoff

Task ID and requirement IDs: **TASK-P2-000** / Parent activation contracts (specs/04, /09, /18; PRD-004; SEC-003; aligns P2-001/P2-002). Related open: RG-011 / SEC-002 (QR consume not claimed).
Author and reviewer: RG Architect (author); RG Coordinator (integrator review)
Repository branch and commit: `task/P2-000-architect-parent-contracts` — input tip `52de941`; prior delivery `292cb87` / handoff stamp `8491eed`; **alignment delivery commit stamped after commit**
Specification and contract revisions read: AGENTS.md; specs/02, 04, 05, 09, 18; docs/architecture/DECISIONS.md (ADR-001–010); docs/delivery/OPEN_DECISIONS.md (D08); packages/contracts/*; evidence/status/PARENT_ACTIVATION.md; **main cloud-api README Parent/guardian APIs + register.ts @ f48db10 provisional**

## What is implemented
- OpenAPI aligned with Backend **P2-002 provisional** routes on main (`f48db10`):
  - `GET /v1/parent/today` (`schoolDate`, response `generatedAt` + Backend Today DTO fields)
  - `GET /v1/relationships` (guardian)
  - `GET /v1/relationships/pending` (school_admin / rcc_operator → `{ pending }`)
  - `GET|POST /v1/invitations` (list role-filtered; create school_admin + Idempotency-Key)
  - `POST /v1/invitations/{id}/approve` and `/deny` (school_admin; `expectedVersion`) — **replaced** guardian-centric `/accept`
- `/v1/delegations*` retained as **contract ahead of implementation** (not in P2-002 provisional); descriptions labeled accordingly.
- Events: `invitation.approved` + `invitation.denied` replace `invitation.accepted`; `guardian.linked` still means relationship active after approve. README documents lifecycle.
- ADR-010 Next.js recommendation **unchanged**.
- Offline validation: `npm test -w @rideguard/contracts` → **19 pass / 0 fail**.

## Files changed (this alignment)
- `packages/contracts/openapi/openapi.yaml`
- `packages/contracts/events/invitation-approved.payload.schema.json` (new)
- `packages/contracts/events/invitation-denied.payload.schema.json` (new)
- removed `packages/contracts/events/invitation-accepted.payload.schema.json`
- `packages/contracts/fixtures/events/invitation-approved.event.json` / `invitation-denied.event.json` (replaced accepted)
- `packages/contracts/scripts/validate-schemas.mjs`
- `packages/contracts/README.md`
- `evidence/handoffs/TASK-P2-000.md`
- `evidence/test-runs/2026-09-17-p2-000-architect-contracts-align/validate-schemas.txt`

## Interfaces and migrations
- **HTTP (contract):** Parent Today + relationships + invitations approve/deny/create aligned to Backend provisional.
- **HTTP (contract ahead):** delegations list/get/create/revoke — not implemented on Backend yet.
- **Events:** `invitation.created`, `invitation.approved`, `invitation.denied`, `guardian.linked`, delegation-created/revoked.
- No cloud-api code changes in this task.

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-architect
npm test -w @rideguard/contracts
rg -n "bayId:|pickupBay:|bayAssignment:" packages/contracts/openapi/openapi.yaml || true
rg -n "/relationships/pending|/approve|/deny|/accept" packages/contracts/openapi/openapi.yaml
```

## Observed results
- `npm test -w @rideguard/contracts`: **19 pass / 0 fail** (11 schema compiles + 6 fixtures + bay-forbidden negative + openapi bay property scan).
- Artifact: `evidence/test-runs/2026-09-17-p2-000-architect-contracts-align/validate-schemas.txt`
- No `/accept` path remains; approve/deny present.

## Remaining deltas vs Backend provisional (main @ f48db10)
- **Delegations** OpenAPI still present as forward contract; Backend has no `/v1/delegations*` yet.
- Minor naming/optional fields may still drift (e.g. Architect may list enum states Backend treats as free string; ParentTodayDelegationChip documented as not returned by provisional Today).
- Backend README table and `register.ts` both use `/v1/relationships/pending` (matched).
- Invitation create/approve/deny auth roles: school_admin (mutations); pending list school_admin|rcc_operator; guardian reads own relationships/today/invitations.

## Known limitations
- Chandra confirmation of ADR-010 still open.
- NestJS vs Fastify conflict unchanged — Parent consumes existing Fastify cloud-api.
- RG-011 / SEC-002 QR consume still open; not claimed.
- Management events may use sentinel `sessionId`.

## Next owner asks
- **Coordinator:** Treat P2-000 OpenAPI as aligned to Backend provisional; Parent/Backend can share path names.
- **RG Backend:** When touching invitations, keep approve/deny + pending path stable or notify Architect for contract bump; consider implementing delegations later against forward contract.
- **RG Parent (P2-001):** Call `GET /v1/parent/today?schoolDate=` and expect `generatedAt`; use relationships/invitations paths as documented — **no** guardian `/accept`.
- **RG Security (P2-007):** Threat model should assume school-admin approve/deny gate, not guardian self-accept.

## Readiness stage: **specified**
Contracts aligned with provisional Backend routes; not claiming full product-final; no cloud-api edits in this task; not E2E simulated; not field-approved.
