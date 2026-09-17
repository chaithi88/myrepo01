# Engineering handoff

Task ID and requirement IDs: **TASK-W1-015** — RCC Live polish after Backend W1-012 (wire hold/retain, GET batches, snapshot/ETag; drop sessionStorage; brand/logo); unblocks remaining RCC Live gaps from TASK-W1-008 (PRD-002/004/006; specs 03/04/07/18)
Author and reviewer: RG RCC (implementer); reviewer: RG Coordinator / RG QA
Repository branch and commit: `task/W1-015-rcc-polish` — implementation `f71142f0cf8d78364315b8c52bc3e42566dfcb79`; tip after stamp
Specification and contract revisions read: `AGENTS.md`, TASK-W1-012 handoff, `services/cloud-api/src/routes/register.ts` (hold/retain/GET batches/snapshot), `docs/design/screens/rcc-live.md`, `packages/ui` tokens + assets, Oakridge `ids.ts`

## What is implemented
- Wired RCC Live to W1-012 cloud-api endpoints against real `http://127.0.0.1:4000`:
  - `GET /v1/batches?sessionId=`
  - `GET /v1/sessions/:id/snapshot` with `If-None-Match` → honor 304; Refresh force-reconstructs (no If-None-Match)
  - `POST /v1/batches/:id/hold`
  - `POST /v1/dismissals/:id/hold`
  - `POST /v1/dismissals/:id/retain` (reason + responsibleStaffId + safeDisposition)
- Removed `sessionStorage` batch cache workaround; batches come from snapshot / GET list (server-authoritative).
- Soft poll (~8s): snapshot with etag; on change mark **stale** and soft-disable high-impact commits until Refresh (does not auto-apply foreign changes).
- Brand polish: consume updated `@rideguard/ui` tokens (navy `#001C49` header, teal `#008B8B` ACTIVE/links, accent `#00A86B` success/retained); official logo served from `apps/rcc/public/rideguard-kit-logo.png` (copied from `packages/ui/assets/` — package exports do not yet include assets).
- Standard / Enhanced only; no pickup-bay UI; Oakridge synthetic IDs unchanged.
- Tests + smoke extended for list batches, snapshot 304, batch/dismissal hold.

## Files changed
- `apps/rcc/src/api/types.ts`, `client.ts`, `client.test.ts`
- `apps/rcc/src/hooks/useLiveWorkspace.ts`
- `apps/rcc/src/lib/eligibility.ts`, `eligibility.test.ts`
- `apps/rcc/src/components/BatchCard.tsx`, `LiveHeader.tsx`
- `apps/rcc/src/App.tsx`, `styles/global.css`
- `apps/rcc/public/rideguard-kit-logo.png`
- `apps/rcc/scripts/smoke-live.mjs`, `apps/rcc/README.md`
- `evidence/handoffs/TASK-W1-015.md`
- `evidence/test-runs/2026-09-17-rg-rcc-w1012-polish/*`

## Interfaces and migrations
- Consumes existing W1-012 HTTP only — **no** cloud-api / domain / contracts edits.
- Auth unchanged: Bearer + `X-School-Id`; mutations `Idempotency-Key`.
- Snapshot poll is client-side; SSE still deferred (Backend).

## How to run
```bash
cd /workspace/rideguard-wt-rcc
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/ui
npm start -w @rideguard/cloud-api   # http://127.0.0.1:4000 (must include W1-012 routes)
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
- `npm test -w @rideguard/rcc`: **14 pass / 0 fail**
- `npm run smoke -w @rideguard/rcc`: **PASS** (health, me, cross-school 403, GET batches, snapshot + 304, holds, stale 409, handoff path, authorize-exit proposed)
- Playwright browser journey: **not run**
- Retain HTTP path: **wired in UI**; smoke exercises hold (not retain) — retain covered by Backend W1-012 tests
- `@rideguard/ui` package.json asset export: **not added** (Design-owned; RCC copies raster into `public/`)

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-rg-rcc-w1012-polish/build-test-smoke.txt`
- `evidence/test-runs/2026-09-17-rg-rcc-w1012-polish/SUMMARY.txt`

## Negative case and side-effect evidence
- Cross-school me → 403
- Stale lock `expectedVersion: 0` → 409 `VERSION_CONFLICT`
- Snapshot If-None-Match matching etag → 304
- Held students block authorize-exit eligibility hints; server remains authoritative

## Security privacy and operational implications
- Synthetic Oakridge IDs/names only
- Retain cannot mark collected (`dismissed_other_method` only)
- SIGNAL_ACTUATION remains proposed-only / edge-owned

## Known limitations and unresolved decisions
- Batch `resume_forming` from `held` still not HTTP-exposed (Backend gap) — held batches stay held in UI
- SSE/WebSocket not available — 8s poll + manual Refresh
- Logo not exported from `@rideguard/ui` package exports yet (copied into RCC public)
- Enhanced driver-verification UI still minimal
- RG-011 delegation/QR out of scope

## Rollback and compatibility
- Local branch only; revert `apps/rcc` + evidence; no migrations; no remotes/push

## Next owner and concrete next task
- **RG QA**: exercise Live UI hold/retain + stale banner + logo/header tokens against Oakridge seed
- **RG Design** (optional): export `assets/rideguard-kit-logo.png` from `@rideguard/ui` package.json
- **RG Backend** (optional): HTTP `resume_forming` for held batches
- **RG Coordinator**: mark TASK-W1-015 done when satisfied; integrate branch to main

## Readiness stage
**simulated** / **implemented (local)** — **not** production-ready; not field-tested
