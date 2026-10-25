#!/usr/bin/env bash
# P2-085 isolated stack. usage: stack.sh apps-up | api <dbname> [sqljs|pg] | api-down | all-down
W=/workspace/rideguard-wt-qa-p2088pm; E=$W/evidence/test-runs/2026-10-16-p2-088-postmerge; L=$E/logs/stack
mkdir -p $L /tmp/p2085-db /tmp/p2085-edge
export AUTH_MODE=signed-synthetic EDGE_DATA_DIR=/tmp/p2085-edge PRESENTATION_TTL_MS=600000
API=http://127.0.0.1:4185
killport() { for P in $(ss -ltnp | grep -E "127.0.0.1:$1 |:$1 " | grep -oP 'pid=\K[0-9]+' | sort -u); do kill $P 2>/dev/null; done; }
case "$1" in
  apps-up)
    cd $W/apps/teacher-web && NEXT_PUBLIC_API_BASE_URL=$API nohup npx next dev -H localhost -p 3185 > $L/teacher-3185.txt 2>&1 &
    cd $W/apps/parent-web && NEXT_PUBLIC_CLOUD_API_URL=$API NEXT_PUBLIC_API_MODE=auto nohup npx next dev -H localhost -p 3186 > $L/parent-3186.txt 2>&1 &
    cd $W/apps/delegate-web && NEXT_PUBLIC_CLOUD_API_URL=$API NEXT_PUBLIC_API_MODE=auto nohup npx next dev -H localhost -p 3187 > $L/delegate-3187.txt 2>&1 &
    cd $W/apps/rcc && VITE_CLOUD_API_URL=$API nohup npx vite --port 5185 --host 127.0.0.1 --strictPort > $L/rcc-5185.txt 2>&1 &
    sleep 15; for u in http://localhost:3185 http://localhost:3186 http://localhost:3187 http://127.0.0.1:5185; do echo "$u $(curl -s -o /dev/null -w '%{http_code}' --max-time 90 $u)"; done;;
  api)
    killport 4185; sleep 1; name=$2; drv=${3:-sqljs}
    cd $W
    if [ "$drv" = pglite ]; then
      # P2-088q: on-disk PGlite in THIS QA worktree only (infra/pglite/data, gitignored); wiped per pass.
      rm -rf $W/infra/pglite/data
      env -u CLOUD_DATABASE_URL -u CLOUD_SQLITE_PATH CLOUD_DB_DRIVER=pglite PORT=4185 HOST=127.0.0.1 nohup npm start -w @rideguard/cloud-api > $L/api-$name.txt 2>&1 &
    elif [ "$drv" = pg ]; then
      : "${CLOUD_DATABASE_URL:?pg pass needs CLOUD_DATABASE_URL (throwaway)}"
      CLOUD_DB_DRIVER=pg PORT=4185 HOST=127.0.0.1 nohup npm start -w @rideguard/cloud-api > $L/api-$name.txt 2>&1 &
    else
      [ "${KEEP:-0}" = 1 ] || rm -f /tmp/p2085-db/$name.sqlite
      env -u CLOUD_DB_DRIVER -u CLOUD_DATABASE_URL CLOUD_SQLITE_PATH=/tmp/p2085-db/$name.sqlite PORT=4185 HOST=127.0.0.1 nohup npm start -w @rideguard/cloud-api > $L/api-$name.txt 2>&1 &
    fi
    for i in $(seq 1 40); do h=$(curl -s --max-time 2 $API/health) && [ -n "$h" ] && break; sleep 1; done
    echo "health[$name]: $h"; echo "$h" | grep -q "\"persistence\":\"$drv\"" || { echo "DRIVER MISMATCH (want $drv) — abort"; killport 4185; exit 9; };;
  api-down) killport 4185;;
  all-down) for p in 4185 4186 3185 3186 3187 5185 5186 5187 5188 5189 5190; do killport $p; done; sleep 2; pkill -f "next dev -H localhost -p 318[567]"; pkill -f "vite --port 518[5-9]";;
esac
