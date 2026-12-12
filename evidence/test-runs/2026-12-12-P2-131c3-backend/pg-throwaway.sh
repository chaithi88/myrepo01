#!/usr/bin/env bash
# P2-131c3 Backend throwaway TCP postgres. usage: pg-throwaway.sh up|down [port]
# Never 5432 / 55432 / 55480 / rideguard_cloud / demo ports. Private /tmp copy of read-only binaries.
set -euo pipefail
PORT="${2:-55963}"; BASE=/tmp/pg-p2131c3-backend
SRC=/workspace/rideguard-tools/embedded-pg-18.4/node_modules/@embedded-postgres/linux-x64/native
EV="$(cd "$(dirname "$0")" && pwd)"
[ "$PORT" != 5432 ] && [ "$PORT" != 55432 ] && [ "$PORT" != 55480 ] && [ "$PORT" -ge 55000 ] || { echo "refused port $PORT"; exit 2; }
case "${1:-}" in
up)
  if ss -ltn | grep -q ":$PORT "; then echo "port $PORT busy"; exit 4; fi
  [ ! -e "$BASE" ] || { echo "$BASE exists"; exit 3; }
  mkdir -p "$BASE" && cp -a "$SRC" "$BASE/native"
  PW="$(head -c 18 /dev/urandom | base64 | tr -dc A-Za-z0-9)"; umask 077; printf '%s' "$PW" > "$BASE/pw"
  "$BASE/native/bin/initdb" -D "$BASE/cluster" -U rgbe --auth=scram-sha-256 --pwfile="$BASE/pw" -E UTF8 > "$BASE/initdb.log" 2>&1
  { echo "listen_addresses='127.0.0.1'"; echo "port=$PORT"; echo "max_connections=300"; echo "deadlock_timeout=1s"; } >> "$BASE/cluster/postgresql.conf"
  "$BASE/native/bin/pg_ctl" -D "$BASE/cluster" -l "$BASE/pg.log" -w start > "$BASE/start.log" 2>&1
  echo "RG_QA_PG_ADMIN_URL=postgresql://rgbe:$PW@127.0.0.1:$PORT/postgres" > "$BASE/env"
  { echo "PG-UP $(date '+%F %T %Z')"; "$BASE/native/bin/postgres" --version; ss -ltn | grep ":$PORT "; echo "pw masked; env at $BASE/env (0600)"; } | tee -a "$EV/pg-lifecycle.txt"
  ;;
down)
  [ -d "$BASE" ] || { echo "no $BASE"; exit 0; }
  N=$(PGPASSWORD="$(cat $BASE/pw)" "$BASE/native/bin/psql" -h 127.0.0.1 -p $PORT -U rgbe -d postgres -Atc "select count(*) from pg_database where datname like 'rg\_%'" || echo "?")
  echo "rg_ DBs at teardown: $N" | tee -a "$EV/pg-lifecycle.txt"
  "$BASE/native/bin/pg_ctl" -D "$BASE/cluster" -m fast -w stop || true
  { echo "40P01 in server log: $(grep -c 40P01 "$BASE/pg.log" || true)"; echo "deadlock lines: $(grep -ci deadlock "$BASE/pg.log" || true)"; } | tee -a "$EV/pg-lifecycle.txt"
  rm -rf "$BASE"
  { echo "PG-DOWN $(date '+%F %T %Z')"; ss -ltn | grep ":$PORT " || echo "port $PORT closed"; } | tee -a "$EV/pg-lifecycle.txt"
  ;;
*) echo usage; exit 1;;
esac
