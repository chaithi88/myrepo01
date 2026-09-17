# Engineering handoff

Task ID and requirement IDs: **TASK-P2-012** / **SEC-014** residual — Parent/delegate-web approve-before-mint client order (PD-T4)
Author and reviewer: RG Parent (implementer); reviewer: RG Security (SEC-014 re-check) / RG Coordinator
Repository branch and commit: `task/P2-012-parent-approve-before-mint` — tip = `git rev-parse HEAD` on this branch (parent main `ff7335b` / `ff7335b` — Backend P2-012 integrated)
Specification and contract revisions read: `evidence/handoffs/TASK-P2-012.md` (Backend possession gate + rate-limit); SEC-014; P2-011 live mint handoff

## What is implemented

Reorder **CloudClaimClient** so mint never precedes approve-access:

1. **`resolveClaim`** — `GET /v1/claims/:token` only. Eligible → `presentation: null` (or session cache **only** if already minted this session **after** approve). Does **not** call `POST …/presentations`.
2. **`approveAccessStep`** — `POST …/approve-access` then `POST …/presentations` (mint). Returns snapshot with live presentation (`mockMint: false`).
3. **`renewPresentation`** — `POST …/presentations/renew` only after approve succeeded this session / server `access_approved_at`. On **403 `ACCESS_NOT_APPROVED`**, clears session approve + cached QR and throws mapped error so UI re-shows approve CTA (no silent fail).
4. Error mapping: **403 `ACCESS_NOT_APPROVED`**, **429 `RATE_LIMITED`** → clear `DelegateApiError` messages; SEC-015 redaction retained.
5. **UI** (`DelegatePassView` / `useDelegatePass`): possession CTA before QR when eligible without presentation; renew `ACCESS_NOT_APPROVED` clears QR and surfaces re-approve.
6. **MockClaimClient** aligned to same order (synthetic fallback).
7. Unit tests + `live-smoke-p2-012.ts` (raw mint-without-approve → `ACCESS_NOT_APPROVED` when seed not yet approved).

Banners/comments that said “eligible path mints immediately” updated.

## Files changed

- `apps/delegate-web/src/api/cloudClaimClient.ts`
- `apps/delegate-web/src/api/client.ts` (banners)
- `apps/delegate-web/src/api/mockClaimClient.ts`
- `apps/delegate-web/src/api/seedIds.ts`
- `apps/delegate-web/src/hooks/useDelegatePass.ts`
- `apps/delegate-web/src/components/DelegatePassView.tsx`
- `apps/delegate-web/src/app/page.tsx`
- `apps/delegate-web/README.md`, `package.json`
- `apps/delegate-web/test/cloudClaimClient.test.ts`
- `apps/delegate-web/test/mockClaimClient.test.ts`
- `apps/delegate-web/test/live-smoke-p2-012.ts` (**new**), `live-smoke-p2-011.ts` (wrapper)
- `evidence/handoffs/TASK-P2-012-parent-approve-gate.md`
- `evidence/test-runs/2026-09-17-p2-012-delegate-approve-before-mint/`

**Did not edit cloud-api** (Backend gate already on main).

## How to run / exact verification

```bash
cd /workspace/rideguard-wt-delegate-p2012
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/ui
# fresh sqlite so seed is not already approved:
PORT=4013 CLOUD_SQLITE_PATH=/tmp/rideguard-p2012-delegate-smoke.sqlite \
  CLAIMS_RATE_LIMIT_DISABLED=1 npm start -w @rideguard/cloud-api
npm run typecheck -w @rideguard/delegate-web
npm run build -w @rideguard/delegate-web
npm test -w @rideguard/delegate-web
CLOUD_API_URL=http://127.0.0.1:4013 node --import tsx apps/delegate-web/test/live-smoke-p2-012.ts
```

## Observed results

- typecheck / Next build: **PASS**
- unit tests: **PASS** — **25** (resolve no-mint; approve→mint; renew + ACCESS_NOT_APPROVED / RATE_LIMITED mapping; mock order)
- live smoke (fresh DB `:4013`): resolve eligible `presentation=null`; raw mint → `ACCESS_NOT_APPROVED`; approve+mint `mockMint=false`; renew rotates; validate `valid=true` `consumed=false`; `LIVE_SMOKE_OK`
- BACKLOG status: **not updated** (coordinator-owned)

## Negative evidence

- Eligible resolve does **not** POST presentations
- Mint without prior approve (raw client) → 403 `ACCESS_NOT_APPROVED`
- Renew without approve (mock) → `ACCESS_NOT_APPROVED`; cloud renew 403 clears session so UI can re-approve
- RATE_LIMITED mapped to clear UI message (tokens redacted)

## Security residual (SEC-014 **not** closed)

1. Security must still re-check AB-PD-11 / leakage vs live mint **with** approve-before-mint order.
2. Staff synthetic Bearer = user id (SEC-003) unchanged.
3. Claim token still in URL path (design residual).
4. No G1 / Enhanced / live SMS claim.

**Explicit: no G1. Do not close SEC-014 from this handoff alone.**

## Rollback

- Revert branch tip; prior client minted on resolve (incompatible with Backend possession gate).

## Next owner

- **RG Security:** SEC-014 re-check after Parent approve-before-mint + rate-limit Backend.
- **RG Coordinator:** integrate when green; do **not** mark G1; keep SEC-014 open until Security decision.

## Readiness stage

**simulated** — client order green against synthetic cloud-api seed with Backend P2-012 gate; **not** live-school / G1.
