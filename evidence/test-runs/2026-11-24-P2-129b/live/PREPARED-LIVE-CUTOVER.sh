#!/bin/bash
# P2-129b PREPARED LIVE CUTOVER — NOT EXECUTED on 2026-11-24.
# Start live PG on the ORIGINAL data dir (crash recovery) and apply 0019 to live
# ONLY after Chandra's own yes. This script refuses to run without
#   RG_P2129B_LIVE_AUTHORIZED=CHANDRA_YES
# Do not invoke it as a dry-run against the original data dir.
set -euo pipefail

if [ "${RG_P2129B_LIVE_AUTHORIZED:-}" != "CHANDRA_YES" ]; then
  echo "REFUSE: live cutover is not authorized. Set RG_P2129B_LIVE_AUTHORIZED=CHANDRA_YES only after Chandra's own yes."
  exit 2
fi

TZ=America/Chicago
export TZ
stamp() { date '+%F %T %Z'; }

W=/workspace/rideguard-wt-devops-p2129b-serve
EXPECT_SHA=c8e0662e7325f4629fccfa285e2b427886cab6fd
ORIG=/workspace/rideguard-wt-devops/infra/tcp-postgres/data/cluster
PGNAT=/workspace/rideguard-tools/embedded-pg-18.4/node_modules/@embedded-postgres/linux-x64/native
PSQL=/usr/lib/postgresql/18/bin
M=$W/database/migrations/0019_p2_123d_session_release_recovery.sql
EXPECT_M_SHA=fda1e2f1712d52cf783f426cd715f3c118f266597d022dd5db9c8107cf06cbdf
LOGS=/workspace/rideguard-backups/2026-11-24-p2-129b/live-logs
DUMPS=/workspace/rideguard-backups/2026-11-24-p2-129b/live-dumps
SOCK=/tmp/p2129b-live-sock
PORTS="5432 4000 4100 5173 3002 3003 3004"
APP_PORTS="4000 4100 5173 3002 3003 3004"

fail() { echo "REFUSE: $*" >&2; exit 3; }

echo "=== P2-129b live cutover $(stamp) ==="

# 0. Product SHA and migration file
[ "$(git -C "$W" rev-parse HEAD)" = "$EXPECT_SHA" ] || fail "serve worktree HEAD is not $EXPECT_SHA"
[ -x "$PGNAT/bin/postgres" ] && [ -x "$PGNAT/bin/pg_ctl" ] || fail "dedicated 18.4 postgres/pg_ctl missing"
[ -x "$PSQL/psql" ] && [ -x "$PSQL/pg_dump" ] || fail "PG 18 client tools missing"
echo "$EXPECT_M_SHA  $M" | sha256sum -c - || fail "0019 file hash mismatch"
[ -d "$ORIG" ] || fail "original data dir missing"

# 1. Refuse if any demo port is already busy
busy=""
for p in $PORTS; do
  if ss -ltnH "sport = :$p" | grep -q .; then
    echo "BUSY :$p -> $(ss -ltnH "sport = :$p" | awk '{print $4}')"
    busy=1
  fi
done
[ -z "$busy" ] || fail "one or more demo ports are busy (5432/4000/4100/5173/3002/3003/3004 must be free)"

# 2. Refuse non-loopback intent: this script only ever binds 127.0.0.1
# (checked again after start). No 0.0.0.0 / :: binds allowed.

# 3. Stale postmaster.pid on the original: remove only if the recorded PID is dead
if [ -f "$ORIG/postmaster.pid" ]; then
  oldpid=$(head -1 "$ORIG/postmaster.pid")
  olddir=$(sed -n '2p' "$ORIG/postmaster.pid")
  [ "$olddir" = "$ORIG" ] || fail "postmaster.pid data dir '$olddir' != $ORIG"
  if [ -d "/proc/$oldpid" ]; then
    fail "postmaster.pid PID $oldpid is still alive; will not start a second server"
  fi
  echo "$(stamp) removing stale postmaster.pid (dead PID $oldpid)"
  rm -f "$ORIG/postmaster.pid"
fi

mkdir -p "$LOGS" "$DUMPS" "$SOCK"
chmod 700 "$LOGS" "$DUMPS" "$SOCK"

