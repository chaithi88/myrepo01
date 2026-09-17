# Engineering handoff

Task ID and requirement IDs: **TASK-W1-021** — RCC Live adopt Backend W1-017 SSE live freshness (replace primary 8s poll); PRD-002 Live / operator feedback; builds on W1-015 snapshot poll + W1-017 SSE contract
Author and reviewer: RG RCC (implementer); reviewer: RG Coordinator / RG QA
Repository branch and commit: `task/W1-021-rcc-sse` — implementation `8cfdfdb83711047010ece8e69e2540a25e27313c` (rebased onto main including W1-019 PGlite + W1-016/018/020)
Specification and contract revisions read: `evidence/handoffs/TASK-W1-017.md`, `sessionEventsService.ts` / `snapshotService.ts` / `register.ts` SSE route, `docs/design/screens/rcc-live.md` stale/offline, prior `useLiveWorkspace` on main

## What is implemented
- **Primary live transport:** fetch-based SSE client (`apps/rcc/src/api/sse.ts`) for `GET /v1/sessions/:sessionId/events` with **Authorization + X-School-Id** headers (no tokens in query; EventSource cannot set custom headers).
- **Events:** `hello` (contract metadata / heartbeatIntervalMs) → `snapshot` (apply full aggregate + freshness) → `ping` (heartbeat activity).
- **Freshness / stale banner:** `lib/freshness.ts` — show stale when age of `generatedAt` exceeds `recommendedStaleAfterMs` (default **10000**) **or** SSE disconnect / missed heartbeats (~2× heartbeat) while on SSE transport; soft-disable high-impact commits while stale.
- **Fallback:** after SSE reconnect budget exhausted → degrade to 8s snapshot GET + `If-None-Match` (age-only stale on poll path).
- **Manual Refresh:** force-fetches snapshot **without** If-None-Match; reconstructs committed state; **never** replays mutations; reconnect does not auto-commit.
- Preserved: Standard/Enhanced only; no bay UI; Oakridge synthetic IDs; brand tokens; hold/retain/GET batches from W1-015.

## Files changed
- `apps/rcc/src/api/sse.ts`, `sse.test.ts` — **new** fetch SSE parser
- `apps/rcc/src/api/client.ts`, `client.test.ts` — `openSessionEvents`
- `apps/rcc/src/api/types.ts` — `serverTime` / `recommendedStaleAfterMs` on snapshot DTO
- `apps/rcc/src/lib/freshness.ts`, `freshness.test.ts` — **new** stale helpers
- `apps/rcc/src/hooks/useLiveWorkspace.ts` — SSE primary + poll fallback + freshness ticker
- `apps/rcc/src/App.tsx` — live transport hint
- `apps/rcc/scripts/smoke-live.mjs` — SSE open + hello/snapshot + freshness fields (`maxDurationMs`)
- `apps/rcc/README.md`
- `evidence/handoffs/TASK-W1-021.md`
- `evidence/test-runs/2026-09-17-rg-rcc-w1021-sse/*`

## Interfaces and migrations
- Consumes existing W1-017 HTTP/SSE only — **no** cloud-api / domain / contracts edits.
- Auth unchanged: Bearer + `X-School-Id` on SSE via fetch headers.

## How to run
```bash
cd /workspace/rideguard-wt-rcc
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/cloud-api
npm start -w @rideguard/cloud-api   # http://127.0.0.1:4000 (must include W1-017 /events)
npm run build -w @rideguard/ui
npm run dev -w @rideguard/rcc       # http://127.0.0.1:5173
```

## Exact verification commands
```bash
cd /workspace/rideguard-wt-rcc
npm run build -w @rideguard/rcc
npm test -w @rideguard/rcc
CLOUD_API_URL=http://127.0.0.1:4000 npm run smoke -w @rideguard/rcc
```

## Observed pass fail blocked or not run results
- `npm run build -w @rideguard/rcc`: **PASS**
- `npm test -w @rideguard/rcc`: **PASS** — 28 pass / 0 fail
- `npm run smoke -w @rideguard/rcc`: **PASS** (health, me, cross-school 403, batches/snapshot/304/holds, **SSE open + hello/snapshot**, freshness fields, authorize-exit)
- Playwright browser journey: **not run**
- Production deploy: **not run** (forbidden)

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-rg-rcc-w1021-sse/build-output.txt`
- `evidence/test-runs/2026-09-17-rg-rcc-w1021-sse/npm-test-output.txt`
- `evidence/test-runs/2026-09-17-rg-rcc-w1021-sse/smoke-output.txt`
- `evidence/test-runs/2026-09-17-rg-rcc-w1021-sse/SUMMARY.txt`

## Negative case and side-effect evidence
- Cross-school me → 403
- Stale lock `expectedVersion: 0` → 409 `VERSION_CONFLICT`
- Snapshot If-None-Match matching etag → 304
- SSE smoke uses `maxDurationMs` to bound stream (avoids hang)
- Unit: SSE HTTP 404 rejects without hang; auth headers present; no token in query

## Security privacy and operational implications
- Synthetic Oakridge IDs only
- Tokens stay in Authorization header (not query string)
- Reconnect / Refresh never auto-replays mutations
- SIGNAL_ACTUATION remains proposed-only / edge-owned

## Known limitations and unresolved decisions
- Quiet session: age of `generatedAt` exceeds 10s without etag-changing snapshot → stale banner until Refresh or next mutation snapshot (per W1-017 contract)
- SSE change detection remains server in-process etag poll (Backend limitation)
- Enhanced driver-verification UI still minimal
- RG-011 out of scope
- Held batch `resume_forming` still not HTTP-exposed (Backend gap)

## Rollback and compatibility
- Local branch only; revert `apps/rcc` + evidence; no migrations; no remotes/push (D02)

## Next owner and concrete next task
- **RG QA**: exercise Live UI SSE connect / stale banner / Refresh / poll fallback against Oakridge seed
- **RG Teacher** (W1-022 if assigned): mirror SSE freshness adoption
- **RG Coordinator**: mark TASK-W1-021 done when satisfied; integrate branch to main

## Readiness stage
**simulated** / **implemented (local)** — **not** production-ready; not field-tested
