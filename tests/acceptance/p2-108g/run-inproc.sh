# P2-108g items 4 (canonical acceptance pg/sqljs) and 5 (P2-014, p2-088q, handoff-r1-r2 x sqljs/pglite/pg). QA-owned.
# Starts its own throwaway TCP PG (55593, ROOT /tmp/rg-qa-p2108g-pg-acc) only if not already up; does NOT stop it (caller does,
# after the pre-teardown PG-password scan). Fail loud: no fallback.
set -u
cd /workspace/rideguard-wt-qa-p2108q
SHA=f5a52e12  # product code under test (task branch adds only tests/ + evidence/ on top of f5a52e12)
export RG_QA_PG_PORT=55593 RG_QA_PG_ROOT=/tmp/rg-qa-p2108g-pg-acc RG_QA_PG_USER=rg_qa_p2108g_acc
eval "$(bash tests/acceptance/p2-085/throwaway-pg.sh env)"; unset CLOUD_DB_DRIVER
E=$PWD/evidence/test-runs/2026-10-30-p2-108g; ct() { date '+%F %T %Z'; }
mask() { sed -E 's#(://[^:/@ ]+:)[^@ ]+@#\1***@#g'; }
# item 5: P2-014 x3
O=$E/item5-p2014-p2088q-r1r2; mkdir -p $O
node --import tsx tests/acceptance/p2-108/make-migrated-db.ts rg_qa_p2108_g_p2014 2>&1 | mask > $O/p2014-migrate.txt; URL=$(node -e "const u=new URL(process.env.RG_QA_PG_ADMIN_URL); u.pathname='/rg_qa_p2108_g_p2014'; console.log(u.toString())")
for d in sqljs pglite pg; do s=$(ct)
  case $d in pg) envs="CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=$URL";; *) envs="CLOUD_DB_DRIVER=$d";; esac
  (cd services/cloud-api && env -u RG_TEST_TCP_PG $envs node --import tsx --test --test-reporter=spec test/guardian-isolation-p2-014.test.ts) 2>&1 | mask > $O/P2014-$d.txt; rc=${PIPESTATUS[0]}
  echo "$SHA P2014 $d rc=$rc start=$s end=$(ct) cmd='cd services/cloud-api && CLOUD_DB_DRIVER=$d$( [ $d = pg ] && echo ' CLOUD_DATABASE_URL=<55593/rg_qa_p2108_g_p2014>') node --import tsx --test --test-reporter=spec test/guardian-isolation-p2-014.test.ts'" >> $O/times.txt; done
(cd services/cloud-api && node --input-type=module -e "
import pg from 'pg'; const c=new pg.Client({connectionString:'$URL'}); await c.connect();
const r=(await c.query(\"select current_database() d, inet_server_port() p, (select count(*) from tenant)::int tenants\")).rows[0]; console.log(JSON.stringify(r)); await c.end();") 2>&1 | mask > $O/P2014-pg-db-proof.txt
for d in sqljs pglite pg; do
  for t in "P2088Q tests/acceptance/p2-088q/guardian-reserve-commit.test.ts" "P2085 tests/acceptance/p2-085/handoff-r1-r2.test.ts"; do set -- $t; s=$(ct)
    if [ $d = pg ]; then env ${1}_DRIVER=$d RG_QA_PG_GUARD_LOG=$O/pg-guard-$1-pg.jsonl.txt node --import tsx --test --test-reporter=spec $2 2>&1 | mask > $O/$1-$d.txt; rc=${PIPESTATUS[0]}
    else env -u RG_QA_PG_ADMIN_URL ${1}_DRIVER=$d node --import tsx --test --test-reporter=spec $2 2>&1 | mask > $O/$1-$d.txt; rc=${PIPESTATUS[0]}; fi
    echo "$SHA $1 $d rc=$rc start=$s end=$(ct) cmd='${1}_DRIVER=$d$( [ $d = pg ] && echo ' RG_QA_PG_ADMIN_URL=<55593>') node --import tsx --test --test-reporter=spec $2'" >> $O/times.txt; done; done
# item 4: acceptance pg (11) then sqljs (12)
O=$E/item4-acceptance; mkdir -p $O; cp $E/../2026-10-30-p2-108/item3-acceptance/file-list.txt $O/file-list.txt
ACC=$(cat $O/file-list.txt | tr '\n' ' '); ACC_PG=$(grep -v "p2-080/" $O/file-list.txt | tr '\n' ' ')
s=$(ct); CLOUD_DB_DRIVER=pg RG_QA_PG_DB_PREFIX=rg_qa_p2108gacc RG_QA_PG_GUARD_LOG=$O/pg-guard-acceptance.jsonl.txt node --import tsx --test --test-reporter=spec $ACC_PG 2>&1 | mask > $O/A-acceptance-pg.txt; rc=${PIPESTATUS[0]}
echo "$SHA pg rc=$rc start=$s end=$(ct) cmd='CLOUD_DB_DRIVER=pg RG_QA_PG_ADMIN_URL=<55593> RG_QA_PG_DB_PREFIX=rg_qa_p2108gacc node --import tsx --test --test-reporter=spec <11 files, file-list.txt minus p2-080>'" >> $O/times.txt
s=$(ct); env -u CLOUD_DB_DRIVER -u RG_QA_PG_ADMIN_URL P2080_DRIVERS=sqljs node --import tsx --test --test-reporter=spec $ACC 2>&1 | mask > $O/A-acceptance-sqljs.txt; rc=${PIPESTATUS[0]}
echo "$SHA sqljs rc=$rc start=$s end=$(ct) cmd='P2080_DRIVERS=sqljs node --import tsx --test --test-reporter=spec <12 files, file-list.txt>'" >> $O/times.txt
echo INPROC-DONE
