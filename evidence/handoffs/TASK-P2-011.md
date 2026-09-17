# Engineering handoff

Task ID and requirement IDs: **TASK-P2-011** — Parent mint flip: delegate-web OFF SYNTHETIC presentation mint onto live P2-010 claim APIs (SEC-014 client side)
Author and reviewer: RG Parent (implementer); reviewer: RG Security (SEC-014 / AB-PD-11 vs live mint) / RG Coordinator / RG QA
Repository branch and commit: `task/P2-011-delegate-live-mint` — tip = `git rev-parse HEAD` on this branch (parent main `2ea2f5f` — P2-010 integrated)
Specification and contract revisions read: OpenAPI `/claims/{claimToken}*` + `DelegatePassSnapshot`; P2-010 handoff; SEC-014; specs/05+09; design `delegate-qr.md`; ADR-010 Next frozen

## What is implemented

- **`CloudClaimClient`** replaces hybrid mock-mint bridge. Implements `DelegatePassApi` against live P2-010:
  - `GET /v1/claims/:claimToken` — resolve (`presentation` always null server-side)
  - `POST /v1/claims/:claimToken/presentations` — mint after eligible resolve (`mockMint: false`)
  - `POST /v1/claims/:claimToken/presentations/renew` — rotate; prior opaque cannot validate
  - `POST /v1/claims/:claimToken/approve-access` — possession step; client keeps cached live QR so QR does not blank
  - `POST /v1/qr-presentations/validate` — optional staff smoke (validate ≠ consume)
- **Default mode:** `NEXT_PUBLIC_API_MODE=auto` (or `cloud`) **prefers live APIs** when `GET /health` succeeds. Banners say **Live cloud** / auto→cloud — **not** “mint still SYNTHETIC”.
- **SYNTHETIC mock:** labeled `MockClaimClient` **only** as explicit fallback (`NEXT_PUBLIC_API_MODE=synthetic` or auto when cloud-api unreachable). Must **not** be the default when cloud-api is up.
- Seed claim: `synth-claim-jordan`. No G1/Enhanced claim. No SW cache. SEC-015 redaction retained. ADR-010 Next unchanged. **Did not edit cloud-api.**

## Default path vs fallback (required clarity)

| Mode | When cloud-api up | Client | Mint source |
|------|-------------------|--------|-------------|
| `auto` (default) | health OK | **CloudClaimClient** | live P2-010 (`mockMint: false`) |
| `cloud` | forced | **CloudClaimClient** | live P2-010 |
| `auto` | health fail | MockClaimClient | labeled SYNTHETIC |
| `synthetic` | ignored | MockClaimClient | labeled SYNTHETIC |

UI `api-mode-banner`: cloud → “Live cloud … P2-010”; synthetic → “SYNTHETIC mock fallback …”.

## Files changed

- `apps/delegate-web/src/api/cloudClaimClient.ts` (**new**)
- `apps/delegate-web/src/api/client.ts` (factory → CloudClaimClient)
- `apps/delegate-web/src/api/types.ts` (`source: 'cloud' | 'synthetic-mock'`)
- `apps/delegate-web/src/api/cloudBridge.ts` (**removed** hybrid mock-mint)
- `apps/delegate-web/src/api/mockClaimClient.ts`, `seedIds.ts` (fallback labeling)
- `apps/delegate-web/src/components/DelegatePassView.tsx`, `src/app/page.tsx`
- `apps/delegate-web/.env.example`, `README.md`, `package.json`
- `apps/delegate-web/test/cloudClaimClient.test.ts`, `test/live-smoke-p2-011.ts`
- `evidence/handoffs/TASK-P2-011.md`
- `evidence/test-runs/2026-09-17-p2-011-delegate-live-mint/`

## Interfaces and migrations

- Consumes existing cloud-api HTTP only — **no** cloud-api / contracts edits.
- Env unchanged keys; semantics: auto/cloud = live claim/mint.

## API endpoints wired

| Endpoint | Used how |
|----------|----------|
| `GET /health` | auto probe |
| `GET /v1/claims/:claimToken` | resolve |
| `POST /v1/claims/:claimToken/approve-access` | access step |
| `POST /v1/claims/:claimToken/presentations` | mint after eligible resolve |
| `POST /v1/claims/:claimToken/presentations/renew` | TTL renew |
| `POST /v1/qr-presentations/validate` | smoke only (≠ consume) |

## How to run / exact verification

```bash
cd /workspace/rideguard-wt-delegate2
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/ui
PORT=4011 npm start -w @rideguard/cloud-api   # or :4000 if free
npm run typecheck -w @rideguard/delegate-web
npm run build -w @rideguard/delegate-web
npm test -w @rideguard/delegate-web
CLOUD_API_URL=http://127.0.0.1:4011 node --import tsx apps/delegate-web/test/live-smoke-p2-011.ts
# open http://127.0.0.1:3004/d/synth-claim-jordan with NEXT_PUBLIC_API_MODE=auto
```

## Observed results

- typecheck / Next build: **PASS**
- unit tests: **PASS** — **22** (includes CloudClaimClient mapping for expired/revoked/consumed + mock fallback)
- live smoke (`:4011`): resolve eligible + mint `mockMint:false`; renew rotates; old opaque `QR_EXPIRED`; new validates; `consumed:false`; client `LIVE_SMOKE_OK`
- BACKLOG status: **not updated** (coordinator-owned)

## Screenshots logs and test artifacts

- `evidence/test-runs/2026-09-17-p2-011-delegate-live-mint/`

## Security privacy and operational implications

- **SEC-014 remains OPEN.** Parent flipped off default SYNTHETIC mint; Security still must re-check leakage checklist / **AB-PD-11 vs live mint** (forwarding, renew replay, referer/analytics/SW, rate-limit residual). **Do not close SEC-014 from this handoff alone.**
- Opaque claim/presentation secrets must not appear in analytics, SW cache, or error UI (SEC-015 sanitize retained; no SW on `/d/*`).
- Synthetic demo only; no real SMS; **no G1**.

## Known limitations / remaining gaps

- Demo mock claim tokens (`demo-claim-*`) only resolve under SYNTHETIC fallback — live cloud knows `synth-claim-jordan` seed.
- Approve-access server response has `presentation: null`; client caches last live opaque so QR stays visible (does not remint on approve).
- Staff validate still synthetic Bearer=user-id (SEC-003).
- Rate-limit / brute-force on public claim resolve is Backend residual (not Parent).

## Rollback

- Revert this branch tip; prior hybrid client used mock mint under cloud banner.

## Next owner

- **RG Security**: SEC-014 / AB-PD-11 re-check against **live** mint path; keep finding **open** until that passes.
- **RG Coordinator**: integrate when Security green; do **not** mark G1; do **not** close SEC-014 from Parent evidence alone.
- **RG QA**: exercise `/d/synth-claim-jordan` with auto mode + cloud-api up; confirm banner is live cloud not SYNTHETIC mint.

## Readiness stage

**simulated** — live mint green against synthetic cloud-api seed; **not** live-school / G1; SEC-014 **open**.
