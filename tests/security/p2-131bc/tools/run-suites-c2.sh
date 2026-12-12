#!/usr/bin/env bash
# P2-131bc tip 2: product suites on the c2 merge candidate (3f1c8781, in the temp detached worktree), strictly sequential. No pg env except Backend c2 files on the throwaway pg.
set -u; W=/workspace/rideguard-wt-security-p2131bc; M=/workspace/rideguard-wt-security-p2131bc-mutant; cd $M; S=$W/evidence/test-runs/2026-12-03-p2-131bc-security-probe-ruling/suites-c2; mkdir -p $S; L=$S/SUITES-LOG.txt
unset RG_QA_PG_ADMIN_URL CLOUD_DATABASE_URL RG_TEST_TCP_PG CLOUD_DB_DRIVER RG_QA_PG_DB_PREFIX RG_QA_TASK
ts(){ date '+%F %T %Z'; }; run(){ n=$1; shift; echo "[$(ts)] START $n" >> $L; "$@" > $S/$n.log 2>&1; rc=$?; echo "[$(ts)] END $n exit=$rc $(grep -aE '^(ℹ|# )(tests|pass|fail|skipped) ' $S/$n.log | tr '\n' ' ')" >> $L; }
echo "[$(ts)] runtime=$(git rev-parse --short HEAD)" >> $L
run tsc-cloud-api node_modules/.bin/tsc -p services/cloud-api/tsconfig.json --noEmit
run cloud-api-tests-sqljs bash -c 'cd services/cloud-api && node --import tsx --test --test-concurrency=1 test/*.test.ts'
run cloud-api-tests-pglite bash -c 'cd services/cloud-api && CLOUD_DB_DRIVER=pglite node --import tsx --test --test-concurrency=1 test/*.test.ts'
run backend-c2-tcp-pg bash -c 'set -a; . /tmp/pg-p2131bc/env; set +a; export RG_TEST_TCP_PG=1 RG_QA_PG_DB_PREFIX=rg_sec_p2131bc RG_QA_TASK=P2-131bc-c2 RG_QA_PG_GUARD_LOG='$S'/pg-guard-suite.jsonl; cd services/cloud-api && node --import tsx --test --test-concurrency=1 test/p2-131c2-cancel-discard-revert.test.ts test/p2-131bc-dispositions-exit-close.test.ts test/au3-audit-p2-123k.test.ts test/p2-123m-s6-followup.test.ts'
run contracts-tests bash -c 'cd packages/contracts && npm run test'
for f in $S/*.log; do sed -E 's#(postgresql://[^:]+:)[^@]+@#\1***@#g' -i $f; done
echo "ALLDONE $(ts)" >> $L
