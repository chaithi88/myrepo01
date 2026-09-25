# Engineering handoff

Task ID and requirement IDs: **TASK-P2-021a** — Security SEC-008 scope review (Websocket / export / job authorization scoping)
Author and reviewer: RG Security (scope review only; no Backend code change in this task)
Repository branch and commit: `task/P2-021a-sec008-scope` — review base tip **`7a5b3e2b14792c15099427d0f3c5aaaa93eba579`** (`7a5b3e2`); this handoff commit is docs/evidence only on the same branch
Specification and contract revisions read: `docs/security/findings.md` SEC-008; `docs/source-package/specs/05_Authorization_QR_and_Offline.md`, `12_Security_Privacy_and_Review.md`, `04_Data_Model_and_API.md`, `13_Test_Strategy_and_Acceptance.md` (INV-03; T40 cross-school websocket), `15_Analytics_and_Reporting.md`, `18_API_Permissions_and_Configuration.md`; `docs/security/ROLE_PERMISSIONS.md`; `docs/security/threat-model.md`; `docs/security/security-test-plan.md`; cloud-api routes/services/tests cited below

## Objective

Inventory every real Websocket/SSE/subscription, export, and background-job surface at tip `7a5b3e2`. Decide **CLOSE vs KEEP OPEN** for SEC-008 with independent evidence. Prefer honesty over premature CLOSE. Do not invent missing APIs. Do not touch SEC-004 / SEC-015 / SEC-016. No G1.

## Decision

**SEC-008 — KEEP OPEN** (severity remains **medium**; not downgraded).

Rationale: SSE is a live subscription surface that is **school/tenant-scoped** (cross-school fail-closed evidenced) but **not role-scoped** (guardian membership alone receives the schoolwide live session aggregate — independent probe). Export HTTP APIs and async outbox/workers are **absent**. Specs still require scope on subscriptions/jobs/exports; absence of export/worker does not erase the SSE role gap or the “when implemented” residual. Closing would be premature.

## Inventory (tip `7a5b3e2`)

| Surface | Status | Authn | School/tenant scope | Role gate | Tests / probe |
|---------|--------|-------|---------------------|-----------|---------------|
| **SSE** `GET /v1/sessions/:sessionId/events` | **EXISTS** — `services/cloud-api/src/routes/register.ts` (~L725); `sessionEventsService.openSessionEventStream` | `resolveActor` (Bearer + `X-School-Id` membership) | **Yes** — pre-stream `getSessionSnapshot` → `getSessionScoped` filters `school_id`+`tenant_id`; cross-school → **404** `SESSION_NOT_FOUND` | **No** `requireRole` on route | `test/live-freshness-w1-017.test.ts` 4/4 incl. cross-school; independent guardian probe → **200** schoolwide stream |
| **Snapshot** `GET /v1/sessions/:sessionId/snapshot` | **EXISTS** — same aggregate SSE emits | same | same | **No** `requireRole` | Same suite; guardian probe → **200** |
| **WebSocket** | **ABSENT** (0 product hits for websocket / `@fastify/websocket` / socket.io / `new WebSocket` under services/apps/packages) | n/a | n/a | n/a | Spec allows “WebSocket or SSE”; SSE is the implemented live channel (T40 analogue) |
| **Export APIs** | **ABSENT** (no `/v1/exports` / auditExport / exportJob routes) | n/a | n/a | n/a | Specs require permissioned/audited export — not built |
| **Async outbox / workers** | **ABSENT** (no outbox/bullmq/bee-queue/backgroundJob product code) | n/a | n/a | n/a | Spec jobs / INV-03 — not built |
| **Import HTTP jobs** `/v1/imports*` | **EXISTS** (request-scoped; not async worker) | `resolveActor` | **Yes** — job load checks `actor.schoolId` / tenant (`IMPORT_NOT_FOUND`) | **Yes** — `IMPORT_MUTATION_ROLES` / `IMPORT_READ_ROLES` | Evidenced under SEC-005 (P2-017); does not by itself close SEC-008 |

### Spec anchors

- INV-03: no tenant/school leakage via APIs, events, media, **exports, or jobs** (`specs/13`).
- Require tenant/school scope on every request, background job, media URL, and **subscription** (`specs/05`).
- Test roles on direct API, **export jobs, background workers, and websocket subscriptions** (`specs/18`, `ROLE_PERMISSIONS.md`).
- Threat-model residual: export/jobs/websocket not fully covered.

## Evidence this task

1. Code inventory of `register.ts`, `sessionEventsService.ts`, `snapshotService.ts`, `sessionService.getSessionScoped`, `importService.ts`; RCC client `apps/rcc/src/api/sse.ts` (fetch-SSE; browser EventSource cannot set auth headers).
2. Absence checks: WebSocket / export API / outbox-worker → **0** product hits.
3. Focused suite: `node --import tsx --test test/live-freshness-w1-017.test.ts` → **4/4 pass** (incl. SSE denies cross-school). Artifact: `evidence/test-runs/2026-09-25-p2-021a-sec008/live-freshness-w1-017.txt`.
4. Independent probe: Oak guardian (`IDS.userOakGuardianAvery`) → SSE+snapshot **200** schoolwide; Pine RCC + Pine school on Oak session → **404** `SESSION_NOT_FOUND`. Artifact: `docs/security/evidence/p2-021a-sec008/guardian-sse-probe.json`.

## Gaps (code-tied; no invented APIs)

1. **SSE/snapshot role gap:** routes call only `resolveActor` — any school member including **guardian** can open the RCC live aggregate. Specs require role tests on subscriptions. **Proposed TASK-P2-021b.**
2. **Export absent:** residual “fail-closed when built”. **Proposed TASK-P2-021c.**
3. **Async workers absent:** residual “fail-closed when built”. **Proposed TASK-P2-021d.** Import HTTP already SEC-005.
4. **WebSocket absent:** OK while SSE is the live channel; future WS must match SSE school+role rules.

## Proposed remediation (for Coordinator — proposed names only)

### Proposed TASK-P2-021b — Backend: SSE/snapshot staff role gate (SEC-008)

- `requireRole` staff live-read set (matrix-aligned; **exclude guardian** / device_adapter) on `GET …/events` and `GET …/snapshot`.
- Negatives: guardian → `ROLE_DENIED`; cross-school still `SESSION_NOT_FOUND`; allowed staff succeed.
- Security re-check before closing the subscription slice of SEC-008.

### Proposed TASK-P2-021c — export school/role/audit (when export is scheduled)

- Do not invent the export API here. When built: school/tenant bind, role gate, audit, Security evidence.

### Proposed TASK-P2-021d — async worker/outbox school scope (when workers land)

- Propagate school/tenant into job context; deny cross-school; Security negatives.

## Explicit non-touches

| Finding | After this task |
|---------|-----------------|
| SEC-004 | **Untouched** (remains open) |
| SEC-015 | **Untouched** (remains open; P2-020c) |
| SEC-016 | **Untouched** (remains open; P2-020c) |

## Claims / non-claims

- **Not** G1 / live-school / production.
- **Not** a severity downgrade.
- **Not** closing SEC-008.
- Local/synthetic only.

## Artifacts

- Handoff: `evidence/handoffs/TASK-P2-021a.md`
- Findings: `docs/security/findings.md` SEC-008; `docs/security/findings/SEC-008.md`
- Evidence: `docs/security/evidence/p2-021a-sec008/`
- Test run: `evidence/test-runs/2026-09-25-p2-021a-sec008/`
