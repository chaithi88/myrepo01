#!/bin/bash
# P2-115s sequential regression on f5a52e12 (sql.js then PGlite probes; then full suites). pg leg already done + torn down.
E=$(dirname $(readlink -f $0)); W=/workspace/rideguard-wt-security-p2115s-f5a; cd $E; unset RG_QA_PG_ADMIN_URL CLOUD_DATABASE_URL
for d in sqljs pglite; do
  for p in p2112s p2113s-uuidcase p2091s-nf9 p2091s p2101s-nf10 p2101s-nf11 p2101s p2106s-inv p2106s-tokens p2108s-nf16 p2108s-qr-wrongchild p2108s-tokens p2110s-deleg p2111s-nf17; do PFX=regr- PROBES=$p bash run.sh f5a $d; done
  PFX=regr- PROBE_CASE_EXPECT=reject422 PROBES=p2112s-case bash run.sh f5a $d
done
H=$(git -C $W rev-parse --short HEAD); echo "HEAD=$H product diff vs f5a52e12: $(git -C $W diff --name-only f5a52e12 HEAD -- services apps packages database infra | wc -l) files; dirty: $(git -C $W status --porcelain -- services apps packages database | wc -l)" > suites-product-identity.log
cd $W/services/cloud-api
(echo "# reviewed=f5a52e12 (HEAD=$H)" > $E/tsc-cloud-api.log; npx tsc --noEmit -p tsconfig.json >> $E/tsc-cloud-api.log 2>&1; echo "tsc exit=$?")
(echo "# reviewed=f5a52e12 driver=sqljs" > $E/npm-test-sqljs.log; CLOUD_DB_DRIVER=sqljs npm test >> $E/npm-test-sqljs.log 2>&1; echo "npm sqljs exit=$?")
(echo "# reviewed=f5a52e12 driver=pglite" > $E/npm-test-pglite.log; CLOUD_DB_DRIVER=pglite npm test >> $E/npm-test-pglite.log 2>&1; echo "npm pglite exit=$?")
cd $W
(echo "# reviewed=f5a52e12" > $E/teacher-web-test.log; npm run test -w @rideguard/teacher-web >> $E/teacher-web-test.log 2>&1; echo "teacher exit=$?")
(echo "# reviewed=f5a52e12" > $E/parent-web-test.log; npm run test -w @rideguard/parent-web >> $E/parent-web-test.log 2>&1; echo "parent-web exit=$?")
(echo "# reviewed=f5a52e12" > $E/contracts-test.log; npm run test -w @rideguard/contracts >> $E/contracts-test.log 2>&1; echo "contracts exit=$?")
echo ALLDONE
