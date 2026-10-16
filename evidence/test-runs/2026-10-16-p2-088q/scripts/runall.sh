#!/usr/bin/env bash
# P2-088q sequential driver passes (sqljs -> pglite -> pg). Fresh DB files/dirs per pass.
W=/workspace/rideguard-wt-qa-p2088q; E=$W/evidence/test-runs/2026-10-16-p2-088q; S=$E/scripts; L=$E/logs; cd $W
mkdir -p $L/stack; exec >> $L/runall.txt 2>&1
fresh() { rm -rf /tmp/p2085-db /tmp/p2085-edge $W/infra/pglite/data; mkdir -p /tmp/p2085-db /tmp/p2085-edge; }
echo "== start $(date)"; ss -ltnp > $L/ports-start.txt
$S/stack.sh apps-up < /dev/null > $L/stack/apps-up.txt 2>&1
(cd apps/rcc && VITE_CLOUD_API_URL=http://127.0.0.1:4185 VITE_ACTOR_ID=33333333-3333-4333-8333-333333333303 VITE_SCHOOL_ID=22222222-2222-4222-8222-222222222202 nohup npx vite --port 5186 --host 127.0.0.1 --strictPort > $L/stack/rcc-5186.txt 2>&1 < /dev/null &)
sleep 8; echo "5186 $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5186)"
for step in "${@:-browser-sqljs drv-pglite browser-pglite pg browser-pg}"; do :; done
for step in ${STEPS:-browser-sqljs drv-pglite browser-pglite pg browser-pg}; do
  echo "== $step $(date +%T)"; fresh
  case $step in
    browser-*) SKIP_LIVE=1 $S/full.sh browser ${step#browser-} < /dev/null ;;
    drv-pglite) $S/full.sh drv-pglite < /dev/null ;;
    pg) tests/acceptance/p2-085/throwaway-pg.sh start; $S/full.sh api-pg < /dev/null ;;
  esac
done
$S/stack.sh all-down; tests/acceptance/p2-085/throwaway-pg.sh stop; fresh; rm -rf /tmp/p2085-db /tmp/p2085-edge
ss -ltnp > $L/ports-end.txt; echo "== done $(date)"
