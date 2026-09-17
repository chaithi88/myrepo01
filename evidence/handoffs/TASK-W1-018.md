# Engineering handoff

Task ID and requirement IDs: **TASK-W1-018** — TeacherView hold/retain polish after Backend W1-012 (wire Mark held + retain against real cloud-api; brand logo/tokens); closes Teacher OPEN hold gap from TASK-W1-009 (PRD-002/006; specs/08; design teacher-classroom-staging + handoff-confirmation)
Author and reviewer: RG Teacher (implementer); reviewer: RG Coordinator / RG QA
Repository branch and commit: `task/W1-018-teacher-hold-polish` — implementation `fa809dc23086654f03d95d9f967167e8049bc61f`; tip `1183490ea16451e1a26b5dbe3359c45388a4efb9`
Specification and contract revisions read: `AGENTS.md`, TASK-W1-009 / TASK-W1-012 / TASK-W1-015 handoffs, `docs/design/screens/teacher-classroom-staging.md`, `handoff-confirmation.md`, RCC `eligibility.ts` + `client.ts` hold/retain (read-only), `services/cloud-api` hold/retain routes (consume only), `packages/ui` tokens + logo asset

## What is implemented
- Wired TeacherView to real W1-012 endpoints on local cloud-api (`http://127.0.0.1:4000`):
  - `POST /v1/dismissals/:id/hold` — body `{ expectedVersion, reason? }`; Idempotency-Key; Bearer + X-School-Id
  - `POST /v1/dismissals/:id/retain` — body `{ expectedVersion, reason, responsibleStaffId, safeDisposition }`
- Classroom: **Mark held** enabled with reason dialog; awaits server; surfaces error / VERSION_CONFLICT / unknown-outcome by idempotency key; refreshes from server state (no optimistic success).
- Classroom + pickup: **Retain (not collected)** dialog collects reason + responsibleStaffId (default signed-in actor) + safeDisposition; retained students stay on board with supervised / not-collected chrome (`dismissed_other_method` / disposition `retained` — never labeled collected / handed_over).
- Eligibility helpers mirror RCC (UI hints only; server authoritative).
- Brand: copied `packages/ui/assets/rideguard-kit-logo.png` → `apps/teacher-web/public/`; header shows logo; consumes `@rideguard/ui` navy `#001C49` / teal `#008B8B` / accent `#00A86B` tokens for held/retained styling.
- Docs: `TWO_MODE_CHECKLIST.md` + README updated — hold wired; Enhanced still M2 stub.
- Unit tests for hold/retain client + eligibility; live integration hold→retain against `:4000`.

## Synthetic Oakridge IDs (from `services/cloud-api/src/db/ids.ts`)
| Key | UUID |
|-----|------|
| schoolOak | `22222222-2222-4222-8222-222222222201` |
| userOakTeacher (classroom_staff) | `33333333-3333-4333-8333-333333333302` |
| userOakRcc (rcc_operator + pickup_staff) | `33333333-3333-4333-8333-333333333301` |
| studentAlice / studentBob | `44444444-4444-4444-8444-444444444401` / `…402` |
| vehicleOak | `66666666-6666-4666-8666-666666666601` |

## Files changed
- `apps/teacher-web/src/lib/api.ts`, `types.ts`, `eligibility.ts` (new)
- `apps/teacher-web/src/components/DismissalCard.tsx`, `AppHeader.tsx`
- `apps/teacher-web/src/components/HoldReasonDialog.tsx`, `RetainDialog.tsx` (new)
- `apps/teacher-web/src/app/classroom/page.tsx`, `pickup/page.tsx`, `globals.css`
- `apps/teacher-web/public/rideguard-kit-logo.png` (copied from packages/ui/assets)
- `apps/teacher-web/test/api-client.test.ts`, `integration-live.test.ts`
- `apps/teacher-web/docs/TWO_MODE_CHECKLIST.md`, `README.md`
- `evidence/handoffs/TASK-W1-018.md`
- `evidence/test-runs/2026-09-17-w1-018-teacher-web/*`

**Not edited (lease):** `services/cloud-api`, `packages/domain`, `packages/contracts`, `packages/ui` source, other apps.

## Interfaces and migrations
- Consumes existing W1-012 HTTP only — **no** cloud-api / domain / contracts edits.
- Auth unchanged: Bearer + `X-School-Id`; mutations `Idempotency-Key`.
- List dismissals DTO may omit `disposition`/`safeDisposition`/`reason` after refresh; UI treats `state === held` / `dismissed_other_method` as authoritative chrome.

## How to run
```bash
cd /workspace/rideguard-wt-teacher2
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/ui
npm start -w @rideguard/cloud-api   # http://127.0.0.1:4000 (must include W1-012)
npm run seed:demo -w @rideguard/teacher-web
npm run dev -w @rideguard/teacher-web     # http://127.0.0.1:3002
```
Sign in as Oak Classroom Staff → acknowledge / ready / Mark held / Retain; Oak RCC/Pickup → handoff or retain leftovers.

## Exact verification commands
```bash
npm run typecheck -w @rideguard/teacher-web
npm run test -w @rideguard/teacher-web
npm run test:integration -w @rideguard/teacher-web
npm run build -w @rideguard/teacher-web
curl -s http://127.0.0.1:4000/health
```

## Observed pass fail blocked or not run results
- Typecheck: **PASS**
- Unit: **9 pass / 0 fail**
- Integration live: **4 pass / 0 fail** (me + Standard handoff + hold→retain never collected)
- Build: **PASS** (routes `/`, `/classroom`, `/pickup`)
- Playwright browser journey: **not run**
- Local cloud-api: reused existing listener on `:4000` (health ok, sqlite)

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-w1-018-teacher-web/typecheck.txt`
- `evidence/test-runs/2026-09-17-w1-018-teacher-web/unit-npm-test.txt`
- `evidence/test-runs/2026-09-17-w1-018-teacher-web/integration-live.txt`
- `evidence/test-runs/2026-09-17-w1-018-teacher-web/build.txt`
- `evidence/test-runs/2026-09-17-w1-018-teacher-web/health.json`
- `evidence/test-runs/2026-09-17-w1-018-teacher-web/SUMMARY.txt`

## Negative case and side-effect evidence
- Offline: mutation buttons disabled; no release queue/replay.
- VERSION_CONFLICT: classroom marks stale + refresh guidance (no optimistic success).
- Retain eligibility rejects `handed_over` with “cannot mark collected”.
- Live retain asserts `dismissed_other_method` + disposition `retained` ≠ `handed_over`.
- Enhanced session: verification UI still stubbed/disabled for M2.

## Security privacy and operational implications
- Synthetic Oakridge IDs/names only.
- Retain cannot mark collected (`dismissed_other_method` only).
- Staging ≠ handoff; hold ≠ collected; retain ≠ collected; roles ≠ modes.

## Known limitations and unresolved decisions
- Enhanced driver/QR verification UI deferred to M2 (stub labeled).
- Classroom “assigned students only” filter deferred (API lists school-scoped dismissals).
- `GET /v1/dismissals` may not echo hold reason / retain disposition fields — UI uses state chips after refresh.
- Logo copied into `public/` (same as RCC); `@rideguard/ui` package exports for assets still Design-owned.
- Not production-ready.

## Rollback and compatibility
- Revert branch commit(s) under `apps/teacher-web` + evidence paths; no schema changes.
