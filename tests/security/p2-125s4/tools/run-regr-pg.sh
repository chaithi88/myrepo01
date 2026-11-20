#!/usr/bin/env bash
# rerun of pg legs with root probe-db compatible prefix (see BATCH-SUMMARY NOTE)
cd /workspace/rideguard-wt-security-p2125s4; T=tests/security/p2-125s4/tools; W=$PWD
export RG_QA_PG_DB_PREFIX=rg_sec_p2125s_s4; unset RG_QA_TASK
$T/run-batch.sh fixed regr23f16cb2-pgR $W fixed "pg" "p2-125s-r2-nf14 p2-125s-r2-races p2-125s-r2-nf20-delegate p2-125s-r2-nf21-repro p2-125s3-nf21-consistency p2-125s-r2-samekey p2-125s-r2-p2123e-races p2-125s-r2-elines p2-125s-recheck"
PROBE_STRESS=90 $T/run-batch.sh fixed regr23f16cb2-stress90-pgR $W fixed "pg" "p2-125s3-lockstress"
$T/run-batch.sh fixed recheck23f16cb2-pgR $W fixed "pg" "p2-125s3-nf19-sweep p2-125s3-nf19-body p2-125s3-cisites"
echo REGRPG-ALLDONE >> evidence/test-runs/2026-11-20-p2-125s4-security-p2123j-recheck/fixed/BATCH-SUMMARY.txt
