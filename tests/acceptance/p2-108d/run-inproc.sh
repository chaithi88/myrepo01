set -u
cd /workspace/rideguard-wt-qa-p2108q
export RG_QA_PG_PORT=55580 RG_QA_PG_ROOT=/tmp/rg-qa-p2108d-pg RG_QA_PG_USER=rg_qa_p2108d
eval "$(bash tests/acceptance/p2-085/throwaway-pg.sh env)"; unset CLOUD_DB_DRIVER
E=$PWD/evidence/test-runs/2026-10-30-p2-108d; ct() { date '+%F %T %Z'; }
mask() { sed -E 's#(://[^:/@ ]+:)[^@ ]+@#\1***@#g'; }
# item 8: P2-107 races 3 drivers (+ P2-110 new test for context)
O=$E/item8-p2107; mkdir -p $O
for f in invitation-decide-atomic-p2-107 delegation-create-atomic-p2-110 invitation-token-idempotency-p2-105 delegation-claim-token-idempotency-p2-105b; do s=$(ct)
  (cd services/cloud-api && RG_TEST_TCP_PG=1 RG_QA_PG_GUARD_LOG=$O/pg-guard-$f.jsonl.txt node --import tsx --test --test-reporter=spec --test-concurrency=1 test/$f.test.ts) 2>&1 | mask > $O/$f-3drivers.txt; rc=${PIPESTATUS[0]}
  echo "66775d3 $f rc=$rc start=$s end=$(ct) cmd='cd services/cloud-api && RG_TEST_TCP_PG=1 RG_QA_PG_ADMIN_URL=<55580> node --import tsx --test --test-reporter=spec --test-concurrency=1 test/$f.test.ts'" >> $O/times.txt; done
# item 10: P2-014 on pg (+sqljs, pglite)
O=$E/item10-p2014; mkdir -p $O
node --import tsx tests/acceptance/p2-108/make-migrated-db.ts rg_qa_p2108_d_p2014 2>&1 | mask > $O/p2014-migrate.txt; URL=$(node -e "const u=new URL(process.env.RG_QA_PG_ADMIN_URL); u.pathname='/rg_qa_p2108_d_p2014'; console.log(u.toString())")
for d in pg sqljs pglite; do s=$(ct)
  case $d in pg) envs="CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=$URL";; sqljs) envs="CLOUD_DB_DRIVER=sqljs";; pglite) envs="CLOUD_DB_DRIVER=pglite";; esac
  (cd services/cloud-api && env -u RG_TEST_TCP_PG $envs node --import tsx --test --test-reporter=spec test/guardian-isolation-p2-014.test.ts) 2>&1 | mask > $O/P2014-$d.txt; rc=${PIPESTATUS[0]}
  echo "66775d3 P2014 $d rc=$rc start=$s end=$(ct) cmd='cd services/cloud-api && CLOUD_DB_DRIVER=$d $( [ $d = pg ] && echo 'CLOUD_DATABASE_URL=<55580/rg_qa_p2108_d_p2014>') node --import tsx --test --test-reporter=spec test/guardian-isolation-p2-014.test.ts'" >> $O/times.txt; done
(cd services/cloud-api && node --input-type=module -e "
import pg from 'pg'; const c=new pg.Client({connectionString:'$URL'}); await c.connect();
const r=(await c.query(\"select current_database() d, inet_server_port() p, (select count(*) from tenant)::int tenants, (select json_object_agg(state,n) from (select state,count(*)::int n from guardian_invitation group by state) x) inv\")).rows[0]; console.log(JSON.stringify(r)); await c.end();") 2>&1 | mask > $O/P2014-pg-db-proof.txt
# item 9: acceptance pg (11) then sqljs (12)
O=$E/item9-acceptance; mkdir -p $O; cp $E/../2026-10-30-p2-108/item3-acceptance/file-list.txt $O/file-list.txt
ACC=$(cat $O/file-list.txt | tr '\n' ' '); ACC_PG=$(grep -v "p2-080/" $O/file-list.txt | tr '\n' ' ')
s=$(ct); CLOUD_DB_DRIVER=pg RG_QA_PG_DB_PREFIX=rg_qa_p2108dacc RG_QA_PG_GUARD_LOG=$O/pg-guard-acceptance.jsonl.txt node --import tsx --test --test-reporter=spec $ACC_PG 2>&1 | mask > $O/A-acceptance-pg.txt; rc=${PIPESTATUS[0]}
echo "66775d3 pg rc=$rc start=$s end=$(ct) cmd='CLOUD_DB_DRIVER=pg RG_QA_PG_ADMIN_URL=<55580> RG_QA_PG_DB_PREFIX=rg_qa_p2108dacc RG_QA_PG_GUARD_LOG=… node --import tsx --test --test-reporter=spec <11 files>'" >> $O/times.txt
s=$(ct); env -u CLOUD_DB_DRIVER -u RG_QA_PG_ADMIN_URL P2080_DRIVERS=sqljs node --import tsx --test --test-reporter=spec $ACC 2>&1 | mask > $O/A-acceptance-sqljs.txt; rc=${PIPESTATUS[0]}
echo "66775d3 sqljs rc=$rc start=$s end=$(ct) cmd='P2080_DRIVERS=sqljs node --import tsx --test --test-reporter=spec <12 files>'" >> $O/times.txt
echo INPROC-DONE
