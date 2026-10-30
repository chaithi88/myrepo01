# P2-108f item 4 re-run after the QA fixture fix (b78051c0). Uses throwaway PG 55582 (already up). QA-owned. Fail loud.
set -u
cd /workspace/rideguard-wt-qa-p2108q
SHA=e87e7be9
export RG_QA_PG_PORT=55582 RG_QA_PG_ROOT=/tmp/rg-qa-p2108f-pg-acc RG_QA_PG_USER=rg_qa_p2108f_acc
eval "$(bash tests/acceptance/p2-085/throwaway-pg.sh env)"; unset CLOUD_DB_DRIVER
E=$PWD/evidence/test-runs/2026-10-30-p2-108f; ct() { date '+%F %T %Z'; }
mask() { sed -E 's#(://[^:/@ ]+:)[^@ ]+@#\1***@#g'; }
O=$E/item4-acceptance/rerun-after-qa-fixture-fix; mkdir -p $O; cp $E/item4-acceptance/file-list.txt $O/file-list.txt
ACC=$(cat $O/file-list.txt | tr '\n' ' '); ACC_PG=$(grep -v "p2-080/" $O/file-list.txt | tr '\n' ' ')
s=$(ct); CLOUD_DB_DRIVER=pg RG_QA_PG_DB_PREFIX=rg_qa_p2108facc2 RG_QA_PG_GUARD_LOG=$O/pg-guard-acceptance.jsonl.txt node --import tsx --test --test-reporter=spec $ACC_PG 2>&1 | mask > $O/A-acceptance-pg.txt; rc=${PIPESTATUS[0]}
echo "$SHA(+tests $(git rev-parse --short HEAD)) pg rc=$rc start=$s end=$(ct) cmd='CLOUD_DB_DRIVER=pg RG_QA_PG_ADMIN_URL=<55582> RG_QA_PG_DB_PREFIX=rg_qa_p2108facc2 node --import tsx --test --test-reporter=spec <11 files>'" >> $O/times.txt
s=$(ct); env -u CLOUD_DB_DRIVER -u RG_QA_PG_ADMIN_URL P2080_DRIVERS=sqljs node --import tsx --test --test-reporter=spec $ACC 2>&1 | mask > $O/A-acceptance-sqljs.txt; rc=${PIPESTATUS[0]}
echo "$SHA(+tests $(git rev-parse --short HEAD)) sqljs rc=$rc start=$s end=$(ct) cmd='P2080_DRIVERS=sqljs node --import tsx --test --test-reporter=spec <12 files>'" >> $O/times.txt
echo RERUN-DONE
