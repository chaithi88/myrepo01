#!/bin/bash
# Sequential: probe sqljs, pglite, pg (throwaway 55879), then cloud-api tsc.
E=/workspace/rideguard-wt-security-p2088s4/evidence/test-runs/2026-10-16-p2-088s4-security-recheck; cd $E
bash run-probes.sh sqljs; bash run-probes.sh pglite
( source pg-env.sh > pg-preconnect-guard.log 2>&1 && cat pg-preconnect-guard.log && bash run-probes.sh pg )
cd /workspace/rideguard-wt-security-p2088s4/services/cloud-api && (npx tsc --noEmit -p tsconfig.json > $E/tsc-cloud-api.log 2>&1; echo "tsc exit=$?")
echo ALLDONE
