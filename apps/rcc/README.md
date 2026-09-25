# @rideguard/rcc — RideGuard Control Center (Live)

M1 local Live workspace against real `@rideguard/cloud-api`. Synthetic Oakridge fixtures only.

**Readiness:** simulated / implemented (local) — **not** production-ready.

## Stack

- Vite + React + TypeScript (strict)
- `@rideguard/ui` tokens (`tokens.css`)
- Direct HTTP to cloud-api (`http://127.0.0.1:4000`)


## Auth (local synthetic — P2-019 / SEC-003)

**LOCAL DEMO ONLY.** Not production IdP/OIDC.

- Default API mode (`AUTH_MODE=signed-synthetic`): clients must send `Authorization: Bearer <HS256 JWT>` with claims `sub` (app_user id), `aud`, `exp`, `iat`, `syn:true`.
- Raw `Bearer <actor UUID>` → **401 `UNSIGNED_TOKEN_REJECTED`**.
- Browser: Web Crypto mint in `src/api/syntheticAuth.ts` (insecure default secret/aud match API local defaults). Prefer mint over `AUTH_MODE=legacy-user-id`.
- Node smoke: imports `mintSyntheticToken` from `@rideguard/cloud-api/auth/syntheticToken`.
- Tokens go in **headers only** (HTTP + SSE); never query strings.
- Env: `VITE_ACTOR_ID` (JWT subject), optional `VITE_SYNTHETIC_TOKEN`, `VITE_SYNTHETIC_AUTH_HMAC_SECRET`, `VITE_SYNTHETIC_AUTH_AUD`.

## Seeded scenario (Oakridge)

| Entity | ID |
|--------|-----|
| School | `22222222-2222-4222-8222-222222222201` Oakridge Elementary (synthetic) |
| RCC operator | `33333333-3333-4333-8333-333333333301` |
| Teacher | `33333333-3333-4333-8333-333333333302` |
| Student Alice | `44444444-4444-4444-8444-444444444401` |
| Vehicle | `66666666-6666-4666-8666-666666666601` TX SYN001 |
| Lane | `lane-1` |

Flow: open/start session → queue visit → create+lock batch → stage → hold/retain (W1-012) → (sim) handoff path → authorize-exit. **Live freshness (W1-021):** primary transport is SSE `GET /v1/sessions/:id/events` (fetch + ReadableStream with Bearer + `X-School-Id`; no tokens in query). Events: `hello` / `snapshot` / `ping`. Stale banner when `generatedAt` age exceeds `recommendedStaleAfterMs` (default 10000) or SSE disconnect / missed heartbeats; soft-disables high-impact commits until Refresh. Snapshot GET + If-None-Match remains fallback if SSE fails. Manual Refresh force-fetches without If-None-Match and never replays mutations. Brand: navy/teal tokens + official logo.

## Run

```bash
# terminal 1 — API
cd /workspace/rideguard-wt-rcc-p2019
npm install
npm run build -w @rideguard/domain
npm start -w @rideguard/cloud-api   # :4000

# terminal 2 — RCC
npm run build -w @rideguard/ui
npm run dev -w @rideguard/rcc       # :5173
```

Env (optional): `VITE_CLOUD_API_URL`, `VITE_SCHOOL_ID`, `VITE_ACTOR_ID`, `VITE_SYNTHETIC_TOKEN`, `VITE_SYNTHETIC_AUTH_HMAC_SECRET`, `VITE_SYNTHETIC_AUTH_AUD` (see `.env.example`).

Demo six UI states: `?forceState=stale|error|denied|offline|loading|normal` or the Force UI state select.

## Verify

```bash
npm run build -w @rideguard/rcc
npm test -w @rideguard/rcc
CLOUD_API_URL=http://127.0.0.1:4000 npm run smoke -w @rideguard/rcc
```

## Product boundaries

- Standard + Enhanced Security modes only
- No pickup-bay UI
- Vehicle recognition ≠ authorized driver
- Exit via API; UI does not write signal state
- No stale release replay on refresh
