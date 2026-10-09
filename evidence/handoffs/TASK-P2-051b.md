# Handoff — TASK-P2-051b CI migrate wrapper

**Owner:** RG DevOps · **Branch:** `task/P2-051b-ci-migrate` (local, not pushed) · **Checkout:** `/workspace/rideguard-wt-devops-p2051b` · **Base:** `9f2e1847ae0bd7c7a53331a781754d4b2dfbbcc5`
**Not claimed:** G1. SEC-004 / RG-016 unchanged. No product code. Demo not touched.

## What changed
- `.github/workflows/ci.yml` `postgres-integration`: replace hard-coded `psql` 0001+0002 loop with `(cd infra/tcp-postgres && npm ci) && ./infra/scripts/postgres-migrate-tcp.sh`. Keep creating `rideguard_edge`. Keep both `CLOUD_DATABASE_URL` / `EDGE_DATABASE_URL` on the GHA service (required so `migrate.mjs` does not fall back to embedded defaults; with only one URL it migrates only that DB). Node setup moved before migrate. Verify threshold `-ge 47`.
- `infra/README.md`: CI section documents the wrapper; P2-051 known-gap note removed.
- Evidence: `evidence/test-runs/2026-10-09-p2-051b-ci-migrate/`.

## Verification
- actionlint v1.7.7: clean.
- Structural YAML check: OK.
- Scratch dry-run on 127.0.0.1:5432: 47/419/76 both DBs; idempotent re-run; scratch DBs dropped.
- Demo before/after counts identical; PG pid 1596321 and demo ports unchanged.

## Caveat for integrate
Job is not run on real GHA here (no remote). Local dry-run mirrors the migrate commands and env pattern only.
