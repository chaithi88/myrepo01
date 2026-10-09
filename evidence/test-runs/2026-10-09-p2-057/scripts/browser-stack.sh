#!/usr/bin/env bash
# TASK-P2-057 browser stack (QA ports only; never 4000/4100/3002/5173/5432).
#   api-up <tag>   : fresh API stack (p2045-stack.mts) on 127.0.0.1:4290 (+ QA fixture 4294) over a FRESH guarded
#                    TCP Postgres database (CLOUD_DB_DRIVER=pg via the P2-045/P2-054 harness; dropped on stop)
#   api-down       : stop it (SIGTERM -> harness drops the database)
#   fe-up          : RCC vite 5281 admin / 5282 proposer / 5283 reviewer / 5284 userOakRcc / 5285 default,
#                    teacher-web localhost:3265, parent-web localhost:3266, delegate-web localhost:3267
#   fe-down        : stop the front-ends started here (PIDs in /tmp/p2057/pids)
source "$(dirname "$0")/lib.sh"
P=/tmp/p2057/pids; mkdir -p $P
API_PORT=4290; FIX_PORT=4294
case "${1:-}" in
  api-up)
    tag=${2:-stack}
    if ss -ltn | grep -qE ":($API_PORT|$FIX_PORT) "; then echo "REFUSING: $API_PORT/$FIX_PORT already bound (stack not fresh)"; exit 3; fi
    proof "browser API stack up ($tag) [pg]"
    ( export CLOUD_DB_DRIVER=pg PRESENTATION_TTL_MS=600000 P2045_API_PORT=$API_PORT P2045_FIXTURE_PORT=$FIX_PORT P2045_EVIDENCE_DIR=$EVID
      exec npx tsx tests/e2e/helpers/p2045-stack.mts ) > "$L/browser-stack-$tag.txt" 2>&1 &
    echo $! > $P/api
    for i in $(seq 1 60); do curl -sf http://127.0.0.1:$API_PORT/health >/dev/null && break; sleep 1; done
    sed -i "s#${PGPW}#***#g" "$L/browser-stack-$tag.txt"
    curl -s http://127.0.0.1:$API_PORT/health; echo; grep -o 'GUARD OK.*' "$L/browser-stack-$tag.txt" | head -c 600; echo ;;
  api-down)
    # Stop only MY stack: the process listening on $API_PORT whose cwd is this worktree (tsx child), then its parent.
    for pid in $(ss -ltnp | grep ":$API_PORT " | grep -oE 'pid=[0-9]+' | cut -d= -f2 | sort -u); do
      if [ "$(readlink /proc/$pid/cwd)" = "$PWD" ]; then ppid=$(ps -o ppid= -p $pid | tr -d ' '); kill -TERM $pid; sleep 3
        [ -n "$ppid" ] && grep -q p2045-stack /proc/$ppid/cmdline 2>/dev/null && kill -TERM $ppid 2>/dev/null; fi
    done
    for i in $(seq 1 20); do ss -ltn | grep -qE ":($API_PORT|$FIX_PORT) " || break; sleep 1; done
    ss -ltn | grep -E ":($API_PORT|$FIX_PORT) " && echo "STILL UP" || echo "api stack down" ;;
  fe-up)
    cd apps/rcc
    for spec in "5281 33333333-3333-4333-8333-333333333304" "5282 33333333-3333-4333-8333-333333404503" "5283 33333333-3333-4333-8333-333333404504" "5284 33333333-3333-4333-8333-333333333301" "5285 -"; do
      set -- $spec
      if [ "$2" = "-" ]; then env VITE_CLOUD_API_URL=http://127.0.0.1:$API_PORT npx vite --port $1 --host 127.0.0.1 --strictPort > $L/fe-rcc-$1.txt 2>&1 &
      else env VITE_CLOUD_API_URL=http://127.0.0.1:$API_PORT VITE_ACTOR_ID=$2 npx vite --port $1 --host 127.0.0.1 --strictPort > $L/fe-rcc-$1.txt 2>&1 & fi
      echo $! > $P/rcc-$1
    done
    cd ../teacher-web && NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:$API_PORT npx next dev -H localhost -p 3265 > $L/fe-teacher-3265.txt 2>&1 & echo $! > $P/teacher
    cd ../parent-web && NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:$API_PORT NEXT_PUBLIC_API_MODE=auto npx next dev -H localhost -p 3266 > $L/fe-parent-3266.txt 2>&1 & echo $! > $P/parent
    cd ../delegate-web && NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:$API_PORT NEXT_PUBLIC_API_MODE=auto npx next dev -H localhost -p 3267 > $L/fe-delegate-3267.txt 2>&1 & echo $! > $P/delegate
    echo started ;;
  fe-down)
    for f in $P/rcc-* $P/teacher $P/parent $P/delegate; do [ -f $f ] && { pkill -TERM -P "$(cat $f)" 2>/dev/null; kill -TERM "$(cat $f)" 2>/dev/null; }; done
    sleep 3; ss -ltn | grep -E ':(5281|5282|5283|5284|5285|3265|3266|3267) ' || echo "front-ends down" ;;
  *) echo "usage: $0 api-up <tag>|api-down|fe-up|fe-down"; exit 2 ;;
esac
