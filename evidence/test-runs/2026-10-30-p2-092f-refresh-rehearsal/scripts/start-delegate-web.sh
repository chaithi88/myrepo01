#!/bin/bash
# P2-092f: start delegate-web for the demo refresh, loopback only, 127.0.0.1:3004.
# DO NOT RUN until Coordinator gives the refresh go (after QA P2-091 + Security P2-091s pass on the final tip).
# usage: start-delegate-web.sh [worktree]   (default: the refresh serving worktree you pass in, else p2092f)
# Needs: npm ci + the four prebuilds (domain, api-client, device-adapters, ui) in that worktree (runbook §1h).
set -euo pipefail
W=${1:-/workspace/rideguard-wt-devops-p2092f}
LOGS=${LOGS:-$W/evidence/demo-logs}
mkdir -p "$LOGS"
cd "$W"
for p in api-client ui; do [ -d packages/$p/dist ] || { echo "missing packages/$p/dist: run the §1h prebuilds first"; exit 2; }; done
if ss -ltn | grep -qE ':3004\b'; then echo "refusing: something already listens on :3004"; ss -ltnp | grep -E ':3004\b'; exit 3; fi
export SIGNAL_ACTUATION_ENABLED=false
export NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000 NEXT_PUBLIC_API_MODE=cloud
unset NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS NEXT_PUBLIC_SYNTHETIC_BEARER
# package script is `next dev -p 3004`; `-- -H 127.0.0.1` is appended -> `next dev -p 3004 -H 127.0.0.1`
nohup npm run dev -w @rideguard/delegate-web -- -H 127.0.0.1 > "$LOGS/delegate-web.log" 2>&1 &
NPM_PID=$!
echo "$NPM_PID" > "$LOGS/delegate-web.npm.pid"
for i in $(seq 1 60); do ss -ltn | grep -qE '127\.0\.0\.1:3004\b' && break; sleep 1; done
LPID=$(ss -ltnpH 'sport = :3004' | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2 || true)
echo "${LPID:-}" > "$LOGS/delegate-web.pid"
echo "[start-delegate-web] $(date '+%F %T %Z') npm pid=$NPM_PID listener pid=${LPID:-none} log=$LOGS/delegate-web.log"
ss -ltnp | grep -E ':3004\b' || { echo "not listening on :3004 after 60s; see log"; exit 4; }
if ss -ltnH 'sport = :3004' | awk '{print $4}' | grep -qvE '^127\.0\.0\.1:3004$'; then
  echo "WRONG BIND (not 127.0.0.1 only): stopping"; kill "$NPM_PID" ${LPID:-} 2>/dev/null; exit 5; fi
echo "[start-delegate-web] OK: bound 127.0.0.1:3004 only"
