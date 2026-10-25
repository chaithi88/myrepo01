#!/usr/bin/env bash
# P2-088 post-merge confirmation: sequential sqljs -> pglite -> pg; fresh DB per pass.
W=/workspace/rideguard-wt-qa-p2088pm; E=$W/evidence/test-runs/2026-10-16-p2-088-postmerge; S=$E/scripts; L=$E/logs; cd $W
mkdir -p $L/stack; exec >> $L/runall.txt 2>&1
export AUTH_MODE=signed-synthetic
red() { sed -E 's#(postgresql://[^:]+:)[^@*]+@#\1***@#g'; }
r() { local log=$1; shift; "$@" 2>&1 | red > $L/$log; echo "exit=${PIPESTATUS[0]}" >> $L/$log; echo "$log $(grep -E '^ℹ (tests|pass|fail|skipped)|^# (tests|pass|fail)|Tests +[0-9]|passed|failed|skipped' $L/$log | tr -s ' ' | tr '\n' ' ' | cut -c1-200) $(tail -1 $L/$log)"; }
fresh() { rm -rf /tmp/p2085-db /tmp/p2085-edge $W/infra/pglite/data; mkdir -p /tmp/p2085-db /tmp/p2085-edge; }
echo "== start $(date)"
unset CLOUD_DB_DRIVER CLOUD_DATABASE_URL CLOUD_SQLITE_PATH RG_QA_PG_ADMIN_URL
r C-contracts.txt npm test -w @rideguard/contracts
r U-teacher-web.txt npm test -w @rideguard/teacher-web
r U-parent-web.txt npm test -w @rideguard/parent-web
r U-delegate-web.txt npm test -w @rideguard/delegate-web
r U-rcc.txt npm test -w @rideguard/rcc
$S/stack.sh apps-up < /dev/null > $L/stack/apps-up.txt 2>&1
for d in sqljs pglite pg; do
  echo "== $d $(date +%T)"; fresh
  if [ $d = pg ]; then
    tests/acceptance/p2-085/throwaway-pg.sh start
    r H-pg-unreachable-selftest.txt node --import tsx tests/acceptance/p2-085/pg-unreachable-selftest.ts 55499
    eval "$(tests/acceptance/p2-085/throwaway-pg.sh env)"; export RG_QA_PG_GUARD_LOG=$L/pg-guard.jsonl
    r H-tcp-pg-guard-selftest.txt node --import tsx --test tests/acceptance/tcp-pg-guard-selftest.ts
    r A-acceptance-pg.txt node --import tsx --test --test-reporter=spec tests/acceptance/*.test.ts tests/acceptance/parent-enhanced/*.test.ts tests/acceptance/p2-045/*.test.ts tests/acceptance/p2-054/*.test.ts
    unset CLOUD_DB_DRIVER
  else
    r R-cloud-api-$d.txt env $([ $d = pglite ] && echo CLOUD_DB_DRIVER=pglite) npm test -w @rideguard/cloud-api
    [ $d = sqljs ] && r A-acceptance-sqljs.txt node --import tsx --test --test-reporter=spec tests/acceptance/*.test.ts tests/acceptance/parent-enhanced/*.test.ts tests/acceptance/p2-045/*.test.ts tests/acceptance/p2-054/*.test.ts tests/acceptance/p2-080/*.test.ts
  fi
  r A-G-R1-R2-$d.txt env P2085_DRIVER=$d node --import tsx --test --test-reporter=spec tests/acceptance/p2-085/handoff-r1-r2.test.ts
  r A-P2088Q-$d.txt env P2088Q_DRIVER=$d P2088Q_BODIES=$L/bodies-$d.jsonl node --import tsx --test --test-reporter=spec tests/acceptance/p2-088q/guardian-reserve-commit.test.ts
  # p2-035 browser journey against own API on 4185 (fresh DB; /health persistence checked)
  if [ $d = pg ]; then OUT=$(node --import tsx tests/acceptance/p2-085/make-pg-stack-db.ts rg_qa_p2085_${d}_p2035 2>&1) || { echo "$OUT" | red; exit 8; }; export CLOUD_DATABASE_URL=$(echo "$OUT" | sed -n 's/^CLOUD_DATABASE_URL=//p'); fi
  $S/stack.sh api $d-p2035 $d 2>&1 | red | tee -a $L/health-all.txt | grep -q "\"persistence\":\"$d\"" || { echo "HEALTH FAIL $d"; continue; }
  r E-$d-p2035-console.txt $S/e2e.sh $d-p2035 tests/e2e/specs/p2-035-delegate-journey.spec.ts
  $S/stack.sh api-down; unset CLOUD_DATABASE_URL
done
$S/stack.sh all-down; tests/acceptance/p2-085/throwaway-pg.sh stop; fresh; rm -rf /tmp/p2085-db /tmp/p2085-edge
echo "== done $(date)"
