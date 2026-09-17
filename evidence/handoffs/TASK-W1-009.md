# Engineering handoff

Task ID and requirement IDs: **TASK-W1-009 / RG-009** (PRD-002, PRD-006; TeacherView M1 Standard staging + handoff)
Author and reviewer: RG Teacher (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/W1-009-teacher-staging-handoff` — tip `24f63196c4a6c786feac11c2f04e6cf463e3594b`
Specification and contract revisions read: `AGENTS.md`, `docs/source-package/agents/07_Teacher.md`, `docs/source-package/specs/08_TeacherView_Two_Modes.md` (+ skim 03–05), `docs/design/modes-and-roles.md`, `docs/design/screens/teacher-classroom-staging.md`, `docs/design/screens/handoff-confirmation.md`, `packages/ui` tokens, `services/cloud-api` routes/auth/seed (`ids.ts`)

## What is implemented
- Runnable Next.js 15 (App Router) + React + TypeScript app `@rideguard/teacher-web` replacing the scaffold.
- Talks to **real** local cloud-api at `http://127.0.0.1:4000` (Bearer + `X-School-Id`; mutations use `Idempotency-Key`).
- Synthetic actor sign-in; mode badge from active session (server-pinned; staff cannot toggle mode).
- Classroom workspace: dismissal board with acknowledge + ready; held disabled (API gap).
- Pickup workspace: ready list + short confirmation → authorize release + confirm-physical-handoff.
- Offline banner; mutations blocked offline (no release queue/replay).
- Two-mode checklist: `apps/teacher-web/docs/TWO_MODE_CHECKLIST.md` (Enhanced UI stubbed/disabled for M2).
- Unit tests + live integration test exercising Standard ack → ready → handoff → physical.

## Synthetic Oakridge IDs (from `services/cloud-api/src/db/ids.ts`)
| Key | UUID |
|-----|------|
| schoolOak | `22222222-2222-4222-8222-222222222201` |
| userOakTeacher (classroom_staff) | `33333333-3333-4333-8333-333333333302` |
| userOakRcc (rcc_operator + pickup_staff) | `33333333-3333-4333-8333-333333333301` |
| studentAlice / studentBob | `44444444-4444-4444-8444-444444444401` / `…402` |
| vehicleOak | `66666666-6666-4666-8666-666666666601` |

Demo seed (example run): session `e54592d3-fdf3-41a4-8ce0-d202ee52e6cc`, dismissal `d6799119-50ee-445d-8aac-eeb54ccfb327` (`staging_requested`).

## Files changed
- `apps/teacher-web/**` (Next app, API client, screens, tests, docs, seed script)
- Root `package.json` scripts: `start:teacher`, `test:teacher`, `build:teacher`
- `package-lock.json` (Next/React workspace deps)
- `evidence/handoffs/TASK-W1-009.md`
- `evidence/test-runs/2026-09-17-w1-009-teacher-web/*`

**Not edited (lease):** `services/cloud-api`, `packages/domain`, `packages/contracts`, `packages/ui` source, `apps/teacher-mobile`, `apps/display`.

## Interfaces and migrations
- Consumes existing HTTP: `GET /health`, `/v1/me`, `/v1/sessions`, `/v1/dismissals`, `/v1/visits`, `POST …/acknowledge-staging`, `…/ready`, `…/handoff`, `…/confirm-physical-handoff`.
- No DB migrations. No bay fields.

## How to run
```bash
cd /workspace/rideguard-wt-teacher
npm install
npm run build -w @rideguard/domain
npm start -w @rideguard/cloud-api          # http://127.0.0.1:4000
npm run seed:demo -w @rideguard/teacher-web
npm run dev -w @rideguard/teacher-web     # http://127.0.0.1:3002
# or: npm run start:teacher
```
Sign in as Oak Classroom Staff → acknowledge/ready; sign in as Oak RCC/Pickup → confirm handoff. Mode badge shows Standard/Enhanced from session.

## Exact verification commands
```bash
npm run build -w @rideguard/teacher-web
npm run typecheck -w @rideguard/teacher-web
npm run test -w @rideguard/teacher-web
npm run test:integration -w @rideguard/teacher-web
npm run seed:demo -w @rideguard/teacher-web
curl -s http://127.0.0.1:4000/health
```

## Observed pass fail blocked or not run results
- Build: **pass** (routes `/`, `/classroom`, `/pickup`)
- Typecheck: **pass**
- Unit: **6 pass / 0 fail**
- Integration live: **3 pass / 0 fail** (me + full Standard handoff path on running API)
- Seed demo: **pass**
- Playwright E2E browser: **not run** (node live API integration used instead)
- Local `npm start -w @rideguard/cloud-api`: **EADDRINUSE** — reused existing listener on `:4000` (health ok)

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-w1-009-teacher-web/unit-npm-test.txt`
- `evidence/test-runs/2026-09-17-w1-009-teacher-web/integration-live.txt`
- `evidence/test-runs/2026-09-17-w1-009-teacher-web/build.txt`
- `evidence/test-runs/2026-09-17-w1-009-teacher-web/health.json`
- `evidence/test-runs/2026-09-17-w1-009-teacher-web/SUMMARY.txt`

## Negative case and side-effect evidence
- Offline: UI disables mutation buttons; no background release queue.
- Hold: button disabled with OPEN gap (no `POST …/hold` on cloud-api).
- Enhanced session: verification UI stubbed/disabled banner; backend still enforces verification on handoff.
- Cross-school: actor list includes Pinecrest option; API returns `CROSS_SCHOOL_DENIED` if mismatched (covered by API suite; client surfaces error on sign-in).

## Security privacy and operational implications
- Synthetic IDs/names only; local bearer = app_user id (not OIDC).
- Session storage holds actor + pending idempotency keys for unknown-outcome recovery.
- Photos not implemented; sign-out clears staff sessionStorage.

## Known limitations and unresolved decisions
- **OPEN:** No hold/ready-held HTTP route — Mark held disabled (needs Backend).
- **OPEN:** Classroom “assigned students only” filter — API lists school-scoped dismissals; no teacher-classroom assignment endpoint yet.
- Enhanced driver/QR verification UI deferred to M2 (stub labeled).
- Dual-role seed user absent — workspace switch works when both roles present; demo uses separate actors.
- Not production-ready.

## Rollback and compatibility
- Revert branch / remove `apps/teacher-web` implementation; root scripts are additive.
- Does not change cloud-api schema.

## Next owner and concrete next task
- **RG Coordinator**: integrate `task/W1-009-teacher-staging-handoff` when ready (D02: no remote push from this agent).
- **RG Backend (optional)**: expose `POST /v1/dismissals/:id/hold` with reason if M1 held UX required.
- **RG Teacher (M2)**: Enhanced verification + QR scanner UI on pickup workspace.
- **RG QA (RG-010)**: Standard slice evidence once RCC + Teacher integrated.

## Readiness stage
**implemented** (local simulated staff UI against real local API) — **not** production-ready / not field-tested
