# @rideguard/parent-web — ParentView Today

Local **M2** Parent Today shell (TASK-P2-001 / RG-012; signed synthetic auth **P2-019**). **Simulated / implemented locally — not production-ready. Not Enhanced / G1.**

## Stack (ADR-010)

**Next.js 16** (App Router) matching `apps/teacher-web` and Architect **ADR-010**. Vite was an interim P2-001 slice and has been removed. Reuses `@rideguard/ui` Kit tokens + logo. Consumes existing **cloud-api** — no second backend.

## Live API (P2-002 / P2-019)

Default mode **`auto`**: prefer live cloud-api when `GET /health` succeeds.

| Route | Use |
|-------|-----|
| `GET /v1/me` | Synthetic guardian identity + membership |
| `GET /v1/relationships` | Linked children (family-scoped) |
| `GET /v1/parent/today?schoolDate=` | **Primary Today feed** |
| `GET /v1/invitations` | Guardian sees own pending invites (chips via Today) |

### Auth — signed synthetic tokens (P2-019 / SEC-003)

cloud-api default `AUTH_MODE=signed-synthetic` rejects raw `Bearer <app_user.id>` (`UNSIGNED_TOKEN_REJECTED`).

Parent-web sends:

- `Authorization: Bearer <signed-synthetic HS256 JWT>` (`sub` = demo actor id, `syn: true`)
- `X-School-Id`

**How to mint**

```bash
# CLI (paste into NEXT_PUBLIC_SYNTHETIC_BEARER if desired)
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333306

# Or let the demo mint automatically via shared helper @rideguard/api-client
# (same insecure local HMAC default as cloud-api — labeled synthetic only)
```

Actor/school selection is stored in **sessionStorage** labeled `local-demo-signed-synthetic` (SEC-016). Errors redact Bearer tokens (SEC-015). No service-worker auth cache. No Enhanced QR (SEC-014 N/A). **Do not** set `AUTH_MODE=legacy-user-id` except emergency local debug.

Seed demo family: **Oakridge Elementary / Avery & Casey Quinn / Jordan & Riley** (synthetic). Pine guardian demos cross-school denial.

Labeled **SYNTHETIC mock** is used only when `NEXT_PUBLIC_API_MODE=synthetic` or auto-fallback if cloud-api is down.

## How to run (cloud-api + parent-web)

```bash
cd /workspace/rideguard-wt-parent-p2019   # or your worktree
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/ui && npm run build -w @rideguard/api-client

# terminal 1 — tip cloud-api (AUTH_MODE=signed-synthetic default; do NOT set legacy)
npm start -w @rideguard/cloud-api    # http://127.0.0.1:4000

# terminal 2
npm run dev -w @rideguard/parent-web # http://127.0.0.1:3003
```

Sign in as **Avery Quinn** → Today shows Jordan & Riley from live `/v1/parent/today`.  
Try **Pine→Oak (denied)** for `CROSS_SCHOOL_DENIED`.  
Change school date away from `2026-09-17` to exercise empty-day against live plans.

Env: see `.env.example` (`NEXT_PUBLIC_API_MODE`, `NEXT_PUBLIC_CLOUD_API_URL`, `NEXT_PUBLIC_SCHOOL_ID`, `NEXT_PUBLIC_ACTOR_ID`, optional `NEXT_PUBLIC_SYNTHETIC_BEARER`).

## Scripts

| Script | Purpose |
|--------|---------|
| `npm run dev -w @rideguard/parent-web` | Next dev :3003 |
| `npm run build -w @rideguard/parent-web` | `next build` |
| `npm test -w @rideguard/parent-web` | node:test (denied / empty / stale / mapper) |
| `npm run typecheck -w @rideguard/parent-web` | `tsc --noEmit` |

## Product boundaries

- No pickup-bay UI; Standard/Enhanced as school context only (not a parent toggle)
- Privacy footer: “Fictional — synthetic demo data”
- Plan-change / self-report buttons are stubs (soft-disabled when stale/offline)
