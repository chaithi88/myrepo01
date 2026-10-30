#!/bin/bash
# P2-090b: start the e453dc0 demo services exactly as P2-090 / runbook §5 (no migrations, no seed)
W=/workspace/rideguard-wt-devops-p2089; LOGS=$W/evidence/test-runs/2026-10-30-p2-090b-restart-recovery/logs; cd $W
export SIGNAL_ACTUATION_ENABLED=false
( export HOST=127.0.0.1 PORT=4000 CLOUD_DB_DRIVER=pg \
    CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud
  nohup npm start -w @rideguard/cloud-api > $LOGS/cloud-api.log 2>&1 & )
( export EDGE_HOST=127.0.0.1 EDGE_PORT=4100 CLOUD_API_BASE_URL=http://127.0.0.1:4000 \
    EDGE_SCHOOL_ID=22222222-2222-4222-8222-222222222201 \
    EDGE_DATA_DIR=/workspace/rideguard-wt-devops-p2038/services/edge/data
  nohup npm start -w @rideguard/edge > $LOGS/edge.log 2>&1 & )
nohup npm run dev -w @rideguard/rcc -- --host 127.0.0.1 --port 5173 --strictPort > $LOGS/rcc.log 2>&1 &
nohup npm run dev -w @rideguard/teacher-web -- --hostname 127.0.0.1 --port 3002 > $LOGS/teacher.log 2>&1 &
NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000 NEXT_PUBLIC_API_MODE=cloud \
  nohup npm run dev -w @rideguard/parent-web -- --hostname 127.0.0.1 > $LOGS/parent.log 2>&1 &
