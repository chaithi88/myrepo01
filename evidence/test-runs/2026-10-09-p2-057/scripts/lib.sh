#!/usr/bin/env bash
# TASK-P2-057 shared helpers. Product commit must be f19e4a7d3cb33b72720b0c6680a3ffd7e9bb7e51.
set -u
cd "$(git rev-parse --show-toplevel)"
WANT=f19e4a7d3cb33b72720b0c6680a3ffd7e9bb7e51
EVID=$PWD/evidence/test-runs/2026-10-09-p2-057
L=$EVID/logs
mkdir -p "$L"
export AUTH_MODE=signed-synthetic
unset CLOUD_DATABASE_URL CLOUD_SQLITE_PATH
PGPW=$(cat /tmp/p2057-pg/pwfile)
export RG_QA_PG_ADMIN_URL="postgresql://rg_qa_p2057:${PGPW}@127.0.0.1:55449/postgres"
export RG_QA_PG_DB_PREFIX=rg_qa_p2057 RG_QA_TASK=P2-057
export RG_QA_PG_GUARD_LOG=$L/pg-guard.jsonl
export RG_QA_PG_URL_FILE=/tmp/p2057/pgfile.url
RES=$L/results.tsv
proof() { # timestamped rev-parse proof line + product-diff check before every suite
  local h pd
  h=$(git rev-parse HEAD)
  # Next dev rewrites apps/*/next-env.d.ts (and may drop AGENTS.md/CLAUDE.md): dev-generated, reverted at the
  # end, listed separately in every proof line; anything else outside tests/ evidence/ stops the run.
  pd=$(git diff --name-only $WANT -- . ':(exclude)tests' ':(exclude)evidence' ':(exclude)apps/*/next-env.d.ts' ':(exclude)apps/*/AGENTS.md' ':(exclude)apps/*/CLAUDE.md' | tr '\n' ' ')
  local dg; dg=$(git diff --name-only $WANT -- 'apps/*/next-env.d.ts' 'apps/*/AGENTS.md' 'apps/*/CLAUDE.md' | tr '\n' ' ')
  echo -e "$(date '+%Y-%m-%dT%H:%M:%S%z')\t$1\tHEAD=$h\tproductDiffOutsideTestsEvidence=${pd:-none}\tdevGenerated=${dg:-none}" >> "$L/rev-parse.txt"
  if [ "$h" != "$WANT" ] && ! git merge-base --is-ancestor $WANT HEAD; then echo "STOP: HEAD moved off f19e4a7" | tee -a "$L/rev-parse.txt"; exit 9; fi
  if [ -n "$pd" ]; then echo "STOP: product files differ from f19e4a7: $pd" | tee -a "$L/rev-parse.txt"; exit 9; fi
}
counts() {
  local f=$1 p fl c s t
  p=$(grep -E '^ℹ pass ' "$f" | tail -1 | awk '{print $3}'); fl=$(grep -E '^ℹ fail ' "$f" | tail -1 | awk '{print $3}')
  c=$(grep -E '^ℹ cancelled ' "$f" | tail -1 | awk '{print $3}'); s=$(grep -E '^ℹ skipped ' "$f" | tail -1 | awk '{print $3}')
  t=$(grep -E '^ℹ tests ' "$f" | tail -1 | awk '{print $3}')
  if [ -z "$t" ] && grep -qE '^\s+[0-9]+ (passed|failed|skipped)' "$f"; then # playwright summary
    local pp ff ss; pp=$(grep -oE '^\s+[0-9]+ passed' "$f" | tail -1 | awk '{print $1}'); ff=$(grep -oE '^\s+[0-9]+ failed' "$f" | tail -1 | awk '{print $1}'); ss=$(grep -oE '^\s+[0-9]+ skipped' "$f" | tail -1 | awk '{print $1}')
    echo -e "playwright\tpass=${pp:-0}\tfail=${ff:-0}\tskipped=${ss:-0}"; return
  fi
  if [ -z "$t" ]; then # vitest summary
    t=$(grep -E '^\s+Tests\s' "$f" | tail -1 | sed 's/\x1b\[[0-9;]*m//g')
    echo -e "vitest: ${t:-?}"; return
  fi
  echo -e "tests=${t:-?}\tpass=${p:-?}\tfail=${fl:-?}\tcancelled=${c:-?}\tskipped=${s:-?}"
}
run() { # run <id> <driver> <cmd...>   (RESUME_FROM="<id> [<drv>]" skips everything before that suite)
  local id=$1 drv=$2; shift 2
  if [ -n "${RESUME_FROM:-}" ]; then
    if [ "$RESUME_FROM" != "$id [$drv]" ]; then return 0; fi
    RESUME_FROM=""
  fi
  proof "$id [$drv]"
  local out=$L/$id-$drv.txt
  { echo "# $(date '+%Y-%m-%dT%H:%M:%S%z') HEAD=$(git rev-parse HEAD) driver=$drv"; echo "# cmd: $*"; } > "$out"
  ( "$@" ) >> "$out" 2>&1
  local rc=$?
  sed -i "s#${PGPW}#***#g" "$out"
  echo -e "$id\t$drv\trc=$rc\t$(counts "$out")\t$(basename "$out")" | tee -a "$RES"
}
NT="node --import tsx --test --test-reporter=spec"
pgfile() { # pgfile <id> <cmd...> : fresh guarded DB (schema only) for one file under CLOUD_DB_DRIVER=pg
  local id=$1; shift
  node --import tsx tests/acceptance/p2-054/pg-file-db.ts create "$id" >/dev/null || { echo "create failed"; return 1; }
  CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL="$(cat $RG_QA_PG_URL_FILE)" "$@"; local rc=$?
  node --import tsx tests/acceptance/p2-054/pg-file-db.ts verify "$id" || rc=$((rc==0?3:rc))
  node --import tsx tests/acceptance/p2-054/pg-file-db.ts drop "$id" >/dev/null
  return $rc
}
