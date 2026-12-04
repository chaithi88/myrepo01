#!/usr/bin/env bash
# TASK-P2-091 (QA-owned) single entry point:  run-p2091.sh <sha> [journeys-csv] [evidence-dir]
#   e.g. bash tests/e2e-journeys/p2-091/run-p2091.sh c1ff2c8
# 1. scratch DETACHED worktree of <sha> (from the main repo's object store) + this harness copied in
# 2. npm ci (fallback recorded if the lockfile is out of sync; lockfile churn reverted in the scratch tree)
# 3. infra/tcp-postgres: npm ci --ignore-scripts + embedded-postgres hydrate-symlinks (FAIL LOUD if missing / exit 127)
# 4. build domain, api-client, device-adapters, ui, edge, cloud-api; throwaway PG (tests/acceptance/p2-085/throwaway-pg.sh) on 127.0.0.1:55480
# 5. demo PIDs before; harness self-tests (selftest.ts); journeys (main.ts); demo PIDs after (must be identical)
# 6. copy evidence; ALWAYS tear down servers, PG and the scratch worktree (trap)
# Never touches 5432/4000/3002/3003/5173 or rideguard_cloud. Local only (no push).
# Exit is derived from results.json counts (not only the runner's exit): 0 ok; 1 failed / not-run / unexpected skip; 2 setup.
set -uo pipefail
SHA_IN="${1:?usage: run-p2091.sh <sha> [journeys] [evidence-dir]}"
JOURNEYS="${2:-}"
# official / official3 / all means the full official suite (omit --journeys so main.ts runs ALL).
case "${JOURNEYS,,}" in
  official|official3|all|\*) JOURNEYS="" ;;
esac
HARNESS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
QA_TREE="$(cd "$HARNESS/../../.." && pwd)"
MAIN_REPO="${P2091_MAIN_REPO:-/workspace/rideguard}"
SHA="$(git -C "$MAIN_REPO" rev-parse --verify "${SHA_IN}^{commit}" 2>/dev/null)" || { echo "P2-091 SETUP FAILED: sha $SHA_IN not found in $MAIN_REPO" >&2; exit 2; }
SHORT="${SHA:0:7}"
STAMP="$(date +%Y-%m-%d)"
EVID="${3:-$QA_TREE/evidence/test-runs/${STAMP}-p2-091-${SHORT}}"
WT="/tmp/p2091-run-${SHORT}-$$"
export RG_QA_PG_ROOT="${RG_QA_PG_ROOT:-/tmp/rg-qa-p2091-pg}" RG_QA_PG_USER="${RG_QA_PG_USER:-rg_qa_p2091}" RG_QA_PG_PORT=55480
DEMO_PORTS="5432 4000 3002 3003 5173"
mkdir -p "$EVID/logs"
RUNLOG="$EVID/logs/run-p2091.txt"
log() { echo "[$(TZ=America/Chicago date '+%Y-%m-%d %H:%M:%S %Z')] $*" | tee -a "$RUNLOG"; }
fail() { log "P2-091 SETUP FAILED: $*"; exit 2; }
demo_pids() { for p in $DEMO_PORTS; do printf '%s ' "$p"; ss -ltnpH "sport = :$p" 2>/dev/null | grep -o 'pid=[0-9]*' | sort -u | tr '\n' ' '; echo; done; }
PG_STARTED=0
cleanup() {
  local rc=$?
  # P2-108d: redact token-bearing URLs/fields (/v1/claims/<token>, /d/<token>, acceptToken/claimToken values) in everything captured into evidence
  (cd "$QA_TREE" && node --import tsx tests/e2e-journeys/p2-091/redact-evidence.ts "$EVID") >>"$RUNLOG" 2>&1 || { log "REDACTION FAILED"; [ $rc = 0 ] && rc=4; }
  for port in 4185 3185; do for pid in $(ss -ltnpH "sport = :$port" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u); do
    if [ -d "/proc/$pid" ] && readlink "/proc/$pid/cwd" | grep -q "^$WT"; then kill "$pid" 2>/dev/null && log "killed leftover pid $pid on :$port"; fi; done; done
  [ "$PG_STARTED" = 1 ] && bash "$QA_TREE/tests/acceptance/p2-085/throwaway-pg.sh" stop >>"$RUNLOG" 2>&1 && log "throwaway PG stopped + removed ($RG_QA_PG_ROOT)"
  if [ -d "$WT" ]; then git -C "$MAIN_REPO" worktree remove --force "$WT" >>"$RUNLOG" 2>&1 || rm -rf "$WT"; git -C "$MAIN_REPO" worktree prune; log "scratch worktree removed"; fi
  demo_pids > "$EVID/demo-pids-after.txt"
  if diff -q "$EVID/demo-pids-before.txt" "$EVID/demo-pids-after.txt" >/dev/null 2>&1; then log "demo PIDs unchanged"; else log "WARNING: demo PIDs changed (see demo-pids-*.txt)"; [ $rc = 0 ] && rc=3; fi
  log "exit $rc"; exit $rc
}
demo_pids > "$EVID/demo-pids-before.txt"
trap cleanup EXIT
log "P2-091 run: sha $SHA -> $EVID (harness from $HARNESS)"
cat "$EVID/demo-pids-before.txt" >>"$RUNLOG"

