# @rideguard/delegate-web

Delegate mobile-web pickup pass (TASK-P2-005 / RG-012; live mint **P2-011**; approve-before-mint **P2-012**). **ADR-010** Next.js App Router sibling to parent-web / teacher-web.

**Simulated SMS:** product opens an expiring opaque claim URL from SMS. This app has **no real SMS** — use `/d/{claimToken}` demo paths.

## Ports

| App | Port |
|-----|------|
| teacher-web | 3002 |
| parent-web | 3003 |
| **delegate-web** | **3004** |
| cloud-api | 4000 |

## Security (SEC-014 / 015)

- Opaque claim in path only — no student name/DOB in URL or document title
- `Referrer-Policy: no-referrer` + `Cache-Control: no-store` on `/d/*`
- **No service worker** registration; token route unregisters any existing SW
- No ads / analytics scripts
- Minimize child label until demo “possession” access step
- Presentation mint/rotate: **live P2-010** by default (`mockMint: false`); **P2-012** require approve-access before mint/renew; labeled SYNTHETIC mock only as explicit fallback
- Does **not** implement Teacher consume UI (P2-006). Does not call `reserve-release` / `commit-consumption` from the pass UI.

## Live APIs used (P2-010 / P2-012)

| Endpoint | Auth | Use |
|----------|------|-----|
| `GET /health` | — | auto mode probe |
| `GET /v1/claims/:claimToken` | public (opaque claim) | resolve snapshot (`presentation` null) |
| `POST /v1/claims/:claimToken/approve-access` | public | possession step → then client mints |
| `POST /v1/claims/:claimToken/presentations` | public | mint short-TTL QR (**requires prior approve**) |
| `POST /v1/claims/:claimToken/presentations/renew` | public | rotate; **requires prior approve**; prior opaque cannot validate |
| `POST /v1/qr-presentations/validate` | staff | smoke helper only — validation ≠ consumption |

Seed claim: `synth-claim-jordan`.

**Client order (P2-012):** `resolveClaim` = GET only (no mint). `approveAccessStep` = approve-access then presentations. `renewPresentation` needs prior approve (403 `ACCESS_NOT_APPROVED` otherwise).

## Run

```bash
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/ui
npm start -w @rideguard/cloud-api          # :4000
npm run dev -w @rideguard/delegate-web     # :3004
```

Open http://127.0.0.1:3004/d/synth-claim-jordan (or home page for demo states).

## Verify

```bash
npm run typecheck -w @rideguard/delegate-web
npm run build -w @rideguard/delegate-web
npm test -w @rideguard/delegate-web
```

## Env

See `.env.example`. `NEXT_PUBLIC_API_MODE=auto|cloud|synthetic`.
