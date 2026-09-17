# Engineering handoff

Task ID and requirement IDs: **TASK-P2-001 / RG-012** (PRD-007 / ParentView; specs/09; design `parentview-today.md`; SEC-015/016 noted)
Author and reviewer: RG Parent (implementer); reviewer: RG Coordinator / RG QA
Repository branch and commit: `task/P2-001-parent-web-today` — implementation `62c3faa7960899ef368aa7ce9b3bb39a94d26464`; branch tip is HEAD after handoff stamps (`git rev-parse HEAD`)
Specification and contract revisions read: `AGENTS.md`, `PARENT_ACTIVATION.md`, `parentview-today.md`, ADR-010 (`docs/architecture/DECISIONS.md` via main @ 74f2203+), OpenAPI `ParentTodayResponse` / relationships / invitations (P2-000), cloud-api P2-002 guardian routes, SEC-015/016 + parent-delegate threat slice skim, teacher-web Next patterns

## What is implemented
- **Next.js 16 App Router** ParentView Today (`apps/parent-web`, port **3003**) per **ADR-010** (Vite interim removed).
- **Live cloud-api** default (`NEXT_PUBLIC_API_MODE=auto`): `GET /v1/me`, `GET /v1/relationships`, **`GET /v1/parent/today`** (primary), invitations visible via Today pending chips. Auth: synthetic Bearer `app_user.id` + `X-School-Id` (local demo).
- Demo actors aligned to **Oakridge Quinn** seed (Avery / Casey / Pine / Pine→Oak denied / RCC role denied) — not Harborview.
- Screen states: normal/stale/error/denied/offline/loading + empty-day / pending-link; Kit brand + logo; privacy footer.
- **sessionStorage** local-demo session (SEC-016); error message Bearer redaction (SEC-015); no SW auth cache; no Enhanced QR/consume (SEC-014 / P2-004 out of scope).
- Labeled **SYNTHETIC mock** only when cloud unreachable or `API_MODE=synthetic` (UI banner on auto-fallback).
- Plan-change / self-report remain stubs (soft-disabled when stale/offline).

## Files changed
- `apps/parent-web/**` (Next app, live client, Quinn seed mock fallback, tests, README)
- `package-lock.json`
- `evidence/handoffs/TASK-P2-001.md`
- `evidence/test-runs/2026-09-17-p2-001-parent-web/`
- Merged `main` (P2-002 + P2-000/ADR-010) into this branch

## Interfaces and migrations
- Consumes cloud-api HTTP only — **no** cloud-api/contracts edits from Parent.
- DTO mapping: OpenAPI / Backend `ParentTodayResponse` → UI `TodaySnapshot` (`mapParentToday.ts`).
- Env: `NEXT_PUBLIC_API_MODE` (`auto`|`cloud`|`synthetic`), `NEXT_PUBLIC_CLOUD_API_URL`, `NEXT_PUBLIC_SCHOOL_ID`, `NEXT_PUBLIC_ACTOR_ID`, optional `NEXT_PUBLIC_SCHOOL_DATE`.
- Delegations OpenAPI remains contract-ahead — **not** implemented in UI beyond status chip slots.

## How to run
```bash
cd /workspace/rideguard-wt-parent
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/ui
npm start -w @rideguard/cloud-api          # :4000 (P2-002 seed)
npm run dev -w @rideguard/parent-web       # :3003
```
Sign in as Avery Quinn → live Today (Jordan & Riley). Pine→Oak demos denial.

## Exact verification commands
```bash
cd /workspace/rideguard-wt-parent
npm run typecheck -w @rideguard/parent-web
npm run build -w @rideguard/parent-web
npm test -w @rideguard/parent-web
curl -s -H "Authorization: Bearer 33333333-3333-4333-8333-333333333306" \
  -H "X-School-Id: 22222222-2222-4222-8222-222222222201" \
  "http://127.0.0.1:4000/v1/parent/today?schoolDate=2026-09-17"
```

## Observed pass fail blocked or not run results
- `typecheck`: **PASS**
- `next build`: **PASS** (Next 16.3.5)
- `npm test`: **PASS** — 11 tests / 0 fail (denied, empty/pending, stale, mapper, SEC-015 sanitize)
- Live Avery `/v1/parent/today`: **HTTP 200**
- Live Pine→Oak: **HTTP 403** `CROSS_SCHOOL_DENIED`
- Browser E2E: **not run** this turn (dev path documented)
- BACKLOG status: **not updated** (coordinator-owned)

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-p2-001-parent-web/` (build, test, typecheck, live-api-smoke, SUMMARY)

## Negative case and side-effect evidence
- Cross-school / wrong-role denial paths (live + synthetic unit)
- Empty-day via non-seed schoolDate (synthetic + UI date control against live)
- Stale soft-disables consequential actions
- Auto-fallback banner when cloud down

## Security privacy and operational implications
- Synthetic Quinn IDs/names only; privacy footer / API `privacyNote`
- Local-demo Bearer in sessionStorage — not production IdP (SEC-016 open for networked hardening)
- No tokens in error UI (SEC-015)
- **Not** Enhanced ready; no QR secrets; no real SMS

## Known limitations and unresolved decisions
- ADR-010 followed (Next); Chandra product confirmation may still be open on Architect side
- Invitation approve/deny is staff-only — Parent UI does not mutate invitations this slice
- Delegation create/consume blocked on P2-004 / SEC-002
- Operating mode badge defaults to Standard school context (Today DTO has no mode field)
- Multi-school membership UI ready but seed guardians are single-school

## Rollback and compatibility
- Local branch only (D02); revert parent-web + lockfile; no migrations; no push

## Next owner and concrete next task
- **RG QA (P2-008)**: browser E2E vs live cloud-api Quinn seed
- **RG Backend (P2-004)**: delegation consume — Parent later wires status only
- **RG Coordinator**: mark P2-001 done in backlog when satisfied

## Readiness stage
**implemented (simulated)** against local cloud-api — **not** production-ready; not field-tested; **not** Enhanced/G1
