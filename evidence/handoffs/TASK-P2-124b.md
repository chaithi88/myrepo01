# TASK-P2-124b — RCC real-API fixture repair (seven QA P2-126 failures)

**Owner:** RCC  
**Branch:** `task/P2-124b-rcc-realapi-fixtures`  
**Worktree:** `/workspace/rideguard-wt-rcc-p2124b`  
**Base:** `880c6f1d` (main)  
**Local only — no push.** Demo / ports **4000**, **5173**, **5432** untouched. No server/product/role changes. `tests/acceptance` not edited. `userOakRcc` not elevated.

## a2227ecb parity check

At worktree create (base `880c6f1d`):

| Compare | Result |
|--------|--------|
| `git diff a2227ecb -- apps/rcc` | **empty** (apps/rcc identical to a2227ecb) |
| `git diff a2227ecb` (full tree) | Only P2-120c docs/contracts: `ARCHITECTURE_STATUS.md`, `TASK-P2-120c.md`, `openapi.yaml`, `validate-schemas.mjs` |

Coordinator claim “code same as a2227ecb” holds for **apps/rcc** (the RCC surface under repair). Full main tip differs only by P2-120c contract prose.

## Throwaway TCP PG

- initdb via `tests/acceptance/p2-085/throwaway-pg.sh`
- Root: `/tmp/rg-rcc-p2124b-pg`
- User: `rg_rcc_p2124b`
- Listen: `127.0.0.1:41777` (OS-assigned free port; **not** 5432)
- `RG_QA_PG_ADMIN_URL=postgresql://rg_rcc_p2124b:***@127.0.0.1:41777/postgres`

## Repro (before fix) — QA’s seven cases on TCP pg

Exact per-file shape from QA matrix (`npm test -w @rideguard/rcc -- realapi/<file> --maxWorkers=1`), run here with `CLOUD_DB_DRIVER=pg` + fresh migrated DB on :41777.

| # | File / case | Actual failure |
|---|-------------|----------------|
| 1 | p2048c — “a normal visit still hands off through the same helper” | `AUTHORIZATION_INVALID` / “No committed release authorization…” |
| 2 | p2096 area 1 — guardian Enhanced, no delegation | expected `AUTHORIZATION_INVALID`, got `DRIVER_VERIFICATION_REQUIRED` |
| 3 | p2118r — handoff ALREADY_CONSUMED | same AUTHORIZATION_INVALID in `releasedInSessionA` |
| 4 | p2118r — confirm-physical ALREADY_CONSUMED | same |
| 5 | p2118r — control different school date | same |
| 6 | p2118r2 F1 — confirm-physical Advance disabled | same in `releasedInSessionA` |
| 7 | p2118r2 F1 — handoff Advance disabled | same |

Logs: `evidence/test-runs/2026-11-07-p2-124b-rcc/repro-before/`.

## Root causes and fixes (all fixture-only)

Decisions: `/workspace/rideguard-coord/CHANDRA_DECISIONS_2026-11-07.md`.

### 1. p2048c VISIT_DISASSOCIATED control (“normal visit still hands off”) — **PASS**

- **Cause:** Standard session handoff after C1 (item **2**) requires a recorded eligible `visit_party`. Fixture had visit+dismissal for Carol (Pine student) with **no** party / Oak relationship.
- **Fix:** Use Oak `studentJordan` + seeded Avery relationship; insert test-local `visit_party` (same pattern as p2096; no guardian-arrival). Refusal case for VISIT_DISASSOCIATED unchanged.
- **Superseded?** No.

### 2. p2096 area 1 — **PASS**

- **Cause:** NF-14 / PF-2 (items **12** / **5**): `driver_verification.person_ref` was placeholder `'driver-p2096'`, not the validated pickup person (`GUARDIAN`). `boundDriverVerification` failed → check order yields `DRIVER_VERIFICATION_REQUIRED` before `AUTHORIZATION_INVALID`.
- **Fix:** Set `person_ref` to `GUARDIAN` (the visit_party guardian). Pre-commit refusal stays `AUTHORIZATION_INVALID`; post-commit handoff still 200. Assertion codes and “nothing written” on refusal unchanged.
- **Superseded?** No.

