# P2-051b — CI postgres-integration uses migrate wrapper

**Owner:** RG DevOps · **Date:** 2026-10-09 (CT) · **Base:** `9f2e1847ae0bd7c7a53331a781754d4b2dfbbcc5` (verified) · **Branch:** `task/P2-051b-ci-migrate` (local, not pushed) · **Checkout:** `/workspace/rideguard-wt-devops-p2051b`

Not claimed: G1. SEC-004 and RG-016 unchanged. No product code. Demo DBs and processes not touched / not restarted.

## Change

`.github/workflows/ci.yml` `postgres-integration` job previously applied only `migrations/0001_m0_core.sql` and `0002_w1_006_observation_metadata.sql` via `psql` in a loop — the same silent gap as the pre-P2-051 shell script.

**Fix:** after creating `rideguard_edge`, set up Node 20, then:

```bash
(cd infra/tcp-postgres && npm ci --no-fund --no-audit)
./infra/scripts/postgres-migrate-tcp.sh
```

That is the P2-051 wrapper → `infra/tcp-postgres/migrate.mjs` (schema.sql + every `0002+` migration in order, additive, refuses flags).

### Env / targets

Job env already had both:

- `CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@localhost:5432/rideguard_cloud`
- `EDGE_DATABASE_URL=postgresql://rideguard:rideguard@localhost:5432/rideguard_edge`

`migrate.mjs` (P2-051): when either URL env is set, **only the URL(s) given** are migrated (embedded defaults skipped; no `.migrated` write). Both are set here, so cloud + edge on the GHA service are targeted — not hard-coded demo names on an agent box. The `Create edge database` step is retained because the service only creates `POSTGRES_DB=rideguard_cloud`.

### Other job edits

- Moved `actions/setup-node@v4` **before** migrate (was after, only for PGlite).
- Verify threshold `-ge 30` → `-ge 47` (fresh migrate table count from P2-051 evidence).
- `lint-test` unchanged. No other job had the 0001/0002 bug.
- `infra/README.md` CI section: removed the P2-051 "known gap" note; documents the wrapper path.

## Validation (local only — no remote / no real GHA)

| Check | Result |
|---|---|
| actionlint v1.7.7 (fetched binary into `/tmp`, no sudo) | exit 0; empty findings (`actionlint.log`) |
| YAML structural parse (PyYAML in venv) + asserts | `STRUCTURAL_OK` (`yaml-structural.log`) |
| Dry-run: same migrate commands against scratch DBs on embedded PG `127.0.0.1:5432` | see below |

### Dry-run (disposable only)

- Scratch: `rideguard_p2051b_scratch_20261009143954_{cloud,edge}`
- Env: `CLOUD_DATABASE_URL` / `EDGE_DATABASE_URL` pointing at those DBs (same pattern as the job).
- 1st run: exit 0; applied schema.sql + 0002…0014; **47 tables / 419 columns / 76 indexes** each; tenant 0.
- 2nd run: exit 0; schema.sql idempotent skip; shape unchanged.
- Wrapper `--reset`: exit 2 (refused).
- Both scratch DBs **dropped**; `databases_after`: postgres, rideguard_cloud, rideguard_edge only. `scratch_remain: []`.

Artifacts: `dry-run.log`, `01-first-run.log`, `02-second-run-idempotent.log`, `00-refuse-reset.log`, `01-shape-*.json`, `02-shape-cloud.json`, `summary.json`.

### Demo untouched (read-only)

| DB | before | after |
|---|---|---|
| rideguard_cloud | 48 tables, 9 app_user, 9 membership | identical (`demo-before.json` / `demo-after.json`) |
| rideguard_edge | 43 tables | identical |

Postgres pid **1596321** still running (p2038 embedded cluster). Ports :4000, :4100, :5173, :3002, :3003 still listening. No restart, no `--force`/`--reset`, no seed.

## Caveats

1. **Not executed on real GitHub Actions.** This repo has no remote (D02). Validation is local actionlint + equivalent migrate dry-run only.
2. GHA `psql` remains for `Create edge database` and `Verify table presence` (available in the postgres service image). Only the migrate apply path moved to the node wrapper.
3. PGlite verify step still uses `npm install` (pre-existing); left unchanged.
4. Demo `rideguard_edge` still lacks 0013/0014 tables (43 vs 47) — authorized for the post-P2-048b no-wipe refresh, not this task. `rg_lock_probe` on cloud left alone per Coordinator.
