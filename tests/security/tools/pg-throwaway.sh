#!/usr/bin/env bash
# P2-125s throwaway TCP postgres (never 5432, never rideguard_cloud). usage: pg-throwaway.sh up|down [port]
# Binaries are copied from the read-only source dir to a private /tmp copy; the source manifest is checked before/after.
set -euo pipefail
PORT="${2:-55891}"; BASE=/tmp/pg-p2125s3; SRC=/workspace/rideguard-tools/embedded-pg-18.4/node_modules/@embedded-postgres/linux-x64/native
EV=/workspace/rideguard-wt-security-p2125s/evidence/test-runs/2026-11-07-p2-125s-security-recheck
[ "$PORT" != 5432 ] && [ "$PORT" -ge 55000 ] || { echo "refused port $PORT"; exit 2; }
case "${1:-}" in
up)
  [ ! -e "$BASE" ] || { echo "$BASE exists"; exit 3; }
  ( cd "$SRC" && find . -type f -print0 | sort -z | xargs -0 sha256sum ) > "$EV/source-manifest-before-resume.sha256"
  mkdir -p "$BASE" && cp -a "$SRC" "$BASE/native"
  PW="$(head -c 18 /dev/urandom | base64 | tr -dc A-Za-z0-9)"; umask 077; printf '%s' "$PW" > "$BASE/pw"
  "$BASE/native/bin/initdb" -D "$BASE/cluster" -U rgsec --auth=scram-sha-256 --pwfile="$BASE/pw" -E UTF8 > "$BASE/initdb.log" 2>&1
  echo "listen_addresses='127.0.0.1'" >> "$BASE/cluster/postgresql.conf"; echo "port=$PORT" >> "$BASE/cluster/postgresql.conf"
  echo "max_connections=300" >> "$BASE/cluster/postgresql.conf"; echo "log_lock_waits=on" >> "$BASE/cluster/postgresql.conf"; echo "deadlock_timeout=1s" >> "$BASE/cluster/postgresql.conf"
  "$BASE/native/bin/pg_ctl" -D "$BASE/cluster" -l "$BASE/pg.log" -w start > "$BASE/start.log" 2>&1
  echo "RG_QA_PG_ADMIN_URL=postgresql://rgsec:$PW@127.0.0.1:$PORT/postgres" > "$BASE/env"
  { echo "PG-SETUP-RESUME $(date '+%F %T %Z')"; "$BASE/native/bin/postgres" --version; ss -ltn | grep ":$PORT " ; echo "pw masked, env at $BASE/env (0600)"; } | tee "$EV/pg-setup-resume.log"
  ;;
down)
  [ -d "$BASE" ] || { echo "no $BASE"; exit 0; }
  "$BASE/native/bin/pg_ctl" -D "$BASE/cluster" -m fast -w stop || true
  cp "$BASE/pg.log" /tmp/pg-p2125s3-server.log 2>/dev/null || true
  ( cd "$SRC" && find . -type f -print0 | sort -z | xargs -0 sha256sum ) > "$EV/source-manifest-after-resume.sha256"
  cmp "$EV/source-manifest-before-resume.sha256" "$EV/source-manifest-after-resume.sha256" && echo "source manifest UNCHANGED"
  rm -rf "$BASE"; { echo "PG-TEARDOWN-RESUME $(date '+%F %T %Z')"; ss -ltn | grep ":$PORT " || echo "port $PORT closed"; ls -d /tmp/pg-p2125s* 2>&1 || true; } | tee "$EV/pg-teardown-resume.log"
  ;;
*) echo usage; exit 1;;
esac
