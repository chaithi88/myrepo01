# P2-039 apply evidence

Applied 2026-10-03 14:07 CT from repo commit `8b191bb018bb97c622935307916599ed73e4e58b` (`/workspace/rideguard`).

- Cloud only: `database/migrations/0012_p2_039_idempotency_response_status.sql` via node-pg (embedded Postgres has no psql).
- Then `npm run backfill:oak-exception-cover -w @rideguard/cloud-api` with `CLOUD_DB_DRIVER=pg` and `CLOUD_DATABASE_URL` pointing at `rideguard_cloud` on `127.0.0.1:5432`.
- No `--force`, no `--reset`, no seed, no stack restart.
- Edge database was not altered. `response_status` is absent there.
- Count deltas: `app_user` 8→9, `membership` 8→9. Other 42 public tables unchanged. `tenant` stayed 1. `idempotency_record` stayed 0.
- Serving processes unchanged (started 13:55 CT from `/workspace/rideguard-wt-devops-p2038`, product commit `bc9bc01`).
