#!/bin/bash
# P2-109f: CODE-ONLY demo restart to product ff0554ab (Coordinator GO 6:17 PM CT 2026-10-30). Adapted from P2-109e restart.sh.
# Serving code: detached worktree W (ff0554ab exactly); evidence: EV on branch task/P2-109f-code-restart (base main ace070f4).
# Steps: base (read-only dumps + baseline) | plan (read-only kill plan) | restart (stop 6 app trees, start 6 from W) | verify (read-only)
# Never: migrate, seed, reset, journey writes, touching postgres 38233, push.
set -uo pipefail
STEP=${1:-}; case "$STEP" in base|plan|restart|verify) ;; *) echo "usage: $0 base|plan|restart|verify"; exit 64;; esac
W=/workspace/rideguard-wt-devops-p2109f-serve; EV=/workspace/rideguard-wt-devops-p2109f/evidence/test-runs/2026-10-30-p2-109f-code-restart; RUN=$EV/run; LOGS=$RUN/logs
OLD=/workspace/rideguard-wt-devops-p2109e-serve  # the P2-109e processes (f5a52e12) being replaced
PRODUCT=ff0554ab
BK=/workspace/rideguard-backups/2026-10-30-p2-109f-restart
DEMO_DATADIR=/workspace/rideguard-wt-devops/infra/tcp-postgres/data/cluster; PG_PID_EXPECTED=38233
EDGE_DATA=/workspace/rideguard-wt-devops-p2038/services/edge/data
SCHOOL=22222222-2222-4222-8222-222222222201; API=http://127.0.0.1:4000; SEC=/workspace/rideguard-rehearsal/p2109f-secrets
APP_PORTS='4000 4100 5173 3002 3003 3004'
mkdir -p "$RUN" "$LOGS" "$RUN/probes"; export W API SCHOOL SEC PROBES=$RUN/probes
exec > >(tee -a "$RUN/step-$STEP.log") 2>&1
echo "=== p2109f step $STEP  $(date '+%F %T %Z')  W=$W @ $(git -C $W rev-parse --short=8 HEAD)  EV @ $(git -C $EV rev-parse --short=8 HEAD) ==="
unset PGOPTIONS PGHOST PGHOSTADDR PGPORT PGSERVICE PGDATABASE; export PGPASSWORD=rideguard
stop() { echo "STOP: $*"; exit 1; }; pass() { echo "PASS: step $STEP — $*"; exit 0; }
ro() { PGOPTIONS='-c default_transaction_read_only=on' psql -h 127.0.0.1 -p 5432 -U rideguard -X -At -v ON_ERROR_STOP=1 -d "$1" -c "$2"; }
listener_pid() { ss -ltnpH "sport = :$1" | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2; }
counts() { local db=$1 f=$2 t; : > "$f"; for t in $(ro "$db" "select tablename from pg_tables where schemaname='public' order by 1"); do echo "$t=$(ro "$db" "select count(*) from \"$t\"")" >> "$f"; done; }
schema_fp() { ro "$1" "select 'col '||table_name||'.'||column_name||' '||data_type||' null='||is_nullable from information_schema.columns where table_schema='public'
    union all select 'con '||conrelid::regclass||' '||conname||' '||contype::text||' valid='||convalidated from pg_constraint where connamespace='public'::regnamespace
    union all select 'idx '||tablename||' '||indexname from pg_indexes where schemaname='public' order by 1" > "$2"; }
guard_demo_pg() { local dd; dd=$(ro rideguard_cloud "show data_directory") || stop "cannot reach :5432"
  [ "$dd" = "$DEMO_DATADIR" ] || stop ":5432 data_directory $dd"; [ "$(head -1 $DEMO_DATADIR/postmaster.pid)" = $PG_PID_EXPECTED ] || stop "postmaster pid changed"
  kill -0 $PG_PID_EXPECTED || stop "postgres not alive"; }
[ "$(git -C $W rev-parse HEAD)" = "$(git -C $W rev-parse $PRODUCT)" ] || stop "W HEAD is not $PRODUCT"
git -C $W diff --quiet HEAD -- . ':!apps/*/next-env.d.ts' || stop "W has tracked modifications"
killset() { local out=$1; KILL=(); : > "$out"
  descend() { local p=$1; echo $p; for c in $(ps -o pid= --ppid $p); do descend $c; done; }
  for p in $APP_PORTS; do local pid root pp pc tree; pid=$(listener_pid $p); [ -n "$pid" ] || stop ":$p not listening"
    root=$pid; while :; do pp=$(ps -o ppid= -p $root | tr -d ' '); [ -n "$pp" ] && [ "$pp" -gt 1 ] || break
      pc=$(ps -o args= -p $pp); case "$pc" in npm\ *|sh\ -c\ *|*/node_modules/.bin/*) root=$pp;; *) break;; esac; done
    tree=$(descend $root | tr '\n' ' '); echo ":$p listener=$pid root=$root pgid=$(ps -o pgid= -p $root | tr -d ' ') tree=$tree" | tee -a "$out"
    for t in $tree; do [ "$t" = $PG_PID_EXPECTED ] && stop "postgres in kill set"
      case "$(readlink /proc/$t/cwd)" in "$OLD"|"$OLD"/*) KILL+=($t);; *) stop "pid $t cwd $(readlink /proc/$t/cwd) not under $OLD";; esac; done; done
  ps -o pid,ppid,pgid,args -p "$(IFS=,; echo "${KILL[*]}")" | cut -c1-170 >> "$out"; }
case "$STEP" in
base) guard_demo_pg; [ -e "$BK" ] && stop "$BK exists"; mkdir -p "$BK"
  for db in rideguard_cloud rideguard_edge; do
    PGOPTIONS='-c default_transaction_read_only=on' pg_dump -h 127.0.0.1 -p 5432 -U rideguard -Fc -f "$BK/$db.dump" $db || stop "pg_dump $db"
    pg_restore -l "$BK/$db.dump" > "$BK/$db.list" || stop "dump $db unreadable"
    counts $db "$RUN/base-counts-$db.txt"; schema_fp $db "$RUN/base-schema-$db.txt"
    echo "  $db: $(stat -c %s $BK/$db.dump) bytes, TABLE DATA=$(grep -c 'TABLE DATA' $BK/$db.list), tables=$(wc -l < $RUN/base-counts-$db.txt), schema lines=$(wc -l < $RUN/base-schema-$db.txt)"; done
  (cd "$BK" && sha256sum rideguard_cloud.dump rideguard_edge.dump > SHA256SUMS && sha256sum -c SHA256SUMS) || stop sha
  cp "$BK/SHA256SUMS" "$RUN/base-SHA256SUMS"; ro rideguard_cloud "select state||' v'||version from student_dismissal where id='bbbb2222-2222-4222-8222-222222222221'" | tee "$RUN/base-jordan.txt"
  pass "dumps + SHA256SUMS in $BK; baseline counts + schema recorded" ;;
plan) guard_demo_pg; killset "$RUN/plan-pids.txt"; echo "  would stop ${#KILL[@]} pids: ${KILL[*]}"; pass "kill plan only (no process touched)" ;;
restart) guard_demo_pg; [ -s "$RUN/base-counts-rideguard_cloud.txt" ] || stop "run base first"
  for p in api-client ui domain device-adapters; do [ -d $W/packages/$p/dist ] || stop "prebuild $p missing"; done
  killset "$RUN/restart-old-pids.txt"
  kill -TERM "${KILL[@]}" 2>/dev/null; for i in $(seq 1 20); do alive=0; for t in "${KILL[@]}"; do kill -0 $t 2>/dev/null && alive=1; done; [ $alive = 0 ] && break; sleep 1; done
  for t in "${KILL[@]}"; do kill -0 $t 2>/dev/null && { echo "  SIGKILL $t"; kill -KILL $t; }; done; sleep 1
  for p in $APP_PORTS; do ss -ltn | grep -qE ":$p\b" && stop ":$p still listening after stop"; done
  guard_demo_pg; echo "  old six stopped; postgres $PG_PID_EXPECTED untouched"
  cd "$W"; export SIGNAL_ACTUATION_ENABLED=false
  unset NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS NEXT_PUBLIC_SYNTHETIC_BEARER RIDEGUARD_ALLOW_DEMO_SEED CLAIMS_RATE_LIMIT_DISABLED AUTH_MODE EDGE_DATABASE_URL
  # keep `next dev` from scaffolding AGENTS.md/CLAUDE.md into apps/ (it does so only when it detects an AI-agent env)
  unset CURSOR_AGENT CURSOR_TRACE_ID CURSOR_EXTENSION_HOST_ROLE AI_AGENT CLAUDECODE CLAUDE_CODE CODEX_CI CODEX_SANDBOX CODEX_THREAD_ID GEMINI_CLI OPENCODE_CLIENT REPL_ID AUGMENT_AGENT ANTIGRAVITY_AGENT
  ( export HOST=127.0.0.1 PORT=4000 CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud
    setsid nohup npm start -w @rideguard/cloud-api > $LOGS/cloud-api.log 2>&1 & )
  for i in $(seq 1 60); do curl -sf -o /dev/null $API/health && break; sleep 1; done
  ( export EDGE_HOST=127.0.0.1 EDGE_PORT=4100 CLOUD_API_BASE_URL=$API EDGE_SCHOOL_ID=$SCHOOL EDGE_DATA_DIR=$EDGE_DATA
    setsid nohup npm start -w @rideguard/edge > $LOGS/edge.log 2>&1 & )
  ( setsid nohup npm run dev -w @rideguard/rcc -- --host 127.0.0.1 --port 5173 --strictPort > $LOGS/rcc.log 2>&1 & )
  ( setsid nohup npm run dev -w @rideguard/teacher-web -- --hostname 127.0.0.1 --port 3002 > $LOGS/teacher.log 2>&1 & )
  ( export NEXT_PUBLIC_CLOUD_API_URL=$API NEXT_PUBLIC_API_MODE=cloud
    setsid nohup npm run dev -w @rideguard/parent-web -- --hostname 127.0.0.1 > $LOGS/parent.log 2>&1 & )
  LOGS=$LOGS "$EV/scripts/start-delegate-web.sh" "$W" || stop "delegate-web start"
  for i in $(seq 1 90); do n=0; for p in $APP_PORTS; do ss -ltn | grep -qE "127\.0\.0\.1:$p\b" && n=$((n+1)); done; [ $n = 6 ] && break; sleep 1; done
  [ $n = 6 ] || stop "only $n/6 listeners after 90s (see $LOGS)"
  for p in $APP_PORTS; do pid=$(listener_pid $p); echo "  :$p pid=$pid cwd=$(readlink /proc/$pid/cwd)"; done | tee "$RUN/restart-new-pids.txt"
  pass "six restarted from $W ($PRODUCT); run verify" ;;
verify) guard_demo_pg; bad=0
  for p in $APP_PORTS; do pid=$(listener_pid $p); l=$(ss -ltnH "sport = :$p" | awk '{print $4}' | tr '\n' ' ')
    cwd=$(readlink /proc/$pid/cwd); act=$(tr '\0' '\n' < /proc/$pid/environ | grep -E '^SIGNAL_ACTUATION_ENABLED=' ); dh=$(tr '\0' '\n' < /proc/$pid/environ | grep -c '^NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS=')
    echo "  :$p pid=$pid bind=$l cwd=$cwd $act demo_helpers_set=$dh"
    [ "$l" = "127.0.0.1:$p " ] || bad=1; case "$cwd" in $W/*) ;; *) bad=1;; esac; [ "$act" = SIGNAL_ACTUATION_ENABLED=false ] || bad=1; [ $dh = 0 ] || bad=1; done
  tr '\0' '\n' < /proc/$(listener_pid 4000)/environ | grep -E '^(CLOUD_DB_DRIVER|CLOUD_DATABASE_URL)=' | sed 's#rideguard:rideguard@#rideguard:***@#'
  tr '\0' '\n' < /proc/$(listener_pid 4100)/environ | grep -E '^EDGE_DATA_DIR='
  for u in $API/health http://127.0.0.1:4100/health http://127.0.0.1:5173/ http://127.0.0.1:3002/ http://127.0.0.1:3003/ http://127.0.0.1:3004/; do
    c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 90 $u); echo "  $c $u"; [ $c = 200 ] || bad=1; done
  curl -s $API/health; echo; curl -s http://127.0.0.1:4100/health | jq -c '{ok,actuationEnabled,signalActuationEnabled,simulationMode,storage:.storage.ok}'
  for a in 01 02 04 05 06 07 a6; do id=33333333-3333-4333-8333-3333333333$a
    node "$EV/scripts/rgreq.mjs" me-$a $id GET /v1/me - - 200 >/dev/null 2>&1 || bad=1
    jq -r '"  /v1/me \(.status) \(.body.actorId) \(.body.displayName) roles=\([.body.memberships[]?.roles[]?] | join(","))"' "$RUN/probes/me-$a.json"; done
  st=$(ro rideguard_cloud "select state||' v'||version||' visit='||visit_id from student_dismissal where id='bbbb2222-2222-4222-8222-222222222221'"); echo "  Jordan …221: $st"
  [ "$st" = "ready_for_pickup v1 visit=bbbb2222-2222-4222-8222-222222222211" ] || bad=1
  for db in rideguard_cloud rideguard_edge; do counts $db "$RUN/verify-counts-$db.txt"; schema_fp $db "$RUN/verify-schema-$db.txt"
    diff "$RUN/base-counts-$db.txt" "$RUN/verify-counts-$db.txt" && echo "  $db: 0 row deltas ($(wc -l < $RUN/verify-counts-$db.txt) tables)" || { echo "  $db ROW DELTAS above"; bad=1; }
    diff "$RUN/base-schema-$db.txt" "$RUN/verify-schema-$db.txt" && echo "  $db: schema unchanged" || { echo "  $db SCHEMA CHANGED above"; bad=1; }; done
  [ $bad = 0 ] || stop "verification failed (see above)"
  pass "6/6 health 200, 127.0.0.1-only, actuation false, /v1/me 200 x7, pages 200, Jordan ready_for_pickup v1, 0 row deltas + schema unchanged (both DBs)" ;;
esac
