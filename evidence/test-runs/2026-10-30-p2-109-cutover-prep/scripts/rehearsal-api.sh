#!/bin/bash
# P2-109: (re)start the throwaway cloud-api on 127.0.0.1:4910 against :55432/<db>. stop: rehearsal-api.sh stop
pkill -TERM -f "rideguard-wt-devops-p2109/node_modules/.bin/tsx src/index.ts"; for i in $(seq 20); do ss -ltnH 'sport = :4910' | grep -q . || break; sleep 0.5; done
[ "${1:-}" = stop ] && exit 0
case "$1" in p2109_*) ;; *) echo "REFUSE db"; exit 9;; esac
cd /workspace/rideguard-wt-devops-p2109/services/cloud-api && (export HOST=127.0.0.1 PORT=4910 CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:55432/$1 SIGNAL_ACTUATION_ENABLED=false; unset EDGE_DATABASE_URL PGOPTIONS; setsid nohup npm start > /workspace/rideguard-rehearsal/p2109-rehearsal3-cloud-api-$1.log 2>&1 &)
for i in $(seq 40); do curl -sf http://127.0.0.1:4910/health >/dev/null && break; sleep 0.5; done; curl -s http://127.0.0.1:4910/health; echo " db=$1"
