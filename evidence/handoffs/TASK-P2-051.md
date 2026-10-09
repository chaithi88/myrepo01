# Handoff — TASK-P2-051 migrate script

**Owner:** RG DevOps · **Branch:** `task/P2-051-migrate-script` (local, not pushed) · **Checkout:** `/workspace/rideguard-wt-devops-p2051` · **Base:** main `1a47a2fa0fb973ba5f721c5a0eae8805c52a6732`
**Not claimed:** G1. SEC-004 and RG-016 unchanged. No product code was changed. Demo DBs and processes were not touched.

## Choice
**Retired** `infra/scripts/postgres-migrate-tcp.sh` into a thin wrapper that execs `infra/tcp-postgres/migrate.mjs`, which is now the single migrate path. Its old psql body knew only 0001/0002, and there is no psql on this box. The wrapper keeps the path, so existing references still work. Full rationale: `evidence/test-runs/2026-10-09-p2-051-migrate-script/NOTES.md`.

## Files changed
- `infra/scripts/postgres-migrate-tcp.sh`: wrapper; refuses arguments; checks node and `pg`.
- `infra/tcp-postgres/migrate.mjs`: honours `CLOUD_/EDGE_DATABASE_URL`; refuses flags; fails loudly on a non-idempotent 0002+ file; no `.migrated` write for explicit targets.
- Docs: `infra/README.md`, `infra/RUNBOOK-local-db.md`, `infra/RUNBOOK-tcp-startup.md`, `infra/tcp-postgres/README.md`.
- Evidence: `evidence/test-runs/2026-10-09-p2-051-migrate-script/`.

## Verification (scratch only)
- Scratch DBs `rideguard_p2051_scratch_20261009143609_{cloud,edge,partial}` on 127.0.0.1:5432. All three were dropped; none remain.
- 1st run on empty DBs: exit 0; schema.sql + 0002…0014 applied; 47 tables / 419 columns / 76 indexes; matches the expected 47-table set.
- 2nd run: exit 0; no change.
- Partial (pre-P2-002 schema + 0002 → wrapper): exit 0; ends identical to fresh (columns + indexes); re-run makes no change.
- `--reset` is refused (exit 2).
- Demo `rideguard_cloud` / `rideguard_edge`: read-only counts identical before and after (cloud 48 tables / 72 rows, edge 43 tables / 0 rows).

## Open items (proposed, not done)
1. CI `postgres-integration` still inlines 0001 + 0002. Point it at the wrapper.
2. Demo `rideguard_edge` lacks the 0013/0014 tables. Migrate it additively in the next authorized refresh, if wanted.
3. With only `CLOUD_DATABASE_URL` set, migrate now targets cloud only. This is documented.
