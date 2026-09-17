#!/usr/bin/env bash
# Apply Backend-owned migrations via psql when a real Postgres is listening.
# Does not modify Backend migration ownership — calls their files.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CLOUD_URL="${CLOUD_DATABASE_URL:-postgresql://rideguard:rideguard@localhost:5432/rideguard_cloud}"
EDGE_URL="${EDGE_DATABASE_URL:-postgresql://rideguard:rideguard@localhost:5432/rideguard_edge}"

if ! command -v psql >/dev/null 2>&1; then
  echo "psql not found. Use infra/pglite (npm run verify) or install client tools."
  exit 1
fi

apply_one() {
  local url="$1"
  echo "==> Applying schema to $url"
  # 0001 is \i ../schema.sql — apply schema from database/ so relative paths work
  (
    cd "$ROOT/database"
    psql "$url" -v ON_ERROR_STOP=1 -f migrations/0001_m0_core.sql
    psql "$url" -v ON_ERROR_STOP=1 -f migrations/0002_w1_006_observation_metadata.sql
  )
}

apply_one "$CLOUD_URL"
apply_one "$EDGE_URL"
echo "TCP migrate done"
