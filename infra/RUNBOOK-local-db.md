# Runbook — local disposable databases

## Start (PGlite)

```bash
cd infra/pglite && npm install && npm run start
```

## Migrate

```bash
cd infra/pglite && npm run migrate
```

## Health

```bash
cd infra/pglite && npm run health
# expect: [health] PASSED, public_tables >= 30, tenant_rows >= 1
```

## Stop / reset

```bash
cd infra/pglite && npm run stop
```

## TCP Postgres (embedded — preferred on agent box)

See **`infra/RUNBOOK-tcp-startup.md`** and `infra/tcp-postgres/`:

```bash
cd infra/tcp-postgres && npm install && npm run verify
```

## TCP Postgres (optional Docker / external)

```bash
docker compose -f infra/docker-compose.yml up -d   # if Docker available
./infra/scripts/postgres-migrate-tcp.sh   # P2-051: wrapper → infra/tcp-postgres/migrate.mjs (node-pg; npm install there first); schema.sql + every migration 0002+ in order, additive
psql "$CLOUD_DATABASE_URL" -c 'select count(*) from information_schema.tables where table_schema = '\''public'\'';'
```

## Failure modes

| Symptom | Action |
|---------|--------|
| `data dir missing` | Run `npm run start` first |
| migrate fails on extension | Expected skip for pgcrypto on PGlite; check sql-prep |
| health tables=0 | Re-run migrate; wipe with `npm run stop` then verify |
| want Nest `pg` TCP | Use `infra/tcp-postgres` (P2-022) on this box; else GHA/Docker |
