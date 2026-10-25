# TASK-P2-093b run, 2026-10-25 (America/Chicago)

DB: **throwaway TCP PostgreSQL 18.4** (embedded-postgres binaries from `infra/tcp-postgres`, `initdb` in `/tmp/p2093b-pg`, `127.0.0.1:55093`). Not sql.js, not PGlite. The temp cloud-api logs `persistence: "pg"`.

| File | What |
|---|---|
| typecheck.log | `npm run typecheck -w @rideguard/teacher-web`: pass |
| unit.log | `npm test -w @rideguard/teacher-web`: 236/236 (189 baseline + 47 new in `test/ready-card-split.test.ts`) |
| build.log | `next build`: pass |
| live-guardian-pg.log | `test:integration:guardian` vs cloud-api :4295 on DB `rideguard_cloud`: 21/21. Includes the live split ready-card, N1 and N2 reload checks (`P2093_LIVE_LOG`) |
| live-integration-pg.log | `test:integration` vs cloud-api :4296 on a second fresh DB `rideguard_cloud_live`: 14/14. Includes the live Standard-unchanged check (`P2093B_STANDARD_LIVE`) |
| live-integration-pg-SHARED-DB-after-guardian-run.log | First attempt: integration-live on the SAME DB right after the guardian run, 13/14. Fail = 409 ALREADY_CONSUMED: the guardian suite had already consumed seeded Jordan. This is a suite order dependency, not a code defect, so it was re-run on its own fresh DB (as in P2-093) |
| migrate-db1.log / migrate-db2.log | `infra/tcp-postgres/migrate.mjs`: exits 1 at 0018 (known non-idempotent; tracked as P2-099). See schema-check-db1.txt |
| schema-check-db1.txt | Proves the fresh schema.sql already contains every 0018 object (nullable delegation_id, guardian_user_id, visit_party_id, unique index, validated XOR constraint), and that 0018 is the last migration, so the rollback leaves nothing unapplied |
| seed-db1.log / seed-db2.log | `npm run seed -w @rideguard/cloud-api` with `CLOUD_DB_DRIVER=pg` against the throwaway DBs only |
| api-4295-db1.log / api-4296-db2.log / pg-initdb.log / pg-server.log | process logs |
| cleanup.txt | teardown: both APIs killed, PG stopped, data dir removed |
