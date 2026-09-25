# Engineering handoff

Task ID and requirement IDs: **TASK-P2-019a** / **SEC-003 client follow-up** — parent-web + delegate-web local demos use minted signed synthetic tokens
Author and reviewer: RG Parent (implementer); reviewer: RG Coordinator / RG Security (awareness)
Repository branch and commit: `task/P2-019-parent-signed-token-clients` — tip = `git rev-parse HEAD` on this branch after commit; branch base / merge-base with main at start: **`3c7ce5d1eea2ab0f9c8100e337f7a367eb76dc4a`** (P2-018); rebased onto current main tip at commit time (includes P2-019b teacher + P2-019c RCC)
Worktree (D02 local only): `/workspace/rideguard-wt-parent-p2019`
Specification and contract revisions read: P2-018 handoff; cloud-api README signed-synthetic section; SEC-003; parent/delegate READMEs; P2-011/P2-012/P2-013 approve-before-mint constraints

## What is implemented

- Shared helper package **`@rideguard/api-client`**: `mintSyntheticToken` / `resolveLocalSyntheticBearer` — HS256 compact JWT matching cloud-api algorithm + insecure local HMAC default; labeled LOCAL DEMO ONLY (not OIDC).
- **`apps/parent-web`**: `CloudGuardianApi` sends `Authorization: Bearer <signed-synthetic JWT>` + `X-School-Id` (no raw `app_user.id`). Optional `NEXT_PUBLIC_SYNTHETIC_BEARER` / config `bearerToken` for CLI-minted tokens; otherwise auto-mint per actor via shared helper. Sign-in copy + README + `.env.example` updated. Session storage label `local-demo-signed-synthetic`.
- **`apps/delegate-web`**: claim resolve / approve-access / presentations remain **public** (opaque claim credential). Staff `validatePresentation` smoke uses signed synthetic Bearer for Oak verifier (via helper / optional env). **Approve-before-mint flow preserved** (resolve = GET only → approve-access → mint/renew). README + `.env.example` document mint path.
- Docs clearly label synthetic; **do not** rely on `AUTH_MODE=legacy-user-id`.

### Explicit non-claims

- Does **not** close SEC-003 for networked/pilot.
- No production IdP/OIDC (ADR-006 still proposed).
- teacher-web / RCC / edge clients not in this task scope.
- Did **not** push; D02 local worktree only.

## Files changed

- `packages/api-client/**` (activated scaffold: mint helper + README + compat test)
- `apps/parent-web/src/api/cloudClient.ts`, `types.ts`, `components/SignInPanel.tsx`, `lib/sessionStore.ts`, `package.json`, `next.config.mjs`, `README.md`, `.env.example`, `test/live-smoke-p2-019.ts`
- `apps/delegate-web/src/api/cloudClaimClient.ts`, `client.ts`, `types.ts`, `package.json`, `next.config.mjs`, `README.md`, `.env.example`
- `evidence/handoffs/TASK-P2-019.md`
- `evidence/test-runs/2026-09-25-p2-019-parent-signed-token-clients/`

## How to mint tokens

```bash
# CLI (preferred for curl / env paste)
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333306   # Avery Quinn
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333305   # Oak verifier (staff smoke)

# Or demo auto-mint via @rideguard/api-client (same insecure local secret/aud as cloud-api)
# Optional override: NEXT_PUBLIC_SYNTHETIC_BEARER=<token from CLI>
```

## How to run / verification

```bash
cd /workspace/rideguard-wt-parent-p2019
git rev-parse HEAD
git rev-parse main   # expect 3c7ce5d… (or newer)
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/ui && npm run build -w @rideguard/api-client

# tip cloud-api — AUTH_MODE unset → signed-synthetic default (do NOT set legacy-user-id)
PORT=4019 CLAIMS_RATE_LIMIT_DISABLED=1 CLOUD_SQLITE_PATH=/tmp/rideguard-p2019-parent.sqlite \
  npm start -w @rideguard/cloud-api

npm run typecheck -w @rideguard/api-client
npm test -w @rideguard/api-client
npm run typecheck -w @rideguard/parent-web
npm run typecheck -w @rideguard/delegate-web
npm test -w @rideguard/parent-web
npm test -w @rideguard/delegate-web

CLOUD_API_URL=http://127.0.0.1:4019 node --import tsx apps/parent-web/test/live-smoke-p2-019.ts
CLOUD_API_URL=http://127.0.0.1:4019 node --import tsx apps/delegate-web/test/live-smoke-p2-012.ts
```

## Observed results (2026-09-25 CT)

- Parent tip at verification: see `git rev-parse main` after rebase (P2-018+ teacher/RCC P2-019 already on main)
- api-client mint compat vs Node createHmac: **PASS**
- parent-web typecheck: **PASS**
- delegate-web typecheck: **PASS**
- parent-web unit tests: **PASS** (11)
- delegate-web unit tests: **PASS** (25)
- Live against `:4019` with default signed-synthetic (no legacy):
  - raw Bearer user-id → **401 UNSIGNED_TOKEN_REJECTED**
  - CLI + helper minted → `/v1/me` **200** Avery Quinn
  - `CloudGuardianApi` Today → Jordan & Riley, `dataSource=cloud-api` → **PARENT_LIVE_SMOKE_OK**
  - delegate P2-012 smoke (resolve no mint → ACCESS_NOT_APPROVED → approve+mint → renew → validate) → **LIVE_SMOKE_OK**

## Residuals / Coordinator notes

1. Integrate branch locally when ready; **do not push from agents** (D02).
2. teacher-web / other clients still send raw Bearer until their follow-ups.
3. SEC-003 remains open for networked/pilot; local hardening only.
4. Preserve approve-before-mint — no regression intended on P2-011/P2-013 defaults.

## Rollback

- Revert branch commits; demos would again send raw user-id and need emergency `AUTH_MODE=legacy-user-id` against tip cloud-api (avoid).

## Next owner

- **RG Coordinator**: integrate when ready (local merge); stamp board.
- **RG Teacher / RCC / Edge**: similar mint client updates as needed.
- **RG Security**: SEC-003 networked/pilot residual policy unchanged by this client work.

## Readiness stage

**simulated** — local demos green against tip signed-synthetic cloud-api; not networked/pilot / G1.

## D02

Local git worktree only under `/workspace/rideguard-wt-parent-p2019`. **No push. No CloudAgent/SCM remote integrate.**
