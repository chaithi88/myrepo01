#!/usr/bin/env bash
# P2-085: P2-045/P2-057 browser stack on P2-085 ports. up <tag> [sqljs|pg] | down | rcc-up | rcc-down
W=/workspace/rideguard-wt-qa-p2085; E=$W/evidence/test-runs/2026-10-16-p2-085b; L=$E/logs/stack; cd $W
export AUTH_MODE=signed-synthetic EDGE_DATA_DIR=/tmp/p2085-edge PRESENTATION_TTL_MS=600000
killport() { for P in $(ss -ltnp | grep -E ":$1 " | grep -oP 'pid=\K[0-9]+' | sort -u); do kill $P 2>/dev/null; done; }
case "$1" in
  up) tag=$2; drv=${3:-sqljs}; killport 4185; killport 4186; sleep 2; rm -f /tmp/p2085-db/p2045-$tag.sqlite
    if [ "$drv" = pg ]; then ( export CLOUD_DB_DRIVER=pg P2045_API_PORT=4185 P2045_FIXTURE_PORT=4186 P2045_EVIDENCE_DIR=$E P2045_DB=/tmp/p2085-db/p2045-$tag.sqlite; exec npx tsx tests/e2e/helpers/p2045-stack.mts ) > $L/p2045-$tag.txt 2>&1 &
    else ( unset CLOUD_DB_DRIVER CLOUD_DATABASE_URL; export P2045_API_PORT=4185 P2045_FIXTURE_PORT=4186 P2045_EVIDENCE_DIR=$E P2045_DB=/tmp/p2085-db/p2045-$tag.sqlite; exec npx tsx tests/e2e/helpers/p2045-stack.mts ) > $L/p2045-$tag.txt 2>&1 & fi
    for i in $(seq 1 60); do curl -sf http://127.0.0.1:4185/health >/dev/null && break; sleep 1; done
    h=$(curl -s http://127.0.0.1:4185/health); echo "health[p2045-$tag]: $h"; echo "$h" | grep -q "\"persistence\":\"$drv\"" || { echo "DRIVER MISMATCH"; exit 9; };;
  down) killport 4185; killport 4186;;
  rcc-up) cd apps/rcc
    for spec in "5187 33333333-3333-4333-8333-333333333304" "5188 33333333-3333-4333-8333-333333404503" "5189 33333333-3333-4333-8333-333333404504" "5190 33333333-3333-4333-8333-333333333301"; do set -- $spec
      VITE_CLOUD_API_URL=http://127.0.0.1:4185 VITE_ACTOR_ID=$2 nohup npx vite --port $1 --host 127.0.0.1 --strictPort > $L/rcc-$1.txt 2>&1 & done; sleep 8;;
  rcc-down) for p in 5187 5188 5189 5190; do killport $p; done;;
esac
