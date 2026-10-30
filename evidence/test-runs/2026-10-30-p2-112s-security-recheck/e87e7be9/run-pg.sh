#!/usr/bin/env bash
# P2-112s e87e7be9 pg leg (sequential, throwaway pg 127.0.0.1:55883, never 5432/rideguard_cloud)
set -u
cd "$(dirname "$0")/.."
bash pg-setup.sh || { echo "PG SETUP FAILED"; exit 1; }
source pg-env.sh || { echo "PRECONNECT GUARD FAILED"; exit 1; }
export OUT=e87e7be9
PROBES=p2112s bash run.sh pg e87e7be9
PROBE_CASE_EXPECT=reject422 PROBES=p2112s-case bash run.sh pg e87e7be9
PROBE_CASE_EXPECT=claim PROBES=p2112s-case bash run.sh pg b2e01c1f -control-claim
PROBES=p2113s-uuidcase bash run.sh pg e87e7be9
PROBES=p2113s-uuidcase bash run.sh pg b2e01c1f -control
for p in p2091s-nf9 p2091s p2101s-nf10 p2101s-nf11 p2101s p2106s-inv p2106s-tokens p2108s-nf16 p2108s-qr-wrongchild p2108s-tokens p2110s-deleg p2111s-nf17; do PROBES=$p bash run.sh pg e87e7be9; done
bash pg-teardown.sh 2>&1 | tee e87e7be9/pg-teardown.log
echo PGDONE
