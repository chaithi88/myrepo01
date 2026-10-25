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

Env: `NEXT_PUBLIC_API_BASE_URL`. The app runtime still defaults to `http://127.0.0.1:4000` when it is unset. Tests and scripts have **no fallback** (P2-085u/v):
- `npm run test:integration` requires `NEXT_PUBLIC_API_BASE_URL` pointing at a temp cloud-api with an isolated DB. It refuses `:4000`/`:3002` on loopback and **fails** (no skip) if `/health` is unreachable.
- `npm run seed:demo -- --base-url=http://127.0.0.1:<port>` (or set `NEXT_PUBLIC_API_BASE_URL`) needs an explicit target. Demo targets (`:4000`/`:3002` on loopback) are refused (exit 2, no network call) unless `RIDEGUARD_ALLOW_DEMO_SEED=1` or `--allow-demo-seed` is given.

### Auth (local) — signed synthetic JWT (TASK-P2-019 / post P2-018)

Default cloud-api `AUTH_MODE=signed-synthetic` **rejects** raw `Authorization: Bearer <app_user.id>`
(`UNSIGNED_TOKEN_REJECTED`). TeacherView mints a compact **HS256 JWT** via `src/lib/mintDemoToken.ts`
(LOCAL DEMO ONLY — same insecure default secret / aud / ttl as cloud-api; must match
`SYNTHETIC_AUTH_HMAC_SECRET`, `SYNTHETIC_AUTH_AUD`, `SYNTHETIC_AUTH_TTL_SEC`).

- `Authorization: Bearer <signed synthetic JWT>` (never raw user id)
- `X-School-Id: <school_uuid>`
- Mutations: `Idempotency-Key`

Mint helpers:

```bash
npm run mint-demo-tokens -w @rideguard/teacher-web
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333302
```

Sign in with **Oak Classroom Staff** for staging (ack / ready). Hold/Retain controls require `/v1/me` roles `pickup_staff` or `rcc_operator` (DISMISSAL_HOLD_RETAIN) — **Oak RCC / Pickup** sees Retain on pickup; classroom_staff alone does not. Use **Oak RCC / Pickup** for handoff too.

**Readiness:** simulated local only. Does **not** close SEC-003; no G1 / production OIDC.

## Scripts

| Script | Purpose |
|--------|---------|
| `dev` / `build` / `start` | Next.js |
| `test` | Unit tests (api client helpers + hold/retain) |
| `test:integration` | Live Standard path + hold/retain against cloud-api (skips if down) |
| `typecheck` / `lint` | `tsc --noEmit` |
| `seed:demo` | Create Standard session + staged dismissal (signed JWT) |
| `mint-demo-tokens` | Print LOCAL DEMO signed JWTs for fixture actors |

## Wired mutations (W1-018)

- `POST /v1/dismissals/:id/hold` — Mark held + reason; await server; held stays on board (not collected)
- `POST /v1/dismissals/:id/retain` — reason + responsibleStaffId + safeDisposition → `dismissed_other_method` / disposition retained (never collected)

Brand: official logo at `public/rideguard-kit-logo.png` (copied from `packages/ui/assets/`); tokens from `@rideguard/ui`.

## Remaining gaps

- Enhanced verification / QR UI **implemented (simulated)** against P2-004 APIs (validate / reserve / commit); camera path labeled unavailable in headless — operator-assisted token entry uses the same validate endpoint
- Classroom filter (P2-030b): assignments come from `GET /v1/me` `classroomAssignments`. Dismissal `classroomId` is required to show a student — no local seed-roster classroom. One assignment auto-scopes; two or more without a choice is CLASSROOM_REQUIRED; an unknown room is CLASSROOM_DENIED. See `evidence/handoffs/TASK-P2-030b.md`.


## Enhanced verifier (P2-006, simulated)

When the selected dismissal session is **Enhanced Security Mode**, the pickup workspace shows the Enhanced verifier panel:

1. Operator-assisted opaque QR token → `POST /v1/qr-presentations/validate` (does **not** consume)
2. Optional driver verification write (enhanced_verifier) → `POST /v1/visits/:visitId/driver-verifications`
3. `reserve-release` → `commit-consumption` (pickup_staff) — consume path
4. Existing physical handoff confirm remains separate

Standard Mode leaves this panel hidden; existing Standard handoff path unchanged.

Synthetic Oakridge fixtures: `sessionOakEnhanced`, `visitOakEnhanced`, `delegationJordanActive`. The QR token is **not** a teacher-web fixture (see below).

### QR token entry (P2-093c)

- The pickup operator types or scans the **opaque token shown on the delegate's pass**, from ParentView or the delegate mobile web, into the Enhanced verifier field (`#qr-token`).
- **Nothing is prefilled.** Teacher-web never fills or resets the field to a seed token.
- The typed token survives board reloads, re-snapshots and panel remounts. It clears only when the operator changes the visit or the school (X-School-Id).

### Dev-only demo helpers (OFF by default)

- The "Fill demo token (dev only)" button and the Oak/Jordan shared-outcome banner are **off** by default, and are always off in `next build` / `next start`.
- They render only when **both** of these hold:
  - `NODE_ENV=development` (i.e. `next dev`);
  - `NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS=1`.
- The button's token comes from `NEXT_PUBLIC_RIDEGUARD_DEMO_QR_TOKEN`, supplied by the operator's own environment. With it unset, no button is shown. Even when shown, the button fills the field only when clicked.
- The token value is deliberately not written here. Take it from the delegate's pass, or from the cloud-api seed output (`qrOpaqueTokenJordan`) of your own local/throwaway seed.

```bash
NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS=1 \
NEXT_PUBLIC_RIDEGUARD_DEMO_QR_TOKEN="<opaque token from the pass or your seed output>" \
npx next dev -p <temp port>
```