# 1. scratch worktree
git -C "$MAIN_REPO" worktree add --detach "$WT" "$SHA" >>"$RUNLOG" 2>&1 || fail "git worktree add $SHA"
mkdir -p "$WT/tests/e2e-journeys"; rm -rf "$WT/tests/e2e-journeys/p2-091"; cp -a "$HARNESS" "$WT/tests/e2e-journeys/p2-091"
log "worktree $WT at $(git -C "$WT" rev-parse HEAD); harness copied"

# 2. npm ci
if ! (cd "$WT" && npm ci --no-audit --no-fund >"$EVID/logs/npm-ci.txt" 2>&1); then
  if grep -q "EUSAGE" "$EVID/logs/npm-ci.txt"; then
    log "FINDING: npm ci refused (package.json and package-lock.json out of sync): $(grep -m1 'Missing:' "$EVID/logs/npm-ci.txt")"
    log "fallback: npm install (lockfile churn reverted in the scratch tree)"
    (cd "$WT" && npm install --no-audit --no-fund >"$EVID/logs/npm-install-fallback.txt" 2>&1) || fail "npm install fallback failed"
    git -C "$WT" checkout -- package-lock.json
  else fail "npm ci failed (see logs/npm-ci.txt)"; fi
fi
# 3. embedded postgres
(cd "$WT/infra/tcp-postgres" && npm ci --ignore-scripts --no-audit --no-fund >"$EVID/logs/tcp-pg-npm-ci.txt" 2>&1) || fail "infra/tcp-postgres npm ci --ignore-scripts"
EPKG="$WT/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64"
[ -f "$EPKG/scripts/hydrate-symlinks.js" ] || fail "embedded-postgres hydrate-symlinks.js missing at $EPKG/scripts (libicu symlinks would be absent -> postgres exit 127)"
(cd "$EPKG" && node scripts/hydrate-symlinks.js >>"$RUNLOG" 2>&1) || fail "hydrate-symlinks.js failed"
PGV="$("$EPKG/native/bin/postgres" --version 2>&1)"; PRC=$?
[ $PRC = 0 ] || fail "embedded postgres --version exit $PRC (127 = hydrate-symlinks not applied): $PGV"
log "embedded postgres ok: $PGV"
# 4. builds + throwaway PG
# prebuild workspace packages in dependency order, then the services; any build error is SETUP FAILED (no fallback)
for W_PKG in @rideguard/domain @rideguard/api-client @rideguard/device-adapters @rideguard/ui @rideguard/edge @rideguard/cloud-api; do
  BL="$EVID/logs/build-${W_PKG#@rideguard/}.txt"
  (cd "$WT" && npm run build -w "$W_PKG" >"$BL" 2>&1) || fail "build $W_PKG (see logs/build-${W_PKG#@rideguard/}.txt)"
  log "build $W_PKG ok"
done
if ss -ltnH "sport = :55480" | grep -q .; then fail "127.0.0.1:55480 already in use (stale throwaway PG? stop it first)"; fi
RG_QA_PG_NATIVE="$EPKG/native" bash "$QA_TREE/tests/acceptance/p2-085/throwaway-pg.sh" start >>"$RUNLOG" 2>&1 || fail "throwaway PG start"
PG_STARTED=1
eval "$(bash "$QA_TREE/tests/acceptance/p2-085/throwaway-pg.sh" env)"
export RG_QA_PG_ADMIN_URL
log "throwaway PG up on 127.0.0.1:55480"
# 5. self-tests + journeys
cd "$WT"
log "self-tests: node --import tsx tests/e2e-journeys/p2-091/selftest.ts --out \$EVID/selftest"
node --import tsx tests/e2e-journeys/p2-091/selftest.ts --out "$EVID/selftest" >"$EVID/logs/selftest.txt" 2>&1; ST=$?
log "self-tests exit $ST"
CMD="bash tests/e2e-journeys/p2-091/run-p2091.sh $SHA_IN${JOURNEYS:+ $JOURNEYS}"
log "journeys: node --import tsx tests/e2e-journeys/p2-091/main.ts --sha $SHA --out \$EVID ${JOURNEYS:+--journeys $JOURNEYS}"
P2091_COMMAND="$CMD" node --import tsx tests/e2e-journeys/p2-091/main.ts --sha "$SHA" --out "$EVID" ${JOURNEYS:+--journeys "$JOURNEYS"} 2>&1 | tee "$EVID/logs/main.txt"; MR=${PIPESTATUS[0]}
log "journeys runner_exit $MR"
git -C "$WT" status --porcelain > "$EVID/logs/scratch-tree-status.txt"
cd "$QA_TREE"
# Derive the process exit from results.json counts (failed, not-run, unexpected skip), not only the runner's exit.
if [ -f "$EVID/results.json" ]; then
  DERIVE_OUT=$(node --import tsx "$WT/tests/e2e-journeys/p2-091/lib/exit-policy.ts" "$EVID/results.json" 2>&1)
  DERIVED=$?
  echo "$DERIVE_OUT" | tee -a "$RUNLOG"
  log "summary from counts: derived_exit=$DERIVED runner_exit=$MR"
  MR=$DERIVED
else
  log "SUMMARY missing results.json; refusing exit 0 (runner_exit=$MR)"
  echo "SUMMARY passed=? failed=? skipped=? not-run=? total=? unexpected_skips=? derived_exit=1" | tee -a "$RUNLOG"
  [ "$MR" = 0 ] && MR=1
fi
[ $ST = 0 ] || { [ $MR = 0 ] && MR=1; log "self-tests FAILED"; }
exit $MR
