#!/usr/bin/env bash
# One diagnostic rerun of p2-035 on PGlite (fresh on-disk data dir) after the first-pass failure.
W=/workspace/rideguard-wt-qa-p2088pm; E=$W/evidence/test-runs/2026-10-16-p2-088-postmerge; S=$E/scripts; L=$E/logs; cd $W
exec >> $L/runall.txt 2>&1; echo "== rerun pglite p2035 $(date)"; export AUTH_MODE=signed-synthetic
rm -rf /tmp/p2085-db /tmp/p2085-edge $W/infra/pglite/data; mkdir -p /tmp/p2085-db /tmp/p2085-edge
$S/stack.sh apps-up < /dev/null > $L/stack/apps-up-rerun.txt 2>&1
$S/stack.sh api pglite-p2035-rerun pglite | tee -a $L/health-all.txt
$S/e2e.sh pglite-p2035-rerun tests/e2e/specs/p2-035-delegate-journey.spec.ts
$S/stack.sh all-down; rm -rf /tmp/p2085-db /tmp/p2085-edge $W/infra/pglite/data; echo "== rerun done $(date)"
