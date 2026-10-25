# TASK-P2-093c run, 2026-10-25 (America/Chicago)

Worktree `/workspace/rideguard-wt-teacher-p2093c`, branch `task/P2-093c-teacher-cross-school-copy`, base `0b03ebd`.
Commits: defect `af72f75`, then copy `52deb46`. Synthetic data only. Not pushed.

| File | What |
|---|---|
| defect-commit-typecheck.log / defect-commit-unit.log / defect-commit-build.log | at `af72f75` (defect only): typecheck pass, unit 249/249, build pass |
| typecheck.log / unit.log / build.log | at `52deb46` (final): typecheck pass, unit 255/255, build pass |
| next-output-seed-grep.txt | after the final build: `synth-qr` in `apps/teacher-web/.next` (JS + source maps) = 0 files; old "belongs to another school" = 0; N1 copy present in `.next/static` |
| live-guardian-pg.log | `test:integration:guardian` vs temp cloud-api :4395 on fresh DB `rideguard_cloud_g`: 21/21 |
| live-integration-pg.log | `test:integration` vs temp cloud-api :4396 on fresh DB `rideguard_cloud_l`: 14/14. The Enhanced path validates with the token passed explicitly (`test/fixtures/seedQr.ts`); live CROSS_SCHOOL_DENIED asserts the N1 copy |
| pg-initdb.log / pg-server.log | throwaway PostgreSQL 18.4 (embedded-postgres binaries from `infra/tcp-postgres`), `initdb` in `/tmp/p2093c-pg`, 127.0.0.1:55193 |
| migrate-db-{g,l}.log | `infra/tcp-postgres/migrate.mjs` with an explicit `CLOUD_DATABASE_URL`: exit 0 on both (schema.sql + 0002..0018) |
| seed-db-{g,l}.log | `npm run seed -w @rideguard/cloud-api` with `CLOUD_DB_DRIVER=pg`, throwaway DBs only (never the demo) |
| domain-build.log | `npm run build -w @rideguard/domain` (dist needed by the temp cloud-api in a fresh worktree; gitignored output) |
| api-4395-db-g.log / api-4396-db-l.log | temp cloud-api logs, `persistence: "pg"` |
| demo-ports-before.txt / cleanup.txt | demo 3002/4000/5432 same PIDs before/after, never touched; temp APIs killed, PG stopped, data dir removed |
