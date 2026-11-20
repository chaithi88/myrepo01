#!/usr/bin/env bash
# P2-125s4 item 5+7: regression probes on 23f16cb2, 3 drivers, sequential. Lockstress reduced to 90 rounds (PROBE_STRESS=90).
cd /workspace/rideguard-wt-security-p2125s4; T=tests/security/p2-125s4/tools; W=$PWD
$T/run-batch.sh fixed regr23f16cb2 $W fixed "pg pglite sqljs" "p2-125s-r2-nf14 regr-p2115s-nf18-oracle-VERBATIM p2-125s-r2-races p2-125s-r2-nf20-delegate p2-125s-r2-nf21-repro p2-125s3-nf21-consistency p2-125s-r2-samekey p2-125s-r2-p2123e-races p2-125s-r2-elines p2-125s-recheck"
PROBE_STRESS=90 $T/run-batch.sh fixed regr23f16cb2-stress90 $W fixed "pg pglite sqljs" "p2-125s3-lockstress"
$T/run-batch.sh fixed recheck23f16cb2 $W fixed "pg pglite sqljs" "p2-125s3-nf19-sweep p2-125s3-nf19-body"
$T/run-batch.sh fixed recheck23f16cb2 $W fixed "pg" "p2-125s3-cisites"
echo REGR-ALLDONE >> evidence/test-runs/2026-11-20-p2-125s4-security-p2123j-recheck/fixed/BATCH-SUMMARY.txt
