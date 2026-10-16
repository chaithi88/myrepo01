# TASK-P2-072 — Edge migrations 0012/0015/0016 (DevOps)

Base: main 86e6093. Branch task/P2-072-edge-migrations. Local only.

## Finding
Edge runtime (services/edge) has no pg/pglite dependency and no reference to these tables;
it uses the NDJSON journal (EDGE_DATA_DIR). `rideguard_edge` exists for parity/CI and the
designed process (migrate.mjs, postgres-migrate-tcp.sh wrapper, CI postgres-integration job)
applies the FULL cloud schema + all migrations to it.

| Migration | Touches | Edge runtime needs it? | Edge parity DB missing it? |
|---|---|---|---|
| 0012 | idempotency_record.response_status | No (no idempotency table in edge runtime) | Yes |
| 0015 | student_dismissal hold/retain detail (4 cols) | No | Yes |
| 0016 | visit_party table + 2 indexes | No | Yes |

So: not applicable to Edge runtime; applicable only as parity schema. Missing on the demo
edge because P2-063 hand-applied only 0013/0014 (as authorized then), not a process defect.

## Process
Not broken: verified on isolated scratch DB on a disposable :55433 cluster — drift reproduced,
migrate.mjs brings it to 48-table parity additively, re-run idempotent. Doc-only change:
infra/tcp-postgres/README.md "rideguard_edge schema policy" (apply full set, never a subset).

## Demo edge
NOT touched (read-only probe only). Optional parity catch-up for a later authorized refresh:
back up, then `EDGE_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_edge
node infra/tcp-postgres/migrate.mjs` (edge has 0 rows; all three are IF NOT EXISTS; 0012 has
NOT NULL DEFAULT 0 so safe on an empty or populated table).

Evidence: evidence/test-runs/2026-10-15-p2-072-edge-migrations/. Chandra: none.
