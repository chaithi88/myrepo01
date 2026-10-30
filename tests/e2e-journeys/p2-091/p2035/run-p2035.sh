#!/usr/bin/env bash
# P2-091 (QA): run tests/e2e/specs/p2-035-delegate-journey.spec.ts on ONE driver against a FRESH data store.
#   apps-up <evid>            start teacher 3185, parent 3186, delegate 3187, RCC 5185 (all -> api :4185)
#   run <sqljs|pglite|pg> <evid>   fresh store + api on :4185 + playwright, then api down + store removed
#   apps-down
# QA ports only (never 5432/4000/3002/3003/5173, never 3285-3287/4285/5285). NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS is never set.
set -uo pipefail
W="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
API=http://127.0.0.1:4185
MINE="4185 3185 3186 3187 5185"
unset NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS
ct() { TZ=America/Chicago date '+%Y-%m-%d %H:%M:%S %Z'; }
killport() { case " $MINE " in *" $1 "*) ;; *) echo "refuse to kill port $1"; return 1;; esac
  for P in $(ss -ltnpH "sport = :$1" | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u); do
    readlink /proc/$P/cwd | grep -q "^$W" && kill "$P" 2>/dev/null; done; }
case "${1:-}" in
  apps-up)
    E=$2; L=$E/logs; mkdir -p $L
    for p in $MINE; do ss -ltnH "sport = :$p" | grep -q . && { echo "port $p busy"; exit 3; }; done
    (cd $W/apps/teacher-web && NEXT_PUBLIC_API_BASE_URL=$API setsid nohup npx next dev -H localhost -p 3185 > $L/teacher-3185.txt 2>&1 &)
    (cd $W/apps/parent-web && NEXT_PUBLIC_CLOUD_API_URL=$API NEXT_PUBLIC_API_BASE_URL=$API NEXT_PUBLIC_API_MODE=auto setsid nohup npx next dev -H localhost -p 3186 > $L/parent-3186.txt 2>&1 &)
    (cd $W/apps/delegate-web && NEXT_PUBLIC_CLOUD_API_URL=$API NEXT_PUBLIC_API_BASE_URL=$API NEXT_PUBLIC_API_MODE=auto setsid nohup npx next dev -H localhost -p 3187 > $L/delegate-3187.txt 2>&1 &)
    (cd $W/apps/rcc && VITE_CLOUD_API_URL=$API setsid nohup npx vite --port 5185 --host 127.0.0.1 --strictPort > $L/rcc-5185.txt 2>&1 &)
    sleep 12; for u in http://localhost:3185 http://localhost:3186 http://localhost:3187 http://127.0.0.1:5185; do echo "$u $(curl -s -o /dev/null -w '%{http_code}' --max-time 180 $u)"; done;;
  run)
    drv=$2; E=$3; L=$E/logs; mkdir -p $L; label=p2035-$drv; T=$(mktemp -d /tmp/p2091-p2035-$drv-XXXX)
    killport 4185; sleep 1
    envs=(AUTH_MODE=signed-synthetic EDGE_DATA_DIR=$T/edge PRESENTATION_TTL_MS=600000 PORT=4185 HOST=127.0.0.1 LOG_LEVEL=info)
    mkdir -p $T/edge; DBNAME=""
    case $drv in
      sqljs) (cd $W && env -u CLOUD_DB_DRIVER -u CLOUD_DATABASE_URL "${envs[@]}" CLOUD_SQLITE_PATH=$T/cloud.sqlite setsid nohup npm start -w @rideguard/cloud-api > $L/api-$label.txt 2>&1 &);;
      pglite)
        if [ -e $W/infra/pglite/data ] && [ ! -L $W/infra/pglite/data ]; then echo "infra/pglite/data exists and is not a QA symlink - abort"; exit 8; fi
        rm -f $W/infra/pglite/data; mkdir -p $T/pglite; ln -s $T/pglite $W/infra/pglite/data
        (cd $W && env -u CLOUD_DATABASE_URL -u CLOUD_SQLITE_PATH "${envs[@]}" CLOUD_DB_DRIVER=pglite setsid nohup npm start -w @rideguard/cloud-api > $L/api-$label.txt 2>&1 &);;
      pg)
        DBNAME=rg_qa_p2091_p2035_$(date +%s)
        URL=$(cd $W && node --import tsx tests/e2e-journeys/p2-091/p2035/make-pg-db.ts $DBNAME $L/migrate-$label.txt 2>>$L/api-$label.txt | tail -1) || { echo "pg db create FAILED"; exit 2; }
        (cd $W && env -u CLOUD_SQLITE_PATH -u RG_QA_PG_ADMIN_URL "${envs[@]}" CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL="$URL" setsid nohup npm start -w @rideguard/cloud-api >> $L/api-$label.txt 2>&1 &);;
      *) echo "driver?"; exit 1;;
    esac
    h=""; for i in $(seq 1 90); do h=$(curl -s --max-time 2 $API/health) && [ -n "$h" ] && break; sleep 1; done
    echo "[$(ct)] $label health: $h" | tee $L/E-$label.txt
    echo "$h" | grep -q "\"persistence\":\"$drv\"" || { echo "DRIVER MISMATCH (want $drv) - abort" | tee -a $L/E-$label.txt; killport 4185; exit 9; }
    (cd $W && DISPLAY=:12 AUTH_MODE=signed-synthetic EDGE_DATA_DIR=$T/edge E2E_API_URL=$API E2E_TEACHER_URL=http://localhost:3185 E2E_PARENT_URL=http://localhost:3186 \
      E2E_DELEGATE_URL=http://localhost:3187 E2E_RCC_URL=http://127.0.0.1:5185 E2E_TEACHER_ENHANCED=1 PLAYWRIGHT_JSON_OUTPUT_NAME=$L/E-$label.json \
      npx playwright test -c tests/e2e/playwright.config.ts --reporter=list,json --output=$T/pw-output tests/e2e/specs/p2-035-delegate-journey.spec.ts >> $L/E-$label.txt 2>&1); rc=$?
    echo "exit=$rc" >> $L/E-$label.txt; echo "[$(ct)] $label exit=$rc" | tee -a $L/E-$label.txt
    [ -d $T/pw-output ] && cp -a $T/pw-output $E/pw-output-$drv 2>/dev/null
    killport 4185; sleep 2
    [ "$drv" = pglite ] && rm -f $W/infra/pglite/data
    [ -n "$DBNAME" ] && (cd $W && node --import tsx tests/e2e-journeys/p2-091/p2035/drop-pg-db.ts $DBNAME 2>>$L/api-$label.txt)
    (cd $W && node --import tsx tests/e2e-journeys/p2-091/redact-evidence.ts $E) >> $L/redact.txt 2>&1 || { echo "REDACTION FAILED"; rc=4; }  # P2-108d: redact captured logs
    rm -rf $T; git -C $W checkout -- evidence/test-runs/2026-10-09-p2-045 2>/dev/null; git -C $W clean -fdq evidence/test-runs/2026-10-09-p2-045 2>/dev/null
    grep -E "✓|✘|passed|failed|flaky|skipped" $L/E-$label.txt | tail -8; exit $rc;;
  apps-down) for p in $MINE; do killport $p; done; sleep 2; pkill -f "next dev -H localhost -p 318[567]"; pkill -f "vite --port 5185"
    [ -n "${2:-}" ] && (cd $W && node --import tsx tests/e2e-journeys/p2-091/redact-evidence.ts $2); true;;  # P2-108d: redact dev-server logs captured under <evid>
  *) echo "usage: run-p2035.sh apps-up|run|apps-down"; exit 1;;
esac