### 3–5. p2118r (three cases) — **PASS**

- **Cause:** C1 (item **2**): `releasedInSessionA` and later Standard handoffs had no eligible party. Alice/Bob/Carol also lacked Oak Avery relationships in seed.
- **Fix:** Add `recordEligibleGuardianParty` (ensure Oak Avery relationship if missing + insert `visit_party`). Call from `releasedInSessionA`, session-B ready handoff (so C1 is satisfied and `ALREADY_CONSUMED` is reached), and control date-B visit. Guardrail assertions (no guardian-only / reserve / exception resolve) unchanged; expected `ALREADY_CONSUMED` codes unchanged.
- **Superseded?** No. Item **15** (one active session / closed same-date fixture) already present from P2-123d; left as-is.

### 6–7. p2118r2 F1 (two cases) — **PASS**

- **Cause:** Same C1 gap in `releasedInSessionA` / session-B ready handoff (Riley/Jordan).
- **Fix:** Same helper as p2118r; party on session A and on session-B ready row. Confirm-physical legacy row still hits `ALREADY_CONSUMED` first (no party required on that path).
- **Superseded?** No.

## Product defects

**None found.** All seven were fixture setup predating Nov 7 C1 / NF-14 / PF-2 decisions. No RCC or server product code changed.

## Verification (America/Chicago)

| Driver | Command | Passed | Failed | Skipped | Not-run | CT window (approx) | rc |
|--------|---------|--------|--------|---------|---------|--------------------|----|
| TCP pg realapi (official harness) | `RG_QA_PG_ADMIN_URL=… bash tests/acceptance/p2-108h/rcc-realapi-pg.sh …` with `RUN_ALL_REALAPI=1` | **77** tests / **11** files | 0 | 0 | 0 | 17:08:34–17:09:05 CST | 0 |
| QA exact 4 files (TCP pg) | `npm test -w @rideguard/rcc -- realapi/<f> --maxWorkers=1 --reporter=json` | all 4 files green (10+10+5+4) | 0 | 0 | 0 | ~17:09–17:10 CST | 0 |
| sql.js realapi | `vitest run realapi` + `RUN_ALL_REALAPI=1` | **77** / 11 files | 0 | 0 | 0 | 17:09:09–17:09:11 CST | 0 |
| unit `src` | `vitest run src` | **261** / 26 files | 0 | 0 | 0 | 17:09:14–17:09:20 CST | 0 |
| unit full | `vitest run` | **338** / 37 files | 0 | 0 | 0 | 17:09:20–17:09:25 CST | 0 |
| tsc | `npx tsc --noEmit` (apps/rcc) | clean | — | — | — | 17:09:25 CST | 0 |

Evidence root: `evidence/test-runs/2026-11-07-p2-124b-rcc/`  
(`repro-before/`, `repro-after/`, `realapi-tcp-pg/`, `realapi-sqljs.log`, `unit-src.log`, `unit-full.log`, `tsc.log`, `qa-exact-commands/`).

## Demo / ports confirmation

Before and after: `127.0.0.1:4000`, `:5173`, `:5432` still listening (demo node + demo postgres). Throwaway only on `:41777`. No demo process restarted or reconfigured.

## Files changed

- `apps/rcc/realapi/p2048c.realapi.test.ts`
- `apps/rcc/realapi/p2096.realapi.test.ts`
- `apps/rcc/realapi/p2118r.realapi.test.ts`
- `apps/rcc/realapi/p2118r2.realapi.test.ts`
- `evidence/handoffs/TASK-P2-124b.md`
- `evidence/test-runs/2026-11-07-p2-124b-rcc/**`


## Commit

- Tip: `7ace0c8ae0f92fabd4b097f8d98a78d7b1f3edb3` (branch HEAD at handoff write; verify with git rev-parse)
- Base: `880c6f1d`
