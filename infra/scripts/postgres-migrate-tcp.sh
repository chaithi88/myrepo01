#!/usr/bin/env bash
# RETIRED as a separate implementation (P2-051). Thin wrapper around the single
# supported migrate path: infra/tcp-postgres/migrate.mjs.
#
# Why: the old body called psql on a hard-coded list (0001, 0002) and silently
# missed 0003+. This box has no psql (embedded-postgres), while migrate.mjs uses
# node-pg, applies database/schema.sql (= 0001's \i) and then EVERY
# database/migrations/NNNN_*.sql (0002+) in lexical order, additively.
#
# Targets (unchanged env names):
#   CLOUD_DATABASE_URL / EDGE_DATABASE_URL  full URLs; when either is set, only
#       the URL(s) given are migrated.
#   neither set -> embedded cluster defaults rideguard_cloud + rideguard_edge on
#       127.0.0.1:5432 (see infra/tcp-postgres/paths.mjs).
#
# Additive only: no DROP, no TRUNCATE, no reset. Takes no arguments; any argument
# (e.g. --reset / --force) is refused. Reset is never part of this path.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
MIGRATE_DIR="$ROOT/infra/tcp-postgres"

if [ "$#" -gt 0 ]; then
  echo "postgres-migrate-tcp.sh takes no arguments (got: $*). Migrate is additive only; no --reset/--force." >&2
  exit 2
fi

if ! command -v node >/dev/null 2>&1; then
  echo "node not found (>=20 required). Migrate runs via infra/tcp-postgres/migrate.mjs (node-pg)." >&2
  exit 1
fi

if [ ! -d "$MIGRATE_DIR/node_modules/pg" ]; then
  echo "Missing infra/tcp-postgres dependencies. Run: (cd infra/tcp-postgres && npm install)" >&2
  exit 1
fi

exec node "$MIGRATE_DIR/migrate.mjs"
