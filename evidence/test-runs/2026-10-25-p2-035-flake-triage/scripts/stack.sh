#!/usr/bin/env bash
# P2-035 flake triage (Oct 25) isolated stack. Ports: api 4285, teacher 3285, parent 3286, delegate 3287, RCC 5285.
# Data: /tmp/p2035-triage only (PGlite dir is reached via a temporary symlink infra/pglite/data -> /tmp/p2035-triage/pglite).
# usage: stack.sh apps-up | api <label> [pglite|sqljs] | api-down | all-down
W=/workspace/rideguard-wt-qa-p2088pm; E=$W/evidence/test-runs/2026-10-25-p2-035-flake-triage; L=$E/logs/stack; T=/tmp/p2035-triage
mkdir -p $L $T/edge $T/db
export AUTH_MODE=signed-synthetic EDGE_DATA_DIR=$T/edge PRESENTATION_TTL_MS=600000
API=http://localhost:4285
MINE="4285 3285 3286 3287 5285"
killport() { case " $MINE " in *" $1 "*) ;; *) echo "refuse to kill port $1"; return 1;; esac
  for P in $(ss -ltnp | grep -E "[:.]$1 " | grep -oP 'pid=\K[0-9]+' | sort -u); do kill $P 2>/dev/null; done; }
case "$1" in
  apps-up)
    cd $W/apps/teacher-web && NEXT_PUBLIC_API_BASE_URL=$API nohup npx next dev -H localhost -p 3285 > $L/teacher-3285.txt 2>&1 &
    cd $W/apps/parent-web && NEXT_PUBLIC_CLOUD_API_URL=$API NEXT_PUBLIC_API_BASE_URL=$API NEXT_PUBLIC_API_MODE=auto nohup npx next dev -H localhost -p 3286 > $L/parent-3286.txt 2>&1 &
    cd $W/apps/delegate-web && NEXT_PUBLIC_CLOUD_API_URL=$API NEXT_PUBLIC_API_BASE_URL=$API NEXT_PUBLIC_API_MODE=auto nohup npx next dev -H localhost -p 3287 > $L/delegate-3287.txt 2>&1 &
    cd $W/apps/rcc && VITE_CLOUD_API_URL=$API nohup npx vite --port 5285 --host 127.0.0.1 --strictPort > $L/rcc-5285.txt 2>&1 &
    sleep 15; for u in http://localhost:3285 http://localhost:3286 http://localhost:3287 http://127.0.0.1:5285; do echo "$u $(curl -s -o /dev/null -w '%{http_code}' --max-time 120 $u)"; done;;
  api)
    killport 4285; sleep 1; name=$2; drv=${3:-pglite}; cd $W
    if [ "$drv" = pglite ]; then
      rm -rf $T/pglite; mkdir -p $T/pglite
      [ -L infra/pglite/data ] || { [ -e infra/pglite/data ] && { echo "infra/pglite/data exists and is not our symlink — abort"; exit 8; }; ln -s $T/pglite infra/pglite/data; }
      env -u CLOUD_DATABASE_URL -u CLOUD_SQLITE_PATH LOG_LEVEL=info CLOUD_DB_DRIVER=pglite PORT=4285 HOST=127.0.0.1 nohup npm start -w @rideguard/cloud-api > $L/api-$name.txt 2>&1 &
    else
      rm -f $T/db/$name.sqlite
      env -u CLOUD_DB_DRIVER -u CLOUD_DATABASE_URL LOG_LEVEL=info CLOUD_SQLITE_PATH=$T/db/$name.sqlite PORT=4285 HOST=127.0.0.1 nohup npm start -w @rideguard/cloud-api > $L/api-$name.txt 2>&1 &
    fi
    for i in $(seq 1 60); do h=$(curl -s --max-time 2 http://127.0.0.1:4285/health) && [ -n "$h" ] && break; sleep 1; done
    echo "health[$name]: $h"; echo "$h" | grep -q "\"persistence\":\"$drv\"" || { echo "DRIVER MISMATCH (want $drv) — abort"; killport 4285; exit 9; };;
  api-down) killport 4285;;
  all-down) for p in $MINE; do killport $p; done; sleep 2
    pkill -f "next dev -H localhost -p 328[567]"; pkill -f "vite --port 5285"
    [ -L $W/infra/pglite/data ] && rm $W/infra/pglite/data; true;;
esac
