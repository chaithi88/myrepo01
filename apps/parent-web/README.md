# @rideguard/parent-web — ParentView Today

Local **M2** shell for guardian Today (TASK-P2-001 / RG-012). **Simulated / implemented locally — not production-ready.**

## Stack assumption (D08 open)

**Vite + React + TypeScript**, mirroring `apps/rcc`, pending Architect confirmation of D08 (Next.js vs Vite). Do not introduce a second backend — uses cloud-api auth pattern or labeled SYNTHETIC mock.

## Soft dependencies

- **P2-000** (Architect OpenAPI / ADR) and **P2-002** (Backend guardian/Today APIs) may be absent.
- Default **`VITE_API_MODE=synthetic`**: labeled SYNTHETIC mock adapter (Harborview Elementary / Avery Quinn / Jordan & Riley — fictional).
- Optional **`VITE_API_MODE=cloud`**: provisional `GET /v1/guardian/me` and `GET /v1/guardian/today` with `Authorization: Bearer <actorId>` + `X-School-Id` (same as RCC). Expect 404 until Backend lands.

## How to run

```bash
cd /workspace/rideguard-wt-parent   # or this worktree
npm install
npm run build -w @rideguard/ui
npm run dev -w @rideguard/parent-web   # http://127.0.0.1:5174
```

### Mock mode (default)

1. Open http://127.0.0.1:5174
2. Choose **Avery Quinn (demo)** → Sign in
3. See Jordan & Riley only; privacy footer “Fictional — synthetic demo data”
4. Demo actors: pending-link, empty-day, denied
5. **Demo: mark stale** or `?forceState=stale` for stale banner + soft-disabled actions

### Cloud mode (when P2-002 available)

```bash
# terminal 1
npm start -w @rideguard/cloud-api   # http://127.0.0.1:4000
# terminal 2
VITE_API_MODE=cloud npm run dev -w @rideguard/parent-web
```

## Scripts

| Script | Purpose |
|--------|---------|
| `npm run dev -w @rideguard/parent-web` | Vite dev server :5174 |
| `npm run build -w @rideguard/parent-web` | typecheck + production build |
| `npm test -w @rideguard/parent-web` | vitest (denied / empty / stale) |
| `npm run typecheck -w @rideguard/parent-web` | `tsc --noEmit` |

## Product boundaries

- No pickup-bay UI
- Standard / Enhanced shown as **school context only** (not a parent toggle)
- Synthetic data only; Bearer is local demo actor id (not OIDC)
- No real SMS / store submission / production deploy
