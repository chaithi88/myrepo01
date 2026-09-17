# @rideguard/delegate-web

Delegate mobile-web pickup pass (TASK-P2-005 / RG-012; live mint flip **TASK-P2-011**). **ADR-010** Next.js App Router sibling to parent-web / teacher-web.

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
- Presentation mint/rotate: **live P2-010** by default (`mockMint: false`); labeled SYNTHETIC mock only as explicit fallback
- Does **not** implement Teacher consume UI (P2-006). Does not call `reserve-release` / `commit-consumption` from the pass UI.

## Live APIs used (P2-010)

| Endpoint | Auth | Use |
|----------|------|-----|
| `GET /health` | — | auto mode probe |
| `GET /v1/claims/:claimToken` | public (opaque claim) | resolve snapshot (`presentation` null) |
| `POST /v1/claims/:claimToken/approve-access` | public | possession step → minimized `childLabel` |
| `POST /v1/claims/:claimToken/presentations` | public | mint short-TTL QR |
| `POST /v1/claims/:claimToken/presentations/renew` | public | rotate; prior opaque cannot validate |
| `POST /v1/qr-presentations/validate` | staff | smoke helper only — validation ≠ consumption |

Seed claim: `synth-claim-jordan`.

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
