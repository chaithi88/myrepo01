# App verification notes — RCC Live + TeacherView (TASK-W1-016)

Owner: RG QA. Synthetic Oakridge/Pinecrest only.  
Stage: **simulated**. **G1 not complete.**  
Date: 2026-09-17 (America/Chicago).

## Purpose

Document scripted API + UI verification steps for Live journeys after W1-012 (hold/retain/list/snapshot) and W1-015 (RCC polish). Prefer API harness evidence. Do not fabricate screenshots or browser automation results.

## What WAS automated (this task)

| Area | Method | Suite / command | Result recorded under |
|------|--------|-----------------|------------------------|
| Hold / retain / list batches / snapshot + denials | cloud-api Fastify inject harness | `tests/acceptance/hold-retain-snapshot.test.ts` | `evidence/test-runs/2026-09-17-w1-016-qa-expanded/` |
| Partial pickup disposition visibility (T08-adjacent) | same harness | `tests/acceptance/t08-partial-pickup.test.ts` | same |
| Prior Standard priority failures + T01 | same harness | `tests/acceptance/priority-failures.test.ts`, `t01-standard-single-child.test.ts` | same (re-run green) |
| Reconnect / mid-queue epoch / no stale actuation | SimulatedSignalController + edge fixture | `tests/simulation/reconnect-no-replay.test.ts` | same |

## What WAS NOT browser-automated

| Area | Status | Notes |
|------|--------|-------|
| Playwright / Cypress RCC Live UI journeys | **not-run** | No browser E2E in this task |
| Playwright TeacherView journeys | **not-run** | No browser E2E in this task |
| Visual regression / screenshot capture | **not-run** | Do not invent screenshots |
| Live SSE push | **blocked / N/A** | SSE deferred (W1-012); clients poll snapshot |
| Physical hardware signal actuation | **not-run** | SIMULATED controller only |
| Postgres concurrency / RLS | **not-run** | SQLite harness |

## Supporting unit / smoke (optional, non-authoritative for G1)

If packages are built and local cloud-api is up, these may be run as **supporting** evidence only (not a substitute for QA harness oracles):

```bash
npm test -w @rideguard/rcc
# optional smoke (requires cloud-api on :4000 with W1-012 routes):
CLOUD_API_URL=http://127.0.0.1:4000 npm run smoke -w @rideguard/rcc

npm test -w @rideguard/teacher-web
# optional:
npm run test:integration -w @rideguard/teacher-web
```

Record actual pass/fail in the evidence SUMMARY if executed; otherwise leave as **not-run**.

## Scripted Live journey (API + documented UI)

Use synthetic IDs from `services/cloud-api/src/db/ids.ts` (Oakridge).

### Preconditions

1. `npm run build` (domain, device-adapters, edge, cloud-api as needed).
2. Start API: `npm start -w @rideguard/cloud-api` → `http://127.0.0.1:4000`.
3. Optional UI: `npm run dev -w @rideguard/rcc` (5173), `npm run start:teacher` (3002).
4. Auth: `Authorization: Bearer <userOakRcc|userOakTeacher>` + `X-School-Id: <schoolOak>`; mutations require `Idempotency-Key`.

### Journey A — Hold then snapshot poll (RCC)

1. POST `/v1/sessions` STANDARD + start.
2. POST visit (Alice) → batch → lock → stage.
3. **UI (documented):** RCC Live shows staging batch; staff selects Hold on dismissal or batch.
4. **API oracle:** POST `/v1/dismissals/:id/hold` with `expectedVersion` → `state=held`, `disposition=held`.
5. GET `/v1/sessions/:id/snapshot` → dismissal visible as `held`.
6. Repeat GET with `If-None-Match: <etag>` → **304** (no body churn).
7. Stale hold with old `expectedVersion` → **409 VERSION_CONFLICT** (UI should soft-disable / Refresh per W1-015).
8. Duplicate `Idempotency-Key` → identical replay body (no double transition).

### Journey B — Retain (Teacher + RCC)

1. Stage Bob (or sibling remaining after partial pickup).
2. **UI (documented):** Retain with reason, responsible staff, safe disposition.
3. **API oracle:** POST `/v1/dismissals/:id/retain` → `dismissed_other_method` / `disposition=retained` — **never** `handed_over`.
4. Foreign `responsibleStaffId` (Pine) → **403 CROSS_SCHOOL_DENIED**.
5. Snapshot still lists retained student (visibility for remaining disposition).

### Journey C — Partial pickup (T08-adjacent)

1. One visit with Alice + Bob (sibling/carpool style, synthetic).
2. Stage both; handoff Alice to `handed_over`; retain Bob.
3. Snapshot shows Alice `handed_over` and Bob `dismissed_other_method` simultaneously.
4. **UI (documented):** TeacherView / RCC must not hide the retained sibling; exit gating remains server-authoritative (INV-07).

### Journey D — TeacherView staging / handoff (documented)

1. Teacher acknowledges staging → ready → handoff (Standard: no driver verification).
2. Premature physical handoff before release commit must fail (INV-06) — covered by T01 API suite.
3. Mark held via POST hold when W1-018 Teacher polish lands; until then use API oracle above.

## Cross-school denial checklist

- Pine actor + Oak session list/snapshot/hold → **404** (`SESSION_NOT_FOUND` / `BATCH_NOT_FOUND`).
- Oak actor + Pine `X-School-Id` on `/v1/me` → **403 CROSS_SCHOOL_DENIED** (priority-failures).

## Honesty constraints

- Prefer API harness evidence over UI claims.
- Do not claim browser automation, screenshots, or G1 complete.
- A test not executed is **not-run**, not passed.
