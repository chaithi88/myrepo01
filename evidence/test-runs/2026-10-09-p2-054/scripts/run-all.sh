#!/usr/bin/env bash
# TASK-P2-054 full run (QA). Product commit must be a505fece8634a7dff10830d40f7bece8bb8f161c.
# Usage: bash evidence/test-runs/2026-10-09-p2-054/scripts/run-all.sh   (from the worktree root)
set -u
cd "$(git rev-parse --show-toplevel)"
WANT=a505fece8634a7dff10830d40f7bece8bb8f161c
EVID=$PWD/evidence/test-runs/2026-10-09-p2-054
L=$EVID/logs
mkdir -p "$L"
export AUTH_MODE=signed-synthetic
unset CLOUD_DATABASE_URL CLOUD_SQLITE_PATH
export P2045_EVIDENCE_DIR=$EVID P2054_EVIDENCE_DIR=$EVID
export P2045_API_PORT=4181 P2045_BYPASS_PORT=4182 P2045_PG_PORT=4183 P2054_API_PORT=4184
export RG_QA_PG_ADMIN_URL="postgresql://rg_qa_p2054:$(cat /tmp/p2054-pg/pwfile)@127.0.0.1:55449/postgres"
export RG_QA_PG_DB_PREFIX=rg_qa_p2054 RG_QA_TASK=P2-054
export RG_QA_PG_GUARD_LOG=$L/pg-guard.jsonl
export RG_QA_PG_URL_FILE=/tmp/p2054/pgfile.url
RES=$L/results.tsv
proof() { # rev-parse proof line before every suite
  local h; h=$(git rev-parse HEAD)
  echo -e "$(date '+%Y-%m-%dT%H:%M:%S%z')\t$1\tHEAD=$h\tproductDiffVsA505fec=$(git diff --quiet $WANT -- services packages apps database infra && echo none || echo CHANGED)" >> "$L/rev-parse.txt"
  if [ "$h" != "$WANT" ] && ! git merge-base --is-ancestor $WANT HEAD; then echo "STOP: HEAD moved off a505fec" | tee -a "$L/rev-parse.txt"; exit 9; fi
}
counts() { # parse node:test summary
  local f=$1
  local p fl c s
  p=$(grep -E '^ℹ pass ' "$f" | tail -1 | awk '{print $3}'); fl=$(grep -E '^ℹ fail ' "$f" | tail -1 | awk '{print $3}')
  c=$(grep -E '^ℹ cancelled ' "$f" | tail -1 | awk '{print $3}'); s=$(grep -E '^ℹ skipped ' "$f" | tail -1 | awk '{print $3}')
  t=$(grep -E '^ℹ tests ' "$f" | tail -1 | awk '{print $3}')
  echo -e "tests=${t:-?}\tpass=${p:-?}\tfail=${fl:-?}\tcancelled=${c:-?}\tskipped=${s:-?}"
}
run() { # run <id> <driver> <cmd...>
  local id=$1 drv=$2; shift 2
  proof "$id [$drv]"
  local out=$L/$id-$drv.txt
  echo "# $(date '+%Y-%m-%dT%H:%M:%S%z') HEAD=$(git rev-parse HEAD) driver=$drv" > "$out"
  echo "# cmd: $*" >> "$out"
  ( "$@" ) >> "$out" 2>&1
  local rc=$?
  sed -i "s#$(cat /tmp/p2054-pg/pwfile)#***#g" "$out"
  echo -e "$id\t$drv\trc=$rc\t$(counts "$out")\t$(basename "$out")" | tee -a "$RES"
}
NT="node --import tsx --test --test-reporter=spec"
pgfile() { # pgfile <id> <test file>  : fresh disposable DB for one product test file under CLOUD_DB_DRIVER=pg
  local id=$1 f=$2
  node --import tsx tests/acceptance/p2-054/pg-file-db.ts create "$id" >/dev/null || { echo "create failed"; return 1; }
  CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL="$(cat $RG_QA_PG_URL_FILE)" $NT "$f"; local rc=$?
  node --import tsx tests/acceptance/p2-054/pg-file-db.ts verify "$id" || rc=$((rc==0?3:rc))
  node --import tsx tests/acceptance/p2-054/pg-file-db.ts drop "$id" >/dev/null
  return $rc
}

: > "$RES"
# ---------- guards
run G1-harness-guard-selftest pg node --import tsx tests/acceptance/p2-054/harness-pg-guard-selftest.ts
run G2-p2049-guard-selftest pg node --import tsx tests/acceptance/tcp-pg-guard-selftest.ts
# ---------- P2-054 new QA API test
run A-p2048b-api sqljs env CLOUD_DB_DRIVER=sqljs $NT tests/acceptance/p2-054/p2048b-api.test.ts
run A-p2048b-api pglite env CLOUD_DB_DRIVER=pglite $NT tests/acceptance/p2-054/p2048b-api.test.ts
run A-p2048b-api pg env CLOUD_DB_DRIVER=pg $NT tests/acceptance/p2-054/p2048b-api.test.ts
# ---------- P2-045 QA API tests
for t in closure-matrix disassociation-bypass pg-path-cases; do
  for d in sqljs pglite pg; do run R-$t $d env CLOUD_DB_DRIVER=$d $NT tests/acceptance/p2-045/$t.test.ts; done
done
# ---------- parent-enhanced (helpers.ts: sqljs | pg; pglite refused by design)
run R-parent-enhanced sqljs env -u CLOUD_DB_DRIVER $NT tests/acceptance/parent-enhanced/*.test.ts
run R-parent-enhanced pg env CLOUD_DB_DRIVER=pg $NT tests/acceptance/parent-enhanced/*.test.ts
# ---------- cancel / classroom / membership
for f in pickup-plan-cancel-p2-029a classroom-assignment-p2-030a exceptions-api-p2-031b exceptions-api-p2-036 disassoc-owner-p2-048b; do
  run R-$f sqljs env CLOUD_DB_DRIVER=sqljs $NT services/cloud-api/test/$f.test.ts
  run R-$f pglite env CLOUD_DB_DRIVER=pglite $NT services/cloud-api/test/$f.test.ts
  run R-$f pg pgfile R-$f services/cloud-api/test/$f.test.ts
done
run R-teacher-classroom-filter none $NT apps/teacher-web/test/classroom-filter.test.ts
# ---------- cloud-api full suite
run R-cloud-api-full sqljs env CLOUD_DB_DRIVER=sqljs npm test -w @rideguard/cloud-api
run R-cloud-api-full pglite env CLOUD_DB_DRIVER=pglite npm test -w @rideguard/cloud-api
# ---------- contracts (owner route/event fixtures)
run R-contracts none npm test -w @rideguard/contracts
# ---------- exploratory: every cloud-api test file on TCP pg, one fresh DB per file (the npm suite has no pg mode)
for f in services/cloud-api/test/*.test.ts; do
  b=$(basename "$f" .test.ts)
  run X-cloudapi-perfile-$b pg pgfile X-$b "$f"
done
proof "end"
echo DONE
