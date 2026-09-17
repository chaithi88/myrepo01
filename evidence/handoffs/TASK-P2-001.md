# Engineering handoff

Task ID and requirement IDs: **TASK-P2-001 / RG-012** (PRD-007 family / ParentView related; specs/09; design `parentview-today.md`)
Author and reviewer: RG Parent (implementer); reviewer: RG Coordinator / RG QA
Repository branch and commit: `task/P2-001-parent-web-today` — implementation `9e771af334e00ca2d308c509807b109877de33f0`; branch tip is HEAD after handoff stamps (run `git rev-parse HEAD`)
Specification and contract revisions read: `AGENTS.md`, `evidence/status/PARENT_ACTIVATION.md`, `docs/design/screens/parentview-today.md`, `docs/delivery/OPEN_DECISIONS.md` (D08), specs skim 09/05/04/10/12, `apps/rcc` client patterns, `packages/ui`, HANDOFF template; Architect/Backend worktrees checked — P2-000/P2-002 not landed yet (still board tip `52de941`)

## What is implemented
- Replaced `apps/parent-web` scaffold with **Vite + React + TypeScript** ParentView Today shell (`npm run dev -w @rideguard/parent-web` → http://127.0.0.1:5174).
- **Synthetic guardian sign-in** (local demo): actor picker (Avery Quinn linked; Casey pending-link; Sam empty-day; unrelated denied). Auth pattern mirrors RCC: `Authorization: Bearer <actorId>`, `X-School-Id`.
- **Today view** shows only linked/authorized children for the selected guardian (Harborview / Jordan & Riley for Avery).
- **Brand**: `@rideguard/ui` tokens + official raster logo in chrome.
- **Screen states**: normal, stale, error, denied, offline, loading + empty-day / pending-link content kinds per design matrix; `?forceState=` and Force UI select; Demo mark-stale soft-disables consequential actions.
- **Privacy footer**: “Fictional — synthetic demo data”.
- **No pickup-bay UI**. Standard/Enhanced shown as school context badge only (not a parent toggle).
- **API**: thin `GuardianTodayApi` interface + **labeled SYNTHETIC mock adapter** (default) + provisional cloud client (`GET /v1/guardian/me`, `GET /v1/guardian/today`) for swap when P2-002 lands.
- Unit tests: denied (wrong guardian / wrong school), empty/pending-link, stale banner copy + soft-disable, Today content mapping.

## Files changed
- `apps/parent-web/**` (package, Vite app, API client/mock, UI, tests, README, public logo)
- `package-lock.json` (workspace deps for parent-web)
- `evidence/handoffs/TASK-P2-001.md`
- `evidence/test-runs/2026-09-17-p2-001-parent-web/`

## Interfaces and migrations
- **No** edits to `services/cloud-api`, `packages/contracts`, or other agents’ owned paths.
- Provisional cloud paths (pending Architect P2-000): `/v1/guardian/me`, `/v1/guardian/today?schoolId=`.
- Env: `VITE_API_MODE` (`synthetic` default | `cloud`), `VITE_CLOUD_API_URL` (default `http://127.0.0.1:4000`), `VITE_SCHOOL_ID`, `VITE_ACTOR_ID`.
- Synthetic Harborview IDs live in `apps/parent-web/src/api/syntheticSeed.ts` (distinct from Oakridge M1 seed).

## How to run
```bash
cd /workspace/rideguard-wt-parent
npm install
npm run build -w @rideguard/ui
npm run dev -w @rideguard/parent-web
# open http://127.0.0.1:5174 — Sign in as Avery Quinn (SYNTHETIC mock)
```

Optional cloud (expect 404 until P2-002):
```bash
npm start -w @rideguard/cloud-api
VITE_API_MODE=cloud npm run dev -w @rideguard/parent-web
```

## Exact verification commands
```bash
cd /workspace/rideguard-wt-parent
npm run build -w @rideguard/parent-web
npm test -w @rideguard/parent-web
npm run typecheck -w @rideguard/parent-web
```

## Observed pass fail blocked or not run results
- `npm run build -w @rideguard/parent-web`: **PASS** (tsc + vite build)
- `npm test -w @rideguard/parent-web`: **PASS** — 17 tests / 4 files
- `npm run typecheck -w @rideguard/parent-web`: covered by build
- Manual browser smoke: **not run** in this agent turn (dev server + vitest used); UI path documented in README
- Real guardian cloud-api routes: **blocked / absent** — P2-002 not merged; mock mode used
- `docs/delivery/BACKLOG.md` status: **not updated** (coordinator-owned) — note here only: Parent recommends **implemented (simulated)** for P2-001

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-p2-001-parent-web/build.txt`
- `evidence/test-runs/2026-09-17-p2-001-parent-web/test.txt`
- `evidence/test-runs/2026-09-17-p2-001-parent-web/SUMMARY.txt`

## Negative case and side-effect evidence
- Unrelated actor → 403 `RELATIONSHIP_DENIED`; empty schools on me
- Wrong school id → denied
- Pending guardian → `pendingLink` + zero children (no fake roster)
- Empty-day actor → `emptyDay` + `no_plan` status
- Stale → banner title “Today's plan may be out of date” + consequential actions disabled

## Security privacy and operational implications
- Synthetic/fictional names and UUIDs only; footer labels demos
- Bearer is local synthetic actor id (SEC-003 local pattern) — not OIDC; do not cache secrets
- No real SMS, no store submission, no production deploy
- Cloud mode must not be claimed working until Backend routes exist

## Known limitations and unresolved decisions
- **D08 open**: chose Vite+React+TS mirroring RCC — **Architect must confirm** vs Next.js (specs/02). Documented for P2-000.
- **P2-000 / P2-002 soft deps unmet**: OpenAPI guardian routes and cloud-api seed family not available; UI uses SYNTHETIC mock with swappable interface.
- Plan-change / self-report buttons are UI stubs (disabled when stale/offline); mutations not wired.
- No SSE/live push for parent Today; stale timer is client-side demo (45s) + manual mark-stale.
- Multi-school switcher UI present but synthetic seed has single Harborview school.
- Delegation/carpool chips not populated in seed (status slots exist for later).
- Do not claim G1 Enhanced / production readiness.

## Rollback and compatibility
- Local branch only (D02); revert `apps/parent-web` + lockfile; no migrations; no remote push

## Next owner and concrete next task
- **RG Architect (P2-000)**: confirm D08 (Vite OK?) and publish OpenAPI for `/v1/guardian/*` aligned with this client’s DTOs
- **RG Backend (P2-002)**: implement guardian relationship + Today read APIs + Harborview (or mapped) synthetic seed; Parent will flip `VITE_API_MODE=cloud`
- **RG QA (P2-008 later)**: browser E2E against mock then cloud
- **RG Coordinator**: mark TASK-P2-001 done in backlog when satisfied; do not edit BACKLOG from this handoff

## Readiness stage
**implemented (simulated)** — **not** production-ready; not field-tested; not approved for any named production environment
