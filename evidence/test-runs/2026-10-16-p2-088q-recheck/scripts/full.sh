#!/usr/bin/env bash
# P2-088q full integrated regression. Usage: full.sh <phase>  (unit | api-pg | browser <drv> | p2045 <drv> | rc)
W=/workspace/rideguard-wt-qa-p2088q; E=$W/evidence/test-runs/2026-10-16-p2-088q-recheck; L=$E/logs; S=$E/scripts; cd $W
export AUTH_MODE=signed-synthetic EDGE_DATA_DIR=/tmp/p2085-edge; mkdir -p $EDGE_DATA_DIR /tmp/p2085-db $L/stack
red() { sed -E 's#(postgresql://[^:]+:)[^@*]+@#\1***@#g'; }
r() { local log=$1; shift; "$@" 2>&1 | red > $L/$log; echo "exit=${PIPESTATUS[0]}" >> $L/$log; echo "$log $(grep -E '^ℹ (tests|pass|fail|skipped)|^# (tests|pass|fail)|Tests +[0-9]|passed|failed|skipped' $L/$log | tr -s ' ' | tr '\n' ' ' | cut -c1-200) $(tail -1 $L/$log)"; }
ACC="tests/acceptance/*.test.ts tests/acceptance/parent-enhanced/*.test.ts tests/acceptance/p2-045/*.test.ts tests/acceptance/p2-054/*.test.ts"
fresh_pg() { S2=$1; $S/stack.sh api-down >/dev/null 2>&1; sleep 1; OUT=$(node --import tsx tests/acceptance/p2-085/make-pg-stack-db.ts rg_qa_p2085_$S2 2>&1) || { echo "$OUT" | red; exit 8; }; export CLOUD_DATABASE_URL=$(echo "$OUT" | sed -n 's/^CLOUD_DATABASE_URL=//p'); }
api() { local name=$1 drv=$2; if [ $drv = pg ]; then fresh_pg ${name//-/_}; fi; $S/stack.sh api $name $drv 2>&1 | red | tee -a $L/health-all.txt | grep -q "\"persistence\":\"$drv\"" || { echo "HEALTH FAIL $name $drv"; exit 9; }; }
case "$1" in
drv-sqljs)
  r C-contracts-sqljs.txt npm test -w @rideguard/contracts
  unset CLOUD_DB_DRIVER CLOUD_DATABASE_URL CLOUD_SQLITE_PATH RG_QA_PG_ADMIN_URL
  r R-cloud-api-sqljs.txt npm test -w @rideguard/cloud-api
  r A-G-R1-R2-sqljs.txt env P2085_DRIVER=sqljs node --import tsx --test --test-reporter=spec tests/acceptance/p2-085/handoff-r1-r2.test.ts
  r A-P2088Q-sqljs.txt env P2088Q_DRIVER=sqljs P2088Q_BODIES=$L/bodies-sqljs.jsonl node --import tsx --test --test-reporter=spec tests/acceptance/p2-088q/guardian-reserve-commit.test.ts
  r A-acceptance-sqljs.txt env P2080_DRIVERS=sqljs node --import tsx --test --test-reporter=spec $ACC tests/acceptance/p2-080/*.test.ts ;;
drv-pglite)
  r C-contracts-pglite.txt npm test -w @rideguard/contracts
  unset CLOUD_DATABASE_URL CLOUD_SQLITE_PATH RG_QA_PG_ADMIN_URL
  r R-cloud-api-pglite.txt env CLOUD_DB_DRIVER=pglite npm test -w @rideguard/cloud-api
  r A-G-R1-R2-pglite.txt env P2085_DRIVER=pglite node --import tsx --test --test-reporter=spec tests/acceptance/p2-085/handoff-r1-r2.test.ts
  r A-P2088Q-pglite.txt env P2088Q_DRIVER=pglite P2088Q_BODIES=$L/bodies-pglite.jsonl node --import tsx --test --test-reporter=spec tests/acceptance/p2-088q/guardian-reserve-commit.test.ts
  r A-p2080-pglite.txt env P2080_DRIVERS=pglite node --import tsx --test --test-reporter=spec tests/acceptance/p2-080/*.test.ts ;;
unit)
  unset CLOUD_DB_DRIVER CLOUD_DATABASE_URL CLOUD_SQLITE_PATH RG_QA_PG_ADMIN_URL
  r R-cloud-api-sqljs.txt npm test -w @rideguard/cloud-api
  r R-cloud-api-pglite.txt env CLOUD_DB_DRIVER=pglite npm test -w @rideguard/cloud-api
  r U-teacher-web.txt npm test -w @rideguard/teacher-web
  r U-parent-web.txt npm test -w @rideguard/parent-web
  r U-delegate-web.txt npm test -w @rideguard/delegate-web
  r U-rcc.txt npm test -w @rideguard/rcc
  r A-G-R1-R2-sqljs.txt env P2085_DRIVER=sqljs node --import tsx --test --test-reporter=spec tests/acceptance/p2-085/handoff-r1-r2.test.ts
  r A-G-R1-R2-pglite.txt env P2085_DRIVER=pglite node --import tsx --test --test-reporter=spec tests/acceptance/p2-085/handoff-r1-r2.test.ts
  r A-acceptance-sqljs.txt node --import tsx --test --test-reporter=spec $ACC tests/acceptance/p2-080/*.test.ts ;;
api-pg)
  r C-contracts-pg.txt npm test -w @rideguard/contracts
  r H-pg-unreachable-selftest.txt node --import tsx tests/acceptance/p2-085/pg-unreachable-selftest.ts 55499
  eval "$(tests/acceptance/p2-085/throwaway-pg.sh env)"; export RG_QA_PG_GUARD_LOG=$L/pg-guard.jsonl
  r H-tcp-pg-guard-selftest.txt node --import tsx --test tests/acceptance/tcp-pg-guard-selftest.ts
  r A-G-R1-R2-pg.txt env P2085_DRIVER=pg node --import tsx --test --test-reporter=spec tests/acceptance/p2-085/handoff-r1-r2.test.ts
  r A-P2088Q-pg.txt env P2088Q_DRIVER=pg P2088Q_BODIES=$L/bodies-pg.jsonl node --import tsx --test --test-reporter=spec tests/acceptance/p2-088q/guardian-reserve-commit.test.ts
  r A-acceptance-pg.txt node --import tsx --test --test-reporter=spec $ACC ;;
browser) d=$2
  if [ $d = pg ]; then eval "$(tests/acceptance/p2-085/throwaway-pg.sh env)"; unset CLOUD_DB_DRIVER; fi
  api $d-p2035 $d; r E-$d-p2035-console.txt $S/e2e.sh $d-p2035 tests/e2e/specs/p2-035-delegate-journey.spec.ts
  api $d-zz $d; r E-$d-zz-console.txt $S/e2e.sh $d-zz tests/e2e/specs/zz-jordan-shared-outcome.spec.ts tests/e2e/specs/harness-chrome.spec.ts
  api $d-gaps $d; r E-$d-gaps-console.txt $S/e2e.sh $d-gaps tests/e2e/specs/p2-085-gaps.spec.ts --grep-invert "G-HOLD-XSCHOOL|G-RC"
  # G-HOLD-XSCHOOL: fixtures with the API stopped (pglite on-disk store has no external writer path; skipped for pglite)
  if [ $d != pglite ]; then
    api $d-xschool $d; $S/stack.sh api-down >/dev/null; sleep 2
    if [ $d = pg ]; then F=$(node --import tsx tests/acceptance/p2-085/seed-p2085-fixtures.ts pine,oakhold 2>&1 | red); else F=$(CLOUD_SQLITE_PATH=/tmp/p2085-db/$d-xschool.sqlite node --import tsx tests/acceptance/p2-085/seed-p2085-fixtures.ts pine,oakhold 2>&1); fi
    echo "$F" > $L/fixtures-xschool-$d.json
    export E2E_P2085_PINE_SESSION=$(echo "$F" | grep -o '"pineSession":"[^"]*' | cut -d'"' -f4) E2E_P2085_OAK_HELD=$(echo "$F" | grep -o '"oakRileyHeldDismissal":"[^"]*' | cut -d'"' -f4) E2E_P2085_PINE_HELD=$(echo "$F" | grep -o '"pineCarolDismissal":"[^"]*' | cut -d'"' -f4)
    if [ $d = pg ]; then $S/stack.sh api $d-xschool pg 2>&1 | red | tee -a $L/health-all.txt | grep -q '"persistence":"pg"' || exit 9; else KEEP=1 $S/stack.sh api $d-xschool sqljs | tee -a $L/health-all.txt | grep -q '"persistence":"sqljs"' || exit 9; fi
    r E-$d-xschool-console.txt $S/e2e.sh $d-xschool tests/e2e/specs/p2-085-gaps.spec.ts --grep "G-HOLD-XSCHOOL"
  fi
  [ "${SKIP_LIVE:-0}" = 1 ] || { api $d-live $d; r I-teacher-web-integration-$d.txt env NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4185 npm run test:integration -w @rideguard/teacher-web; } ;;
p2045) d=$2
  export E2E_P2045_API=http://127.0.0.1:4185 E2E_P2045_FIXTURE=http://127.0.0.1:4186 E2E_P2045_RCC_ADMIN=http://127.0.0.1:5187 E2E_P2045_RCC_PROPOSER=http://127.0.0.1:5188 E2E_P2045_RCC_REVIEWER=http://127.0.0.1:5189 E2E_P2045_RCC_OAKRCC=http://127.0.0.1:5190 E2E_P2057_RESULTS=$L/browser-owner-picker-$d.jsonl E2E_P2057_TEACHER_RESULTS=$L/browser-teacher-hold-$d.jsonl
  [ $d = pg ] && { eval "$(tests/acceptance/p2-085/throwaway-pg.sh env)"; export RG_QA_PG_GUARD_LOG=$L/pg-guard-p2045.jsonl; }
  for spec in p2-045-rcc-closure p2-057-rcc-owner-picker p2-057-teacher-hold-reason; do
    $S/p2045-stack.sh up $d-$spec $d 2>&1 | red | tee -a $L/health-all.txt | grep -q "\"persistence\":\"$d\"" || { echo "HEALTH FAIL p2045 $d"; exit 9; }
    r E-$d-$spec-console.txt $S/e2e.sh $d-$spec tests/e2e/specs/$spec.spec.ts
  done; $S/p2045-stack.sh down ;;
esac
