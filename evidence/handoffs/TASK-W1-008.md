# Engineering handoff

Task ID and requirement IDs: **TASK-W1-008 / RG-008** — RCC Live workspace vs real cloud-api (PRD-002/004/006/010; specs 07 RCC; design `rcc-live.md` six states)
Author and reviewer: RG RCC (implementer); reviewer: RG Coordinator / RG QA
Repository branch and commit: `task/W1-008-rcc-live` — see git tip after this handoff commit
Specification and contract revisions read: `AGENTS.md`, `docs/source-package/agents/06_RCC.md`, specs 04/05/07/10/12, `docs/design/screens/rcc-live.md`, `packages/ui` README+tokens, cloud-api README+`ids.ts`+`seed.ts`+`register.ts`, handoffs TASK-W1-001 / TASK-W1-006, template HANDOFF.md

## What is implemented
- Replaced `apps/rcc` scaffold with **Vite + React + TypeScript** Live app (`npm run dev -w @rideguard/rcc`).
- Direct HTTP client to **real** cloud-api at `http://127.0.0.1:4000` (not mock-only routes): health, me, sessions create/start, visits create/list, batches create/lock/stage/authorize-exit, dismissals list + ack/ready/handoff/physical.
- Persistent header: school, dated session, pinned mode text+badge (Standard | Enhanced Security only), cloud health, operator.
- Lane queue cards + batch cards; action chips pending → committed | failed; disabled controls show prerequisite text.
- Six screen states (normal/stale/error/denied/offline/loading) via auto detection + `?forceState=` / Force UI select.
- Version/etag: mutations send `expectedVersion`; conflicts soft-disable high-impact commits until Refresh (refresh reconstructs; no mutation replay).
- Requested vs observed signal panel; exit calls API; UI never writes signal state. Observed stays unknown until edge ack (proposed command shown).
- Hold/retain: **surface-only** from dismissal/batch `held`/`absent` payloads; no client-invented hold authority (cloud-api has no hold mutation route).
- Oakridge seed IDs aligned with `services/cloud-api/src/db/ids.ts` (shared with TeacherView).
- Unit tests (vitest) + `scripts/smoke-live.mjs` API journey including denial + stale conflict.
- No pickup-bay UI/fields.

## Files changed
- `apps/rcc/**` (package, Vite app, API client, Live UI, tests, smoke, README)
- `package-lock.json` (workspace deps for RCC)
- `evidence/handoffs/TASK-W1-008.md`
- `evidence/test-runs/2026-09-17-rg-008-rcc-live/`

## Interfaces and migrations
- Consumes existing cloud-api HTTP only — **no** cloud-api/domain/contracts edits.
- Auth: `Authorization: Bearer <app_user id>`, `X-School-Id`, mutations `Idempotency-Key`.
- Env: `VITE_CLOUD_API_URL` (default `http://127.0.0.1:4000`), `VITE_SCHOOL_ID`, `VITE_ACTOR_ID`.
- Gap: no `GET /v1/batches` — batch cards persisted in `sessionStorage` after create for refresh within browser session.

## How to run
```bash
cd /workspace/rideguard-wt-rcc
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/ui
npm start -w @rideguard/cloud-api   # http://127.0.0.1:4000
npm run dev -w @rideguard/rcc       # http://127.0.0.1:5173
```
Open Live; Open/start session → Queue Oak Family A visit → select → Create+lock → Stage → Advance handoff (sim) → Authorize exit.

## Exact verification commands
```bash
cd /workspace/rideguard-wt-rcc
npm run build -w @rideguard/rcc
npm test -w @rideguard/rcc
CLOUD_API_URL=http://127.0.0.1:4000 npm run smoke -w @rideguard/rcc
```

## Observed pass fail blocked or not run results
- `npm run build -w @rideguard/rcc`: **PASS**
- `npm test -w @rideguard/rcc`: **9 pass / 0 fail**
- `npm run smoke -w @rideguard/rcc`: **PASS** (health, me, cross-school 403, session→visit→lock→stale 409→stage→teacher handoff path→authorize-exit proposed, refresh lists)
- Playwright browser journey: **not run** (smoke + vitest used instead)
- Starting a second cloud-api on :4000: **blocked** EADDRINUSE — reused existing healthy instance
- `docs/delivery/tasks.csv` status: **not updated** — ask coordinator to mark RG-008 / TASK-W1-008 done

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-rg-008-rcc-live/build-test-smoke.txt`
- `evidence/test-runs/2026-09-17-rg-008-rcc-live/SUMMARY.txt`

## Negative case and side-effect evidence
- Cross-school me → 403
- Stale lock `expectedVersion: 0` → 409 `VERSION_CONFLICT`
- Offline / denied / stale banners soft-disable high-impact commits
- Signal observed deliberately not claimed equal to HTTP success when command is `proposed`

## Security privacy and operational implications
- Synthetic Oakridge IDs/names only; no real student data
- Bearer is local synthetic user id (not OIDC)
- SIGNAL_ACTUATION remains proposed-only / edge-owned

## Known limitations and unresolved decisions
- **No hold mutation** in cloud-api routes — UI informational only; document for Backend if product needs RCC hold action
- **No SSE/WebSocket** live push — poll/manual Refresh
- **No GET /v1/batches** — sessionStorage batch cache (visits/dismissals still server-authoritative on refresh)
- Edge observed signal feedback not wired into RCC (requested ≠ observed shown)
- Enhanced driver-verification UI path minimal (status text only; write API exists on Backend W1-006)
- RG-011 delegation/QR not in scope
- Vite chosen over Next for lightweight M1 (ADR stack mentions Next — acceptable per coordinator wave note)

## Rollback and compatibility
- Local branch only; revert `apps/rcc` + lockfile; no migrations; no production deploy

## Next owner and concrete next task
- **RG QA**: run Live UI + smoke against Oakridge seed; exercise forceState banners and stale conflict demo chip
- **RG Backend** (optional): expose `POST .../hold` + `GET /v1/batches?sessionId=` if RCC/Teacher need server-authoritative hold/list
- **RG Edge**: wire observed signal feedback for requested≠observed match path
- **RG Coordinator**: mark TASK-W1-008 / RG-008 done in `docs/delivery/tasks.csv` when satisfied

## Readiness stage
**simulated** / **implemented (local)** — **not** production-ready; not field-tested; not approved for any named production environment
