# @rideguard/parent-web — ParentView Today

Local **M2** Parent Today shell (TASK-P2-001 / RG-012). **Simulated / implemented locally — not production-ready. Not Enhanced / G1.**

## Stack (ADR-010)

**Next.js 16** (App Router) matching `apps/teacher-web` and Architect **ADR-010**. Vite was an interim P2-001 slice and has been removed. Reuses `@rideguard/ui` Kit tokens + logo. Consumes existing **cloud-api** — no second backend.

## Live API (P2-002)

Default mode **`auto`**: prefer live cloud-api when `GET /health` succeeds.

| Route | Use |
|-------|-----|
| `GET /v1/me` | Synthetic guardian identity + membership |
| `GET /v1/relationships` | Linked children (family-scoped) |
| `GET /v1/parent/today?schoolDate=` | **Primary Today feed** |
| `GET /v1/invitations` | Guardian sees own pending invites (chips via Today) |

Auth (local demo only): `Authorization: Bearer <app_user.id>`, `X-School-Id`. Stored in **sessionStorage** labeled local-demo (SEC-016). Errors redact Bearer tokens (SEC-015). No service-worker auth cache. No Enhanced QR (SEC-014 N/A).

Seed demo family: **Oakridge Elementary / Avery & Casey Quinn / Jordan & Riley** (synthetic). Pine guardian demos cross-school denial.

Labeled **SYNTHETIC mock** is used only when `NEXT_PUBLIC_API_MODE=synthetic` or auto-fallback if cloud-api is down.

## How to run (cloud-api + parent-web)

```bash
cd /workspace/rideguard-wt-parent
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/ui

# terminal 1 — P2-002-capable cloud-api
npm start -w @rideguard/cloud-api    # http://127.0.0.1:4000

# terminal 2
npm run dev -w @rideguard/parent-web # http://127.0.0.1:3003
```

Sign in as **Avery Quinn** → Today shows Jordan & Riley from live `/v1/parent/today`.  
Try **Pine→Oak (denied)** for `CROSS_SCHOOL_DENIED`.  
Change school date away from `2026-09-17` to exercise empty-day against live plans.

Env: see `.env.example` (`NEXT_PUBLIC_API_MODE`, `NEXT_PUBLIC_CLOUD_API_URL`, `NEXT_PUBLIC_SCHOOL_ID`, `NEXT_PUBLIC_ACTOR_ID`).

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
