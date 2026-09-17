# @rideguard/teacher-web

RideGuard **TeacherView** — Next.js (App Router) staff PWA/web for M1 **Standard Mode** classroom staging and pickup-staff handoff confirmation.

**Not production-ready.** Synthetic data only. Talks to the **real** local `cloud-api` (not disconnected mocks).

## Prerequisites

```bash
# from monorepo root
npm install
npm run build -w @rideguard/domain
npm start -w @rideguard/cloud-api   # http://127.0.0.1:4000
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

Sign in with **Oak Classroom Staff** for staging, **Oak RCC / Pickup** for handoff.

## Scripts

| Script | Purpose |
|--------|---------|
| `dev` / `build` / `start` | Next.js |
| `test` | Unit tests (api client helpers) |
| `test:integration` | Live Standard path against cloud-api (skips if down) |
| `typecheck` / `lint` | `tsc --noEmit` |
| `seed:demo` | Create Standard session + staged dismissal |

## Gaps

- No hold mutation API → Mark held disabled
- Enhanced verification / QR UI stubbed for M2
- Classroom “assigned students only” filter deferred until API class scope exists
