# P2-108i item 6 (copied from p2-108h) (QA-owned): quick sanity on 25eea934 over TCP pg: canonical acceptance (pg, 11 files) + P2-108g NF-18 journey.
# Uses the 108i throwaway PG (55595, ROOT /tmp/rg-qa-p2108i-pg-main); does NOT start/stop it. Fail loud, no fallback.
set -u
cd /workspace/rideguard-wt-qa-p2108q
SHA=25eea934
export RG_QA_PG_PORT=55595 RG_QA_PG_ROOT=/tmp/rg-qa-p2108i-pg-main RG_QA_PG_USER=rg_qa_p2108i
eval "$(env -u RG_QA_PG_ADMIN_URL -u RG_QA_PG_DB_PREFIX bash tests/acceptance/p2-085/throwaway-pg.sh env)"; unset CLOUD_DB_DRIVER
E=$PWD/evidence/test-runs/2026-10-30-p2-108i/item6-sanity; mkdir -p $E; ct() { date '+%F %T %Z'; }
mask() { sed -E 's#(://[^:/@ ]+:)[^@ ]+@#\1***@#g'; }
cp evidence/test-runs/2026-10-30-p2-108g/item4-acceptance/file-list.txt $E/file-list.txt
ACC_PG=$(grep -v "p2-080/" $E/file-list.txt | tr '\n' ' ')
s=$(ct); CLOUD_DB_DRIVER=pg RG_QA_PG_DB_PREFIX=rg_qa_p2108iacc RG_QA_PG_GUARD_LOG=$E/pg-guard-acceptance.jsonl.txt node --import tsx --test --test-reporter=spec $ACC_PG 2>&1 | mask > $E/acceptance-pg.txt; rc=${PIPESTATUS[0]}
echo "$SHA acceptance pg rc=$rc start=$s end=$(ct) cmd='CLOUD_DB_DRIVER=pg RG_QA_PG_ADMIN_URL=<55595> RG_QA_PG_DB_PREFIX=rg_qa_p2108iacc node --import tsx --test --test-reporter=spec <11 files = file-list.txt minus p2-080>'" >> $E/times.txt
mkdir -p $E/nf18
s=$(ct); P2108G_OUT=$E/nf18 node --import tsx --test --test-reporter=spec tests/acceptance/p2-108g/nf18-two-session-journey.test.ts 2>&1 | mask > $E/nf18-journey-pg.txt; rc=${PIPESTATUS[0]}
echo "$SHA nf18 journey pg rc=$rc start=$s end=$(ct) cmd='P2108G_OUT=<item6-sanity/nf18> RG_QA_PG_ADMIN_URL=<55595> node --import tsx --test --test-reporter=spec tests/acceptance/p2-108g/nf18-two-session-journey.test.ts'" >> $E/times.txt
echo ITEM6-DONE