# 4. Start live PG from the dedicated 18.4 binary on the ORIGINAL data dir (crash recovery)
export LD_LIBRARY_PATH=$PGNAT/lib
echo "$(stamp) starting 18.4 on 127.0.0.1:5432 data=$ORIG"
"$PGNAT/bin/pg_ctl" -D "$ORIG" -l "$LOGS/postgres-startup.log" -w -t 60 start -o "-p 5432 -h 127.0.0.1 -k $SOCK"

bind=$(ss -ltnH 'sport = :5432' | awk '{print $4}')
[ "$bind" = "127.0.0.1:5432" ] || { "$PGNAT/bin/pg_ctl" -D "$ORIG" -m fast stop || true; fail "postgres bind is '$bind', expected 127.0.0.1:5432"; }
echo "$(stamp) postgres ready; recovery log tail:"
tail -n 30 "$LOGS/postgres-startup.log"
if grep -E 'PANIC|corruption|could not' "$LOGS/postgres-startup.log"; then
  fail "recovery log contains PANIC/corruption; investigate before continuing"
fi

# 5. pg_dump live (read-only options) + SHA256SUMS
export PATH=$PSQL:$PATH
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=rideguard PGPASSWORD=rideguard
unset PGOPTIONS
export PGOPTIONS='-c default_transaction_read_only=on'
echo "$(stamp) dumping rideguard_cloud and rideguard_edge"
pg_dump -Fc -d rideguard_cloud -f "$DUMPS/rideguard_cloud.dump"
pg_dump -Fc -d rideguard_edge  -f "$DUMPS/rideguard_edge.dump"
chmod 600 "$DUMPS"/*.dump
( cd "$DUMPS" && sha256sum rideguard_cloud.dump rideguard_edge.dump > SHA256SUMS && sha256sum -c SHA256SUMS )
pg_restore --list "$DUMPS/rideguard_cloud.dump" > "$DUMPS/rideguard_cloud.toc"
pg_restore --list "$DUMPS/rideguard_edge.dump"  > "$DUMPS/rideguard_edge.toc"
unset PGOPTIONS

# 6. Pre-apply query (API must still be stopped) in a READ ONLY transaction
for p in $APP_PORTS; do
  ss -ltnH "sport = :$p" | grep -q . && fail "API/UI port :$p is listening; stop apps before pre-apply and 0019"
done

PRE=$LOGS/pre-apply-result.txt
psql -h 127.0.0.1 -p 5432 -U rideguard -X -v ON_ERROR_STOP=1 -d rideguard_cloud <<'SQL' | tee "$PRE"
BEGIN READ ONLY;
SHOW default_transaction_read_only;
SELECT current_database();
SELECT school_id, school_date, COUNT(*) AS operational_rows,
       array_agg(id ORDER BY created_at) AS session_ids,
       array_agg(status ORDER BY created_at) AS statuses
  FROM dismissal_session
 WHERE status IN ('active','reopened')
 GROUP BY school_id, school_date
HAVING COUNT(*) > 1;
COMMIT;
SQL

rows=$(psql -h 127.0.0.1 -p 5432 -U rideguard -X -At -v ON_ERROR_STOP=1 -d rideguard_cloud -c \
  "SET default_transaction_read_only = on; SELECT COUNT(*) FROM (SELECT 1 FROM dismissal_session WHERE status IN ('active','reopened') GROUP BY school_id, school_date HAVING COUNT(*) > 1) s;")
[ "$rows" = "0" ] || fail "pre-apply query returned $rows duplicate operational school/date group(s); not applying 0019"

# 7. Apply 0019 cloud-only (runbook §4 / 0018 method). NEVER plain npm run migrate.
echo "$(stamp) applying 0019 to rideguard_cloud only"
psql -h 127.0.0.1 -p 5432 -U rideguard -X -1 -v ON_ERROR_STOP=1 -d rideguard_cloud -f "$M" | tee "$LOGS/0019-apply.log"

psql -h 127.0.0.1 -p 5432 -U rideguard -X -At -d rideguard_cloud -c \
  "SELECT indexname FROM pg_indexes WHERE indexname='dismissal_session_one_operational_date';" | grep -qx dismissal_session_one_operational_date \
  || fail "index dismissal_session_one_operational_date missing after apply"
psql -h 127.0.0.1 -p 5432 -U rideguard -X -At -d rideguard_cloud -c \
  "SELECT column_name FROM information_schema.columns WHERE table_name='release_reservation' AND column_name IN ('invalidated_release_commit_id','invalidated_at') ORDER BY 1;" \
  | tr '\n' ' ' | grep -q 'invalidated_at invalidated_release_commit_id' \
  || fail "0019 columns missing on release_reservation"
# edge must be untouched
edge_idx=$(psql -h 127.0.0.1 -p 5432 -U rideguard -X -At -d rideguard_edge -c \
  "SELECT count(*) FROM pg_indexes WHERE indexname='dismissal_session_one_operational_date';")
[ "$edge_idx" = "0" ] || fail "0019 appears on rideguard_edge (must be cloud-only)"

# 8. Start six c8e0662e apps from p2129b-serve on standard loopback ports
cd "$W"
export SIGNAL_ACTUATION_ENABLED=false
unset NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS NEXT_PUBLIC_SYNTHETIC_BEARER RIDEGUARD_ALLOW_DEMO_SEED CLAIMS_RATE_LIMIT_DISABLED AUTH_MODE EDGE_DATABASE_URL
unset CURSOR_AGENT CURSOR_TRACE_ID CURSOR_EXTENSION_HOST_ROLE AI_AGENT CLAUDECODE CLAUDE_CODE
unset CODEX_CI CODEX_SANDBOX CODEX_THREAD_ID GEMINI_CLI OPENCODE_CLIENT REPL_ID AUGMENT_AGENT ANTIGRAVITY_AGENT

( export HOST=127.0.0.1 PORT=4000 CLOUD_DB_DRIVER=pg \
    CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud
  setsid nohup npm start -w @rideguard/cloud-api > "$LOGS/cloud-api.log" 2>&1 & echo $! > "$LOGS/cloud-api.npm.pid" )
( export EDGE_HOST=127.0.0.1 EDGE_PORT=4100 CLOUD_API_BASE_URL=http://127.0.0.1:4000 \
    EDGE_SCHOOL_ID=22222222-2222-4222-8222-222222222201 \
    EDGE_DATA_DIR=/workspace/rideguard-wt-devops-p2038/services/edge/data \
    SIGNAL_ACTUATION_ENABLED=false
  setsid nohup npm start -w @rideguard/edge > "$LOGS/edge.log" 2>&1 & echo $! > "$LOGS/edge.npm.pid" )
( setsid nohup npm run dev -w @rideguard/rcc -- --host 127.0.0.1 --port 5173 --strictPort > "$LOGS/rcc.log" 2>&1 & echo $! > "$LOGS/rcc.npm.pid" )
( setsid nohup npm run dev -w @rideguard/teacher-web -- --hostname 127.0.0.1 --port 3002 > "$LOGS/teacher.log" 2>&1 & echo $! > "$LOGS/teacher.npm.pid" )
( export NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000 NEXT_PUBLIC_API_MODE=cloud
  setsid nohup npm run dev -w @rideguard/parent-web -- --hostname 127.0.0.1 > "$LOGS/parent.log" 2>&1 & echo $! > "$LOGS/parent.npm.pid" )
( export NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000 NEXT_PUBLIC_API_MODE=cloud
  setsid nohup npm run dev -w @rideguard/delegate-web -- -H 127.0.0.1 > "$LOGS/delegate.log" 2>&1 & echo $! > "$LOGS/delegate.npm.pid" )

# 9. Wait for health + refuse non-loopback binds
ok=0
for i in $(seq 1 90); do
  c1=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:4000/health || true)
  c2=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:4100/health || true)
  c3=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:5173/ || true)
  c4=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:3002/ || true)
  c5=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:3003/ || true)
  c6=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:3004/ || true)
  if [ "$c1$c2$c3$c4$c5$c6" = "200200200200200200" ]; then ok=1; break; fi
  sleep 1
done
[ "$ok" = 1 ] || fail "health not 200 on all six after 90s (got $c1 $c2 $c3 $c4 $c5 $c6)"

bad=0
for p in $APP_PORTS 5432; do
  l=$(ss -ltnH "sport = :$p" | awk '{print $4}')
  echo "  :$p -> ${l:-NOT LISTENING}"
  [ "$l" = "127.0.0.1:$p" ] || bad=1
done
[ "$bad" = 0 ] || fail "a listener is not 127.0.0.1-only; stop and inspect"

echo "$(stamp) LIVE CUTOVER COMPLETE: PG 18.4 on 127.0.0.1:5432, 0019 applied to rideguard_cloud, six apps healthy on loopback standard ports."
echo "Journeys are NOT part of this script. Use the draft DEMO_SCRIPT.md after Chandra authorizes them."
