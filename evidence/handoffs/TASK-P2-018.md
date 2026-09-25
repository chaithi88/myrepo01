# Engineering handoff

Task ID and requirement IDs: **TASK-P2-018** / **SEC-003** — Signed synthetic auth tokens (local hardening only)
Author and reviewer: RG Backend (implementer); reviewer: **RG Security** (re-check / close ownership) / RG Coordinator
Repository branch and commit: `task/P2-018-sec003-signed-synthetic-tokens` — implementation `f6925dc48a6afbc9c409f16ce6bb3e69d73071a7`; parent tip `ec91fe47be19bb4a5f388fd832ee87bb9ef7d382`; branch tip after stamp `1c0f6f10e7fb876084bab64e9db857d912d3076a`
Specification and contract revisions read: `docs/security/findings.md` SEC-003; `docs/security/findings/SEC-003.md`; ADR-006 (OIDC **proposed** — not implemented); handoff style P2-017

## What is implemented
- Default `AUTH_MODE=signed-synthetic`: `Authorization: Bearer` must be compact **HS256 JWT** (`sub`=app_user.id, `aud`, `exp`, `iat`, `syn: true`) signed with HMAC-SHA256 via Node `crypto` only (no new deps)
- Raw user-id Bearer → **401 `UNSIGNED_TOKEN_REJECTED`**
- Expired / bad signature / wrong `aud` → **401 `INVALID_TOKEN`**
- Membership resolution unchanged after `sub` verified
- Env:
  - `AUTH_MODE` default `signed-synthetic`; opt-in `legacy-user-id` (emergency local debug; labeled)
  - `SYNTHETIC_AUTH_HMAC_SECRET` (documented insecure default for local only)
  - `SYNTHETIC_AUTH_AUD` default `rideguard-local`
  - `SYNTHETIC_AUTH_TTL_SEC` default `86400`
- Mint: `npm run mint-token -w @rideguard/cloud-api -- --sub <app_user_id>`; export `@rideguard/cloud-api/auth/syntheticToken`; seed CLI prints sample token prefixes
- All cloud-api tests mint signed tokens via `test/helpers/authHeaders.ts`
- Focused suite: `test/signed-synthetic-auth-p2-018.test.ts` (raw reject; accept; expired; wrong aud; tampered; wrong secret; legacy opt-in)
- Docs: cloud-api README section; OpenAPI `bearerAuth` note; findings SEC-003 status remains **open** with local hardening note

### Explicit non-claims
- **Does NOT close SEC-003** for networked/pilot (Security re-check + residual policy own close).
- **No G1.** No production OIDC/MFA/SAML. ADR-006 remains **proposed**.
- SEC-004 live actuation unchanged.
- Frontend/edge clients that still send raw `app_user.id` will get `UNSIGNED_TOKEN_REJECTED` until they mint tokens or temporarily set `AUTH_MODE=legacy-user-id` (local emergency only).

## Files changed
- `services/cloud-api/src/auth/syntheticToken.ts` (new), `src/auth/actor.ts`, `src/scripts/mint-token-cli.ts` (new), `src/scripts/seed-cli.ts`, `src/index.ts`, `package.json`, `README.md`
- `services/cloud-api/test/helpers/authHeaders.ts` (new), `test/signed-synthetic-auth-p2-018.test.ts` (new), all prior cloud-api `test/*.test.ts` header helpers
- `packages/contracts/openapi/openapi.yaml` (bearerAuth description)
- `docs/security/findings.md`, `docs/security/findings/SEC-003.md`
- `evidence/handoffs/TASK-P2-018.md`, `evidence/test-runs/2026-09-25-p2-018-sec003-tokens/`

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-backend-sec003
git rev-parse HEAD
git rev-parse main
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
npm run typecheck -w @rideguard/cloud-api
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333301
```

## Observed results
- domain build: **PASS**
- device-adapters build: **PASS**
- cloud-api typecheck: **PASS**
- `npm test` (2026-09-25 CT): **PASS** — domain **24**, device-adapters **19**, cloud-api **108** (incl. P2-018 ×7)

## Negative evidence (API)
- Raw `Bearer <app_user.id>` → `UNSIGNED_TOKEN_REJECTED`
- Expired / wrong aud / tampered / wrong secret → `INVALID_TOKEN`
- Valid signed token → `/v1/me` 200 with `actorId` = `sub`
- `AUTH_MODE=legacy-user-id` still accepts raw id (explicit opt-in only)

## Residuals for Security re-check
1. Independent SEC-003 re-check — **Backend does not close the finding** for networked/pilot.
2. Real IdP/OIDC (ADR-006) + MFA for privileged staff still required before networked evidence.
3. Demo HMAC default is **insecure by design** for local; must not ship with networked exposure.
4. UI/edge/parent clients still construct `Bearer ${actorId}` in several places — follow-up mint integration or temporary legacy mode for those demos.
5. OpenAPI additive description only; Architect wholesale contract ownership unchanged.

## Rollback
- Revert branch commits; set `AUTH_MODE=legacy-user-id` only if emergency local debug needed during rollback.

## Next owner
- **RG Security**: re-check SEC-003; close only with independent evidence + residual policy for networked/pilot.
- **RG Parent / Teacher / RCC / Edge**: mint signed tokens in clients (or document local legacy opt-in).
- **RG Coordinator**: integrate when ready; **do not mark G1**; **do not mark SEC-003 closed** from this handoff alone.

## Readiness stage
**simulated** — local signed-synthetic auth green on fixture; **not** networked/pilot / G1; SEC-003 remains **open** pending Security re-check + IdP path.
