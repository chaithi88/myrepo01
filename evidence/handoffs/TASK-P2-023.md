# Engineering handoff

Task ID and requirement IDs: **TASK-P2-023** — Teacher-web freshness/stale indicators + Jordan Enhanced shared outcome for P2-020 integrated demo wave
Author and reviewer: RG Teacher (implementer); reviewer: RG Coordinator / Parent P2-020 / RCC P2-024
Repository branch and commit: `task/P2-023-teacher-freshness-demo` — implementation tip `73b8d887530e7b20d1622de357559d7924c2d3f4`; base `5a5f844df76b6f0fb10eb12111e9982f805ef2bf`
Specification and contract revisions read: `evidence/handoffs/TASK-W1-017.md`; `apps/rcc/src/lib/freshness.ts` + W1-021 SSE adoption; `evidence/handoffs/TASK-P2-024-rcc.md` / `apps/rcc/src/lib/dismissalOutcome.ts`; `evidence/handoffs/TASK-P2-019-teacher.md`; Jordan seed IDs from P2-015

## What is implemented
- Teacher-web freshness helpers mirroring RCC contract (`isSnapshotAgeStale`, `isHeartbeatMissed`, `shouldShowStaleBanner`, `DEFAULT_RECOMMENDED_STALE_AFTER_MS=10000`, `HEARTBEAT_MISS_MULTIPLIER=2`) — unit-tested
- Fetch SSE client (`apps/teacher-web/src/lib/sse.ts`) + `getSessionSnapshot` / `openSessionEvents` on API client (Bearer + X-School-Id; no tokens in query)
- `useLiveBoard` hook: prefer SSE `GET /v1/sessions/:id/events` (hello → snapshot → ping); reconnect budget then poll snapshot fallback (~8s); 1s freshness tick
- Classroom + pickup boards consume live board; **FreshnessBanner** (data age / SSE disconnect) kept **distinct** from **VersionConflictBanner** (VERSION_CONFLICT)
- Last-synced + Refresh affordance on freshness banner; VERSION_CONFLICT copy explicitly not about data age
- Dismissal outcome helper aligned with RCC P2-024 / Parent broad labels:
  - `release_authorized` → domain **Authorized release** · broad **Pickup in progress**
  - `handed_over` → domain **Physical handoff confirmed** · broad **Completed**
  - consume (validate→reserve→commit) ≠ authorize-release ≠ confirm-physical
- Pickup Enhanced shared-outcome panel for Jordan (`data-shared-outcome="jordan-enhanced"`) surfaces domain + broad labels + distinct consume vs dismissal `releaseCommitId`
- Live verified: Jordan validate×2 → reserve → commit → authorize → physical on fresh sqlite seed

### Explicit non-claims
- **No G1.** Simulated local only.
- **display / teacher-mobile:** N/A for this task.
- **SEC-003 untouched** (signed synthetic local mint remains; Security owns close).
- No bay UI. No offline release replay. Standard vs Enhanced only (server-pinned). Classroom vs pickup are roles not modes.
- Validate ≠ consume; physical handoff separate from QR consume.

## Files changed
- `apps/teacher-web/src/lib/freshness.ts`, `sse.ts`, `dismissalOutcome.ts` (new)
- `apps/teacher-web/src/lib/api.ts`, `types.ts`, `actors.ts`
- `apps/teacher-web/src/hooks/useLiveBoard.ts` (new)
- `apps/teacher-web/src/components/FreshnessBanner.tsx` (new)
- `apps/teacher-web/src/app/classroom/page.tsx`, `pickup/page.tsx`
- `apps/teacher-web/test/freshness.test.ts`, `dismissal-outcome.test.ts` (new)
- `apps/teacher-web/package.json` (test script includes new suites)
- `evidence/handoffs/TASK-P2-023.md`
- `evidence/test-runs/2026-09-25-p2-023-teacher-freshness-demo/`

**Not edited:** `services/cloud-api`, `packages/*`, other apps (RCC/Parent untouched; outcome helper duplicated in teacher-web).

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-teacher-p2023
git rev-parse HEAD
npm install
npm run build -w @rideguard/domain
rm -f services/cloud-api/data/rideguard-local.sqlite*
npm start -w @rideguard/cloud-api   # :4000
npm run typecheck -w @rideguard/teacher-web
npm test -w @rideguard/teacher-web
npm run test:integration -w @rideguard/teacher-web
npm run build -w @rideguard/teacher-web
node --import tsx evidence/test-runs/2026-09-25-p2-023-teacher-freshness-demo/jordan-enhanced-live.mjs
```
UI: sign in Oak RCC/Pickup (signed mint), select Enhanced session, paste `synth-qr-opaque-jordan-2026-09-17`, validate→reserve→commit, then Confirm physical on Jordan ready dismissal.

## Observed results (2026-09-25 CT / America/Chicago)
| Check | Result |
|-------|--------|
| typecheck | PASS |
| unit | PASS — **30** tests / 0 fail |
| integration-live | PASS — **6** tests / 0 fail (Standard + Enhanced) |
| next build | PASS (`/`, `/classroom`, `/pickup`) |
| Jordan live script | PASS — `release_authorized` then `handed_over`; consume releaseCommitId ≠ dismissal releaseCommitId |
| SSE sample | PASS — hello → snapshot → ping; `recommendedStaleAfterMs: 10000` |

Evidence: `evidence/test-runs/2026-09-25-p2-023-teacher-freshness-demo/`

## Freshness UX summary
- **Primary:** SSE `/v1/sessions/:sessionId/events` (hello metadata → snapshot board → ping heartbeats)
- **Fallback:** snapshot poll after SSE reconnect budget exhausted
- **Stale when:** age(`generatedAt`) > `recommendedStaleAfterMs` (default 10s) OR SSE disconnected / missed heartbeat (~2× interval) while on SSE transport
- **Banners:** classroom + pickup — FreshnessBanner (age/stream) separate from VersionConflictBanner (mutation VERSION_CONFLICT)
- Poll path: age-only freshness (graceful degrade)

## Jordan Enhanced path
- Live verified against local cloud-api fresh seed
- Outcome shown after physical: domain **Physical handoff confirmed** / broad **Completed** / state `handed_over`
- Intermediate after authorize-handoff: **Authorized release** / **Pickup in progress** / `release_authorized`
- Shared panel match point for Parent/RCC on same student/session

## Residuals / blockers for Parent P2-020 / RCC P2-024
1. Parent tip may still be landing — Teacher surfaces the same domain statuses + Parent-aligned broad labels RCC P2-024 already uses.
2. Fresh sqlite recommended if claim/QR TTLs aged between demos.
3. Camera path remains operator-assisted token entry (same validate API) in headless/simulated.
4. Do **not** mark G1 from this handoff.

## Rollback
- Revert branch commit(s) under `apps/teacher-web` + evidence paths; no schema migrations.

## Next owner
- **RG Coordinator**: integrate when Parent P2-020 ready; stamp board; do not mark G1; display/mobile remain N/A; SEC-003 stays Security-owned.

## Readiness stage
**simulated** — local teacher-web freshness + Jordan Enhanced shared outcome green against tip signed-synthetic API; **not** networked/pilot / G1.

## Tip stamp
Base: `5a5f844df76b6f0fb10eb12111e9982f805ef2bf`
Implementation tip: `73b8d887530e7b20d1622de357559d7924c2d3f4`
(Branch tip = this docs-stamp commit; use `git rev-parse task/P2-023-teacher-freshness-demo`.)
