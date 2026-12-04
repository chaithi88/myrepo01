# P2-131q acceptance scaffolds (QA-owned, Phase 1 + P2-131a5 + P2-131a6 NF-33)

Plan: `docs/acceptance/P2-131q-PLAN.md`. Case catalog: `cases.ts`.

This suite does **not** execute Backend's unmerged wave (e.g. `211b90bc`). Cases whose routes are not on main are explicitly `not-run` with reason `awaiting P2-131b/c merge` (or Teacher/RCC/Parent / 0020). They never silently pass. BLOCKED-ON-CONTRACT questions are `skipped` with the verbatim question — no guessed expected behaviour.

## Run (real TCP PostgreSQL only)

```
export CLOUD_DB_DRIVER=pg
export RG_QA_PG_NATIVE=…   # if starting throwaway-pg.sh
export RG_QA_PG_ROOT=/tmp/rg-qa-p2131q-scaffold   # unique
# start throwaway PG, then:
export RG_QA_PG_ADMIN_URL=postgresql://…@127.0.0.1:<port>/postgres
unset CLOUD_DATABASE_URL
node --import tsx tests/acceptance/p2-131q/run.ts
```

Refuse sql.js / PGlite: any `CLOUD_DB_DRIVER` other than `pg` fails before a store is opened. Port 5432 and database `rideguard_cloud` are refused by `tcp-pg-harness.ts`.

Exit is derived from counts: 0 only when failed=0 and every skip/not-run is declared (blocked question or awaiting-merge / external baseline). A `SUMMARY passed=… failed=… skipped=… not-run=…` line is always printed.

Catalog after P2-131a6: 115 cases (33 marked runnable, 68 awaiting, 14 BLOCKED-ON-CONTRACT). NF-33 implementations live in `nf33.ts`. Official3, canonical 121, and the closed-port control are baseline suites recorded under `evidence/test-runs/2026-12-03-P2-131q-baseline/` (Phase 1) and, when a runtime rerun is required, `evidence/test-runs/2026-12-03-P2-131q-a5/`. They are not nested in `run.ts`.
