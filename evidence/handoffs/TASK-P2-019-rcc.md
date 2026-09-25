# Engineering handoff

Task ID and requirement IDs: **TASK-P2-019c** / **TASK-P2-019** (RCC) — Wire `apps/rcc` local demos to signed synthetic tokens (post P2-018 / SEC-003 local)
Author and reviewer: RG RCC (implementer); reviewer: RG Coordinator / RG Security (awareness only — does **not** close SEC-003)
Repository branch and commit: `task/P2-019-rcc-signed-token-clients` — implementation `86f4f8625ae90a62ac44d4e61776d19d0753e8ff`; parent tip `3c7ce5d1eea2ab0f9c8100e337f7a367eb76dc4a`
Specification and contract revisions read: P2-018 handoff; `services/cloud-api/src/auth/syntheticToken.ts`; SEC-003 local hardening note; owned path `apps/rcc` only

## What is implemented
- RCC Live HTTP client + SSE send `Authorization: Bearer <HS256 JWT>` minted like P2-018 (`sub`=app_user id, `aud`, `exp`, `iat`, `syn:true`) — **not** raw actor UUID
- Browser helper `apps/rcc/src/api/syntheticAuth.ts`: Web Crypto SubtleCrypto HS256 mint (LOCAL DEMO ONLY); insecure default secret/aud match API (`rideguard-local-insecure-synthetic-hmac-do-not-use-networked` / `rideguard-local`)
- Config: `VITE_ACTOR_ID` as subject; optional `VITE_SYNTHETIC_TOKEN`; optional `VITE_SYNTHETIC_AUTH_HMAC_SECRET` / `VITE_SYNTHETIC_AUTH_AUD`
- Node smoke `scripts/smoke-live.mjs` imports `mintSyntheticToken` from `@rideguard/cloud-api/auth/syntheticToken`; asserts raw Bearer UUID → `UNSIGNED_TOKEN_REJECTED`; SSE uses minted Bearer headers (no tokens in query)
- Smoke handoff/physical steps use Oak RCC actor (`pickup_staff`) after tip SEC-001 role gates (teacher remains for classroom ack/ready)
- Unit tests: JWT shape (3 segments); client no longer asserts `Bearer actor-1` raw id
- Docs: `.env.example`, README auth section

### Explicit non-claims
- **Does NOT close SEC-003.** No G1. No OIDC/IdP. Synthetic local demos only.
- Did **not** edit `services/cloud-api` (consume tip export only).
- Prefer mint over `AUTH_MODE=legacy-user-id` (not used).

## Files changed
- `apps/rcc/src/api/syntheticAuth.ts` (new), `syntheticAuth.test.ts` (new)
- `apps/rcc/src/api/client.ts`, `client.test.ts`, `sse.test.ts`
- `apps/rcc/src/hooks/useLiveWorkspace.ts` (demoDenied reuses minted JWT)
- `apps/rcc/scripts/smoke-live.mjs`
- `apps/rcc/.env.example`, `apps/rcc/src/vite-env.d.ts`, `apps/rcc/README.md`
- `evidence/handoffs/TASK-P2-019-rcc.md`
- `evidence/test-runs/2026-09-25-p2-019-rcc-signed-tokens/`

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-rcc-p2019
git rev-parse HEAD
# Tip API on :4000 with default AUTH_MODE=signed-synthetic
npm run build -w @rideguard/domain && npm run build -w @rideguard/device-adapters && npm run build -w @rideguard/cloud-api
PORT=4000 npm start -w @rideguard/cloud-api
npm run build -w @rideguard/rcc
npm test -w @rideguard/rcc
CLOUD_API_URL=http://127.0.0.1:4000 npm run smoke -w @rideguard/rcc
```

## Observed results (2026-09-25 CT)
- Tip API: raw Bearer UUID → **401 UNSIGNED_TOKEN_REJECTED**; minted JWT → **200 /v1/me**
- `npm run build -w @rideguard/rcc`: **PASS**
- `npm test -w @rideguard/rcc`: **PASS** — 6 files / **34** tests
- `npm run smoke -w @rideguard/rcc`: **SMOKE PASSED** (incl. raw-reject + SSE with signed Bearer)

## Residuals / gaps
1. SEC-003 remains **open** for networked/pilot (Security owns close).
2. Parent / Teacher / Edge / Delegate clients still need parallel P2-019 wiring where raw Bearer remains.
3. Demo HMAC default is insecure by design — local only; never networked.
4. Browser mint is async (SubtleCrypto); client caches first token for process lifetime (no refresh/rotation in demo).

## Rollback
- Revert branch commits; temporary `AUTH_MODE=legacy-user-id` on API only if emergency local debug needed (prefer remint).

## Next owner
- **RG Coordinator**: integrate when ready; **do not mark G1**; **do not mark SEC-003 closed**.
- Sibling P2-019 parent/teacher branches may land separately.

## Readiness stage
**simulated** — local RCC demos green against tip signed-synthetic API; **not** networked/pilot / G1.
