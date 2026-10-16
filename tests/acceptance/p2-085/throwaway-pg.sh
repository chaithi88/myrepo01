#!/usr/bin/env bash
# P2-085 (QA-owned): throwaway PostgreSQL 18.4 on 127.0.0.1:${RG_QA_PG_PORT:-55480}. NEVER 5432 / rideguard_cloud.
# usage: throwaway-pg.sh start|stop|status|env      (stop also deletes the cluster)
set -euo pipefail
PORT="${RG_QA_PG_PORT:-55480}"
ROOT="${RG_QA_PG_ROOT:-/tmp/rg-qa-p2085-pg}"
USER_="${RG_QA_PG_USER:-rg_qa_p2085}"
SRC="${RG_QA_PG_NATIVE:-$(ls -d /workspace/rideguard-wt-*/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native 2>/dev/null | head -1)}"
[ "$PORT" = "5432" ] && { echo "REFUSED: port 5432 is the demo" >&2; exit 2; }
BIN="$ROOT/native/bin"
case "${1:-}" in
  start)
    if ss -ltn | grep -q "127.0.0.1:$PORT "; then echo "REFUSED: $PORT already in use" >&2; exit 3; fi
    [ -n "$SRC" ] && [ -x "$SRC/bin/postgres" ] || { echo "no embedded-postgres native dir (set RG_QA_PG_NATIVE)" >&2; exit 4; }
    rm -rf "$ROOT"; mkdir -p "$ROOT/sock"; cp -a "$SRC" "$ROOT/native"
    PW="$(openssl rand -hex 16)"; echo "$PW" > "$ROOT/pw"; chmod 600 "$ROOT/pw"
    "$BIN/initdb" -D "$ROOT/cluster" -U "$USER_" -A scram-sha-256 --pwfile="$ROOT/pw" >"$ROOT/initdb.log" 2>&1
    "$BIN/pg_ctl" -D "$ROOT/cluster" -l "$ROOT/pg.log" -w -o "-p $PORT -h 127.0.0.1 -k $ROOT/sock" start >/dev/null
    "$BIN/postgres" --version; echo "started 127.0.0.1:$PORT user=$USER_ (password in $ROOT/pw)";;
  env)
    echo "export CLOUD_DB_DRIVER=pg"
    echo "export RG_QA_PG_ADMIN_URL='postgresql://$USER_:$(cat "$ROOT/pw")@127.0.0.1:$PORT/postgres'"
    echo "export RG_QA_PG_DB_PREFIX=$USER_ RG_QA_TASK=P2-085";;
  status) "$BIN/pg_ctl" -D "$ROOT/cluster" status || true;;
  stop)
    [ -d "$ROOT/cluster" ] && "$BIN/pg_ctl" -D "$ROOT/cluster" -m fast -w stop >/dev/null || true
    rm -rf "$ROOT"; echo "stopped + removed $ROOT";;
  *) echo "usage: $0 start|stop|status|env" >&2; exit 1;;
esac
