# @rideguard/teacher-web

RideGuard **TeacherView** — Next.js (App Router) staff PWA/web for M1 **Standard Mode** classroom staging, hold/retain, and pickup-staff handoff confirmation.

**Not production-ready.** Synthetic data only. Talks to the **real** local `cloud-api` (not disconnected mocks).

## Prerequisites

```bash
# from monorepo root
npm install
npm run build -w @rideguard/domain
npm start -w @rideguard/cloud-api   # http://127.0.0.1:4000 (needs W1-012 hold/retain)
```

## Run TeacherView

```bash
npm run seed:demo -w @rideguard/teacher-web   # optional: session→stage Alice
npm run dev -w @rideguard/teacher-web         # http://127.0.0.1:3002
```

Env: `NEXT_PUBLIC_API_BASE_URL` (default `http://127.0.0.1:4000`).

### Auth (local)

- `Authorization: Bearer <app_user_id>`
- `X-School-Id: <school_uuid>`
- Mutations: `Idempotency-Key`

Sign in with **Oak Classroom Staff** for staging / hold / retain, **Oak RCC / Pickup** for handoff (and retain leftovers).

## Scripts

| Script | Purpose |
|--------|---------|
| `dev` / `build` / `start` | Next.js |
| `test` | Unit tests (api client helpers + hold/retain) |
| `test:integration` | Live Standard path + hold/retain against cloud-api (skips if down) |
| `typecheck` / `lint` | `tsc --noEmit` |
| `seed:demo` | Create Standard session + staged dismissal |

## Wired mutations (W1-018)

- `POST /v1/dismissals/:id/hold` — Mark held + reason; await server; held stays on board (not collected)
- `POST /v1/dismissals/:id/retain` — reason + responsibleStaffId + safeDisposition → `dismissed_other_method` / disposition retained (never collected)

Brand: official logo at `public/rideguard-kit-logo.png` (copied from `packages/ui/assets/`); tokens from `@rideguard/ui`.

## Remaining gaps

- Enhanced verification / QR UI stubbed for M2
- Classroom “assigned students only” filter deferred until API class scope exists
