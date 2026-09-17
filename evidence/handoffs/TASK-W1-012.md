# Engineering handoff

Task ID and requirement IDs: **TASK-W1-012** — Backend RCC API gaps (hold/retain, GET batches, poll snapshot); unblocks RCC Live gaps from TASK-W1-008 (PRD-002/004/006; specs 03/04/18; domain hold/retain)
Author and reviewer: RG Backend (implementer); reviewer: RG Coordinator / RG QA
Repository branch and commit: `task/W1-012-backend-hold-batches` — implementation `0e6dc6ceef8cdf3ed35eda00bc9ddd7cdea13ddf`; tip after stamp
Specification and contract revisions read: `AGENTS.md`, specs 03/04/18, `packages/domain` batch+studentDismissal, cloud-api batch/dismissal services + routes, OpenAPI skeleton (consume; additive README route table), handoffs TASK-W1-001 / TASK-W1-008 / TASK-W1-009

## What is implemented
- **POST `/v1/dismissals/:dismissalId/hold`** — domain `hold` → `held`; `expectedVersion` + optional `reason`; Idempotency-Key; optimistic versioning.
- **POST `/v1/dismissals/:dismissalId/retain`** — domain `dismiss_other` → `dismissed_other_method` (never collected); requires `reason`, `responsibleStaffId` (school-scoped), `safeDisposition`; audit_event recorded.
- **POST `/v1/batches/:batchId/hold`** — domain `hold` → `held`; optional `reason`.
- **GET `/v1/batches?sessionId=`** — school-scoped batch list (fixes RCC sessionStorage gap).
- **GET `/v1/sessions/:sessionId/snapshot`** — poll aggregate `{session,visits,batches,dismissals,etag,generatedAt}` with `If-None-Match` → 304. **SSE deferred.**
- Domain: `dismiss_other` allowed from mid-flow dismissal states so retain works after staging request.
- Tests: success, cross-school denial, stale version, idempotent replay; evidence under `evidence/test-runs/2026-09-17-w1-012-rcc-api-gaps/`.

## Files changed
- `packages/domain/src/states/studentDismissal.ts`
- `services/cloud-api/src/services/dismissalService.ts` (hold/retain)
- `services/cloud-api/src/services/batchService.ts` (listBatches, holdBatch)
- `services/cloud-api/src/services/snapshotService.ts` (new)
- `services/cloud-api/src/routes/register.ts`
- `services/cloud-api/README.md` (additive route table)
- `services/cloud-api/test/rcc-gaps-w1-012.test.ts` (new)
- `tests/state-machine/studentDismissal.test.ts`, `tests/state-machine/batch.test.ts`
- `evidence/handoffs/TASK-W1-012.md`, `evidence/test-runs/2026-09-17-w1-012-rcc-api-gaps/*`

## Interfaces and migrations
- No DB schema migration; hold/retain reasons stored in `audit_event.reason`.
- No wholesale OpenAPI rewrite; route docs in cloud-api README.
- Auth unchanged: Bearer + `X-School-Id`; mutations require `Idempotency-Key`.
- RG-011 (delegation/QR) not owned.

## How to run
```bash
cd /workspace/rideguard-wt-backend
npm install
npm run build -w @rideguard/domain
npm start -w @rideguard/cloud-api   # http://127.0.0.1:4000
```

## Exact verification commands
```bash
cd /workspace/rideguard-wt-backend
npm test
```

## Observed pass fail blocked or not run results
- `npm test`: **PASS** — domain 20, device-adapters 15, cloud-api 24 (0 fail)
- Postgres concurrency / RLS: **not run** (L01)
- SSE: **not implemented** (deferred by design)

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-w1-012-rcc-api-gaps/npm-test-output.txt`
- `evidence/test-runs/2026-09-17-w1-012-rcc-api-gaps/SUMMARY.txt`

## Negative case and side-effect evidence
- Cross-school list/snapshot/hold → 404 `SESSION_NOT_FOUND` / `BATCH_NOT_FOUND`
- Retain with foreign `responsibleStaffId` → 403 `CROSS_SCHOOL_DENIED`
- Stale hold `expectedVersion` → 409 `VERSION_CONFLICT`
- Duplicate Idempotency-Key on hold → identical replay body

## Security privacy and operational implications
- Synthetic Oakridge/Pinecrest only; no real student data
- Retain cannot mark student collected (`dismissed_other_method` only)
- Signal actuation still proposed-only / edge-owned

## Known limitations and unresolved decisions
- SSE/WebSocket not added; clients should poll snapshot or list endpoints
- Batch `resume_forming` from `held` not HTTP-exposed yet (domain supports it)
- OpenAPI yaml not updated (README additive docs only per constraint)
- RG-011 still deferred

## Rollback and compatibility
- Local branch only; revert listed files; no migrations; no remotes/push (D02)

## Next owner and concrete next task
- **RG RCC**: wire Live UI to `POST …/hold`, `GET /v1/batches?sessionId=`, optional snapshot poll; drop sessionStorage batch cache
- **RG Teacher**: enable Mark held via `POST /v1/dismissals/:id/hold`
- **RG QA**: exercise hold/retain + list + snapshot denial paths against Oakridge seed
- **RG Coordinator**: mark TASK-W1-012 done when satisfied

## Readiness stage
**simulated** / **implemented (local)** — **not** production-ready; not field-tested
