#!/bin/bash
# P2-109: create the stand-in "live" cluster on :55433 and restore the P2-092 cloud+edge dumps as rideguard_cloud/rideguard_edge.
set -euo pipefail
. "$(dirname "$0")/standin-env.sh"
[ -e "$SD" ] && { echo "REFUSE: $SD exists"; exit 9; }
ss -ltn | grep -qE ":$SPORT\b" && { echo "REFUSE: :$SPORT busy"; exit 9; }
D=/workspace/rideguard-backups/2026-10-25-p2-092; (cd $D && sha256sum -c SHA256SUMS)
mkdir -p "$SSOCK"; PW=$(mktemp); echo rideguard > "$PW"
"$SB/initdb" -D "$SD" -U rideguard --auth=md5 --pwfile="$PW" -E UTF8 >/dev/null; rm -f "$PW"
"$SB/pg_ctl" -D "$SD" -l "$SLOG" -o "-p $SPORT -h 127.0.0.1 -k $SSOCK" -w start
export PGPASSWORD=rideguard; unset PGOPTIONS
for db in rideguard_cloud rideguard_edge; do
  psql -h 127.0.0.1 -p $SPORT -U rideguard -X -d postgres -c "create database $db"
  /usr/bin/pg_restore -h 127.0.0.1 -p $SPORT -U rideguard --no-owner --exit-on-error -d $db $D/$db.dump; done
psql -h 127.0.0.1 -p $SPORT -U rideguard -X -At -d postgres -c "show data_directory" -c "select inet_server_port()"
