# Engineering handoff

Task ID and requirement IDs: **TASK-W1-017** — Backend live updates with visible freshness for RCC/Teacher (SSE preferred); PRD-002 Live / operator feedback; builds on W1-012 snapshot poll
Author and reviewer: RG Backend (implementer); reviewer: RG Coordinator / RG QA / RG RCC
Repository branch and commit: `task/W1-017-backend-live-freshness` — see git log for full hashes after commit
Specification and contract revisions read: cloud-api README + `snapshotService.ts` (W1-012), AGENTS.md constraints (no RG-011, no production, Architect owns contracts wholesale)

## What is implemented
- **Freshness contract** on `GET /v1/sessions/:sessionId/snapshot` (and SSE `snapshot` payloads):
  - `generatedAt` — ISO when aggregate computed (stale age base)
  - `serverTime` — ISO server wall clock at emit/response
  - `recommendedStaleAfterMs` — **10000**; clients show stale banner when age of `generatedAt` exceeds this
  - `etag` — unchanged from W1-012; `If-None-Match` → 304 still works
- **SSE** `GET /v1/sessions/:sessionId/events` (`text/event-stream`):
  - Auth: Bearer + `X-School-Id` (same school scope as other routes)
  - Events: `hello` (contract metadata) → initial `snapshot` → periodic `ping` heartbeats; additional `snapshot` when etag changes (in-process poll, default 2s)
  - Query: `heartbeatMs` (default 15000), `pollMs` (default 2000), optional `maxDurationMs` (bounded close; used in tests)
- README documents route table + freshness contract for RCC
- Tests: freshness fields, SSE open→hello/snapshot→ping, etag-change update, cross-school denial
- Incidental: clock-proofed three device-fixture `expiresAt` values to 2099 so monorepo `npm test` stays green after wall-clock passed fixture afternoon (not product behavior)

## Files changed
- `services/cloud-api/src/services/snapshotService.ts` — freshness fields
- `services/cloud-api/src/services/sessionEventsService.ts` — **new** SSE stream helper
- `services/cloud-api/src/routes/register.ts` — `GET …/events`
- `services/cloud-api/README.md` — routes + freshness contract; SSE gap closed
- `services/cloud-api/test/live-freshness-w1-017.test.ts` — **new**
- `tests/device-fixtures/two-lane-arrival-exit.json` — expiresAt → 2099 (clock-proof)
- `tests/device-fixtures/missed-exit-feedback.json` — expiresAt → 2099
- `tests/device-fixtures/stale-command.json` — stale-epoch expiresAt → 2099 (so STALE_EPOCH not masked by COMMAND_EXPIRED)
- `evidence/handoffs/TASK-W1-017.md`, `evidence/test-runs/2026-09-17-w1-017-live-freshness/*`

## Interfaces and migrations
- No DB schema migration
- No packages/contracts wholesale rewrite; README additive docs only
- Auth unchanged; mutations unchanged; RG-011 not touched
- No Edge host changes required for this slice (clients may adopt SSE independently)

## How to run
```bash
cd /workspace/rideguard-wt-backend2
npm install
npm run build -w @rideguard/domain
npm start -w @rideguard/cloud-api   # http://127.0.0.1:4000
# SSE example:
# curl -N -H "Authorization: Bearer <oak-rcc-user>" -H "X-School-Id: <oak-school>" \
#   "http://127.0.0.1:4000/v1/sessions/<sessionId>/events"
```

## Exact verification commands
```bash
cd /workspace/rideguard-wt-backend2
npm install
npm run build -w @rideguard/domain
npm test
```
(Also build `@rideguard/device-adapters` if `dist/` missing after clean install.)

## Observed pass fail blocked or not run results
- `npm run build -w @rideguard/domain`: **PASS**
- `npm test`: **PASS** — domain 20, device-adapters 15, cloud-api 28 (0 fail)
- Postgres concurrency / RLS: **not run** (L01)
- Production deploy: **not run** (forbidden)

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-w1-017-live-freshness/npm-test-output.txt`
- `evidence/test-runs/2026-09-17-w1-017-live-freshness/domain-build.txt`
- `evidence/test-runs/2026-09-17-w1-017-live-freshness/SUMMARY.txt`

## Negative case and side-effect evidence
- Cross-school SSE → 404 `SESSION_NOT_FOUND` (same as snapshot)
- Snapshot `If-None-Match` matching etag → 304 (regression check in W1-012 + W1-017 freshness test)
- SSE without `maxDurationMs` stays open until client disconnect (production-local behavior); tests use `maxDurationMs`

## Security privacy and operational implications
- Synthetic Oakridge/Pinecrest only; school-scoped like other routes
- SSE is long-lived connection; heartbeats allow clients to detect stalls and reconnect
- No RG-011 / Enhanced commit protocol expansion

## Known limitations and unresolved decisions
- SSE change detection is **in-process etag poll** (default 2s), not mutation pub/sub across processes
- OpenAPI yaml not updated (README only per Architect-owned contracts constraint)
- Multi-instance / load-balanced SSE fan-out not in scope
- Fixture `expiresAt` clock-proofing is incidental; longer-term fix is scenario-runner `now` from event `at`

## Rollback and compatibility
- Local branch only; revert listed files; no migrations; no remotes/push (D02)
- Polling clients remain compatible; new fields are additive

## Next owner and concrete next task
- **RG RCC / Teacher**: consume SSE `…/events` (or keep polling snapshot); use `recommendedStaleAfterMs` + `generatedAt` for stale banners; reconnect if no `ping` within ~2× heartbeat
- **RG QA**: exercise SSE open/heartbeat/update + denial paths against Oakridge seed
- **RG Coordinator**: optional follow-up to wire fixture clock via scenario-runner `now` instead of far-future expiresAt
