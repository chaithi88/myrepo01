# Engineering handoff

Task ID and requirement IDs: **TASK-P2-019d** / **TASK-P2-019** (Edge) — Wire `@rideguard/edge` local forwarder auth to signed synthetic tokens (post P2-018 / SEC-003 local); client follow-up only
Author and reviewer: RG Edge (implementer); reviewer: RG Coordinator / RG Security (awareness only — does **not** close SEC-004)
Repository branch and commit: `task/P2-019-edge-signed-token-clients` — implementation `8621e9daea1ab8abeb5983877121931594f2f771`; base main tip `b1e4687594912e84ee20de0c4cdda5106642cb8f`
Worktree (D02 local only): `/workspace/rideguard-wt-edge-p2019`
Specification and contract revisions read: P2-018 / P2-019a–c handoffs; `packages/api-client` mint helpers; cloud-api `AUTH_MODE=signed-synthetic`; owned paths `services/edge`, `packages/device-adapters`, `tests/device-fixtures` only

## What is implemented

- `loadEdgeConfig` resolves `Authorization` Bearer via mint:
  - `EDGE_ACTOR_ID` (default Oakridge RCC seed `userOakRcc`) as JWT `sub`
  - If `EDGE_BEARER_TOKEN` is a compact JWT (3 segments) → use it
  - Else if missing / raw UUID → `resolveLocalSyntheticBearer` / `mintSyntheticToken` from `@rideguard/api-client`
  - **Never** returns raw UUID as Bearer by default
- Edge depends on workspace `@rideguard/api-client` (no mint-algorithm fork)
- Unit tests assert JWT Authorization shape; cloud-api in-process inject uses minted tokens and proves raw UUID → `UNSIGNED_TOKEN_REJECTED`
- Smoke script `npm run smoke:signed-token -w @rideguard/edge` (in-process inject)
- Docs: `services/edge/README.md`, root `.env.example` — `EDGE_ACTOR_ID`, optional JWT `EDGE_BEARER_TOKEN`, `SYNTHETIC_AUTH_*` alignment; LOCAL DEMO ONLY / not OIDC; prefer mint over `AUTH_MODE=legacy-user-id`

### Explicit non-claims

- **Does NOT close SEC-004.** No G1. No OIDC/IdP. Synthetic / local demos only.
- Did **not** edit `services/cloud-api`, `packages/contracts`, `packages/domain`, or `apps/*`.
- Prefer mint over `AUTH_MODE=legacy-user-id` (not used).
- Plate/tag ≠ auth; actuation stays off; no live hardware.

## Files changed

- `services/edge/src/config.ts` — mint resolution (`looksLikeCompactJwt`, `resolveEdgeBearer`, `actorId`)
- `services/edge/src/index.ts` — export helpers
- `services/edge/src/observation-forwarder.ts` — auth comment (Bearer must be signed JWT)
- `services/edge/package.json` — `@rideguard/api-client` dep + `smoke:signed-token`
- `services/edge/test/helpers.ts`, `config.test.ts` (new), `observation-forwarder.test.ts`, `http-server.test.ts`, `signed-token-smoke.ts` (new)
- `services/edge/README.md`
- `.env.example` (edge auth vars)
- `package-lock.json` (workspace link)
- `evidence/handoffs/TASK-P2-019d.md`
- `evidence/test-runs/2026-09-25-p2-019-edge-signed-token-clients/`

## Interfaces and migrations

- None (config-only + deps). No DB / contract changes.

## How to run / exact verification

```bash
cd /workspace/rideguard-wt-edge-p2019
git rev-parse HEAD
npm install
npm run build -w @rideguard/api-client
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/edge
npm run test -w @rideguard/api-client
npm run test -w @rideguard/device-adapters
npm run test -w @rideguard/edge
npm run smoke:signed-token -w @rideguard/edge
```

## Observed results (2026-09-25 CT)

- Implementation: `8621e9daea1ab8abeb5983877121931594f2f771`
- Branch tip: this docs commit (`git rev-parse HEAD` on `task/P2-019-edge-signed-token-clients`); implementation remains `8621e9daea1ab8abeb5983877121931594f2f771`

| Check | Result |
|-------|--------|
| build api-client / domain / device-adapters / edge | **PASS** |
| `npm test -w @rideguard/api-client` | **PASS** (1) |
| `npm test -w @rideguard/device-adapters` | **PASS** (19) |
| `npm test -w @rideguard/edge` | **PASS** (44) incl. config mint + cloud inject raw-reject |
| `npm run smoke:signed-token -w @rideguard/edge` | **EDGE_SIGNED_TOKEN_SMOKE_OK** — raw → `UNSIGNED_TOKEN_REJECTED`; minted `/v1/me` 200; `POST /v1/observations` 202 |

Evidence: `evidence/test-runs/2026-09-25-p2-019-edge-signed-token-clients/`

## Screenshots logs and test artifacts

- `build-api-client.txt`, `build-domain.txt`, `build-device-adapters.txt`, `build-edge.txt`
- `test-api-client.txt`, `test-device-adapters.txt`, `test-edge.txt`
- `smoke-signed-token.txt`

## Negative case and side-effect evidence

- Raw `Bearer <userOakRcc UUID>` against tip cloud-api inject → **401 UNSIGNED_TOKEN_REJECTED** (http-server inject test + smoke).
- Minted Bearer from `loadEdgeConfig` → `/v1/me` 200 and observation ingest 202.
- No `AUTH_MODE=legacy-user-id` used.

## Security privacy and operational implications

- LOCAL DEMO ONLY HMAC mint (same insecure default as cloud-api). Not networked/pilot. Tokens must not be logged (existing SEC-015 practice).
- Does **not** close SEC-004. Does **not** claim G1.

## Known limitations and unresolved decisions

1. SEC-004 remains open (Security owns close) — this is edge client local hardening only.
2. Pre-minted `EDGE_BEARER_TOKEN` is not refreshed/rotated in-process (demo TTL default 86400).
3. Root `.env.example` documents edge mint vars (shared template); cloud-api / apps untouched.

## Rollback and compatibility

- Revert branch commits; temporary emergency: cloud-api `AUTH_MODE=legacy-user-id` (labeled insecure) — prefer remint instead.

## Next owner and concrete next task

- **RG Coordinator**: integrate locally when ready; **do not mark G1**; **do not mark SEC-004 closed**.
- Sibling P2-019 clients (parent/teacher/RCC) already landed separately.

## Readiness stage

**simulated** — local edge ↔ tip signed-synthetic cloud-api green; **not** networked/pilot / G1; SEC-004 remains **open**.

## D02

Local git worktree only under `/workspace/rideguard-wt-edge-p2019`. **No push. No remotes.** Tip stamp: implementation `8621e9daea1ab8abeb5983877121931594f2f771`; branch tip = `git rev-parse HEAD` after stamp commit.

## Tip stamp

- Base main: `b1e4687594912e84ee20de0c4cdda5106642cb8f`
- Implementation: `8621e9daea1ab8abeb5983877121931594f2f771`
- Branch tip: `git rev-parse HEAD` after this stamp commit
