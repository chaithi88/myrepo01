# Engineering handoff

Task ID and requirement IDs: **TASK-P2-005 / RG-012** (PRD-003/006/010; specs/05+09+12; design `delegate-qr.md`; SEC-014/015)
Author and reviewer: RG Parent (implementer); reviewer: RG QA / RG Coordinator / RG Security
Repository branch and commit: `task/P2-005-delegate-web` — implementation `6ca601ef48fd7c388c59efea45e13e0ea94e19b3`; branch tip is HEAD after handoff stamps (`git rev-parse HEAD`)
Specification and contract revisions read: ADR-010; `delegate-qr.md`; `parent-create-delegation.md`; OpenAPI `/delegations*` + `/qr-presentations/validate`; cloud-api P2-004 routes; `parent-delegate-threat-slice.md` SEC-014/015; parent-web Next patterns

## What is implemented
- **Next.js 16 App Router** `apps/delegate-web` on port **3004** (ADR-010; match parent-web/teacher-web).
- **Simulated SMS link**: home documents no real SMS; opaque claim paths `/d/{token}` open minimal token-bearing page.
- **States**: expired, revoked, consumed, wrong-window, unavailable, already-in-progress + shared loading/stale/error/denied/offline/normal (`delegate-qr.md`).
- **Rotating QR**: short-TTL presentation mint/renew with prior opaque invalidated — **labeled SYNTHETIC mock** (Backend claim/mint APIs not shipped). `synth-claim-jordan` first presentation uses live seed opaque `synth-qr-opaque-jordan-2026-09-17` for validate smoke.
- **No SW** on token routes (`NoServiceWorker` + unit assertion); `Referrer-Policy: no-referrer`; `Cache-Control: no-store` on `/d/*`; no ads/analytics; generic document title; child label only after demo access step.
- Thin client: live `GET /health`, optional guardian `GET /v1/delegations/:id`, staff `validate` helper for smoke — **does not** call reserve/commit or implement Teacher consume UI (P2-006).
- Synthetic data only; **no G1 / Enhanced readiness claim**; no real SMS.

## Files changed
- `apps/delegate-web/**` (Next app, clients, UI, tests, README)
- `package-lock.json`
- `evidence/handoffs/TASK-P2-005.md`
- `evidence/test-runs/2026-09-17-p2-005-delegate-web/`

## Interfaces and migrations
- Consumes cloud-api HTTP only — **no** cloud-api/contracts edits from Parent.
- Env: `NEXT_PUBLIC_API_MODE` (`auto`|`cloud`|`synthetic`), `NEXT_PUBLIC_CLOUD_API_URL`, `NEXT_PUBLIC_SCHOOL_ID`, `NEXT_PUBLIC_GUARDIAN_ACTOR_ID`, `NEXT_PUBLIC_PRESENTATION_TTL_MS`.

## API endpoints used
| Endpoint | Used how |
|----------|----------|
| `GET /health` | auto mode probe |
| `GET /v1/delegations/:delegationId` | cloud-hybrid grant state for `synth-claim-jordan` |
| `POST /v1/qr-presentations/validate` | smoke only (staff); validation ≠ consumption |

## Gaps (labeled mock / out of scope)
- Public **claim resolve** + **presentation mint/renew** HTTP APIs (SEC-014 Backend) — mock client until Backend ships.
- Teacher **consume** UI / reserve→commit races (P2-006) — not claimed solved beyond Backend P2-004.
- Real SMS delivery adapter (D09).
- `wrong-window` / `already-in-progress` as live server reason codes on validate — UI states via mock; live validate returns grant/QR reason codes from P2-004.

## How to run
```bash
cd /workspace/rideguard-wt-delegate
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/ui
npm start -w @rideguard/cloud-api          # :4000 (P2-004 seed)
npm run dev -w @rideguard/delegate-web     # :3004
# open http://127.0.0.1:3004/d/synth-claim-jordan
```

## Exact verification commands
```bash
npm run typecheck -w @rideguard/delegate-web
npm run build -w @rideguard/delegate-web
npm test -w @rideguard/delegate-web
curl -s http://127.0.0.1:4000/health
curl -s -H "Authorization: Bearer 33333333-3333-4333-8333-333333333306" \
  -H "X-School-Id: 22222222-2222-4222-8222-222222222201" \
  "http://127.0.0.1:4000/v1/delegations/cccc3333-3333-4333-8333-333333333301"
curl -s -X POST -H "Authorization: Bearer 33333333-3333-4333-8333-333333333305" \
  -H "X-School-Id: 22222222-2222-4222-8222-222222222201" \
  -H "Content-Type: application/json" -H "Idempotency-Key: smoke" \
  -d '{"opaqueToken":"synth-qr-opaque-jordan-2026-09-17","visitId":"bbbb2222-2222-4222-8222-222222222211"}' \
  "http://127.0.0.1:4000/v1/qr-presentations/validate"
curl -sI "http://127.0.0.1:3004/d/synth-claim-jordan"
```

## Observed results
- typecheck / build / test: **PASS** (14 unit tests)
- live delegation GET + validate×2: **PASS** (grant stays active)
- delegate-web HTTP headers: **PASS** (no-referrer, no-store, sw-forbidden marker)
- BACKLOG status: **not updated** (coordinator-owned)

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-p2-005-delegate-web/`

## Security privacy and operational implications
- Synthetic only; minimize PII until access step; no tokens in error UI (SEC-015 sanitize)
- Presentation rotate mock enforces invalidate-old locally; production needs Backend mint APIs (SEC-014 remains **open**)
- Not production IdP; not field-tested

## Known limitations
- Claim/mint/renew mock until Backend public claim APIs exist
- Client-side mock session Map is tab-local (demo)
- No browser E2E QR canvas assertion this turn

## Rollback
- Local branch only (D02); revert `apps/delegate-web` + lockfile; no migrations; no push

## Next owner
- **RG Backend**: public claim + presentation mint/renew (SEC-014)
- **RG Teacher (P2-006)**: consume UI via reserve/commit
- **RG QA**: browser E2E vs live seed
- **RG Coordinator**: mark P2-005 done when satisfied; **do not mark G1**

## Readiness stage
**implemented (simulated)** against local cloud-api — **not** production-ready; **not** Enhanced/G1
