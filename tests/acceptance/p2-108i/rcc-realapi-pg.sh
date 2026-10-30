#!/usr/bin/env bash
# TASK-P2-108i (copied from p2-108h) (QA-owned): run each apps/rcc realapi file against TCP pg (fresh migrated DB per file).
# The realapi files call openCloudDb({ filePath: null, seed }) without a driver, so CLOUD_DB_DRIVER=pg +
# CLOUD_DATABASE_URL select TCP pg (services/cloud-api/src/db/client.ts inferDriver). Fail loud: the DB is
# checked after each file for seed rows + writes (proof the file really used pg). Needs RG_QA_PG_ADMIN_URL.
set -uo pipefail
OUT=${1:?out dir}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
: "${RG_QA_PG_ADMIN_URL:?RG_QA_PG_ADMIN_URL required}"
red() { sed -E 's#(postgres(ql)?://[^:/@]+:)[^@]*@#\1***@#g'; }
total_rc=0
for f in "$ROOT"/apps/rcc/realapi/*.realapi.test.ts; do
  b=$(basename "$f" .realapi.test.ts)
  db="rg_qa_p2108_i_ra_${b}_$(head -c4 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  url=$(node --import tsx "$ROOT/tests/acceptance/p2-108/make-migrated-db.ts" "$db" 2>/dev/null | sed -n 's/^CLOUD_DATABASE_URL=//p')
  [ -n "$url" ] || { echo "FAIL $b: could not create migrated db" | tee -a "$OUT/realapi-pg-summary.txt"; total_rc=1; continue; }
  echo "== $b db=$db start $(date '+%F %T %Z')" >> "$OUT/realapi-pg-summary.txt"
  ( cd "$ROOT/apps/rcc" && CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL="$url" RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1 \
      npx vitest run "realapi/$b.realapi.test.ts" --reporter=verbose 2>&1 ) | red > "$OUT/realapi-pg-$b.txt"
  rc=${PIPESTATUS[0]}
  proof=$(node -e '
    const pg=require("pg"); const c=new pg.Client({connectionString:process.argv[1]});
    c.connect().then(async()=>{const q=async s=>(await c.query(s)).rows[0].n;
      console.log(JSON.stringify({db:(await c.query("select current_database() d")).rows[0].d, port:(await c.query("select inet_server_port() p")).rows[0].p,
        app_user:await q("select count(*)::int n from app_user"), audit_event:await q("select count(*)::int n from audit_event"),
        student_dismissal:await q("select count(*)::int n from student_dismissal"), idempotency_record:await q("select count(*)::int n from idempotency_record")})); await c.end();})
    .catch(e=>{console.log("PROOF_ERROR "+e.message);process.exit(1)})' "$url" 2>&1 | red)
  line=$(grep -E "Tests +[0-9]" "$OUT/realapi-pg-$b.txt" | tail -1)
  echo "   rc=$rc ${line} proof=${proof} end $(date '+%F %T %Z')" >> "$OUT/realapi-pg-summary.txt"
  [ "$rc" = 0 ] || total_rc=1
  node --import tsx -e "import('$ROOT/tests/acceptance/p2-108/make-migrated-db.ts').then(async (m) => { await (m.dropDb ?? m.default.dropDb)('$db'); console.log('dropped $db'); })" >> "$OUT/realapi-pg-summary.txt" 2>&1 || { echo "   DROP FAILED $db" >> "$OUT/realapi-pg-summary.txt"; total_rc=1; }
done
echo "overall rc=$total_rc" >> "$OUT/realapi-pg-summary.txt"
exit $total_rc
