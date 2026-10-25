#!/usr/bin/env bash
# TASK-P2-096: run the pending RCC real-API tests (apps/rcc/realapi/p2096pending.realapi.test.ts)
# FORCED ON against a Backend tip, so they pass or fail hard (never "pending").
#
# Usage: apps/rcc/scripts/run-pending-realapi.sh <backend-tip-sha> [rcc-ref]
#   <backend-tip-sha>  Backend commit to test against (e.g. the P2-094 / P2-094b tip).
#   [rcc-ref]          RCC side to merge in; default task/P2-096-rcc-completion-verify.
#
# What it does (local only, synthetic only):
#   1. git worktree add --detach <tmp> <backend-sha>, then merge <rcc-ref> into that DETACHED HEAD
#      (no branch is created, moved or checked out; main and the backend branch are untouched).
#      A merge conflict stops the run (logged) and the temp worktree is removed.
#   2. npm ci; build domain, api-client, device-adapters, ui (what apps/rcc needs).
#   3. RCC_EXPECT_P2094B=1 RCC_EXPECT_P2094=1 vitest run realapi/p2096pending.realapi.test.ts
#      The tests boot cloud-api in-process on 127.0.0.1 with an OS-assigned port (port 0); this
#      script opens no port and never uses 4000 or 5173.
#   4. Logs go to <this worktree>/evidence/test-runs/2026-10-25-p2-096-rcc-completion-verify/
#      as pending-realapi-<backend-sha7>-*.log. Exit code = the vitest exit code.
# Env: KEEP_WORKTREE=1 keeps the temp worktree for debugging. RUN_ALL_REALAPI=1 also runs the
#      whole realapi folder (forced flags on) after the two tests.
set -euo pipefail

BACKEND_SHA="${1:?usage: run-pending-realapi.sh <backend-tip-sha> [rcc-ref]}"
RCC_REF="${2:-task/P2-096-rcc-completion-verify}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_WT="$(git -C "$SCRIPT_DIR" rev-parse --show-toplevel)"
EVID="$REPO_WT/evidence/test-runs/2026-10-25-p2-096-rcc-completion-verify"
mkdir -p "$EVID"

FULL_SHA="$(git -C "$REPO_WT" rev-parse --verify "${BACKEND_SHA}^{commit}")"
RCC_SHA="$(git -C "$REPO_WT" rev-parse --verify "${RCC_REF}^{commit}")"
SHORT="${FULL_SHA:0:7}"
PFX="$EVID/pending-realapi-$SHORT"
TMP="$(mktemp -d /tmp/rcc-pending-XXXXXX)"
START=$(date +%s)

log() { echo "[run-pending-realapi $(date '+%H:%M:%S %Z')] $*" | tee -a "$PFX-summary.log"; }
cleanup() {
  if [[ "${KEEP_WORKTREE:-0}" != "1" ]]; then
    git -C "$REPO_WT" worktree remove --force "$TMP" >/dev/null 2>&1 || true
    rm -rf "$TMP"
  else
    log "kept temp worktree $TMP"
  fi
}
trap cleanup EXIT

: > "$PFX-summary.log"
log "backend=$FULL_SHA rcc=$RCC_REF ($RCC_SHA) tmp=$TMP"

# 1. throwaway worktree at the backend tip, RCC branch merged into the detached HEAD
git -C "$REPO_WT" worktree add --detach "$TMP" "$FULL_SHA" > "$PFX-worktree.log" 2>&1
if ! git -C "$TMP" -c user.name="RG RCC (throwaway)" -c user.email="rg-rcc@localhost" \
     merge --no-ff --no-edit "$RCC_SHA" >> "$PFX-worktree.log" 2>&1; then
  git -C "$TMP" diff --name-only --diff-filter=U >> "$PFX-worktree.log" 2>&1 || true
  git -C "$TMP" merge --abort >> "$PFX-worktree.log" 2>&1 || true
  log "MERGE CONFLICT merging $RCC_REF into $SHORT (see $(basename "$PFX")-worktree.log)"
  exit 3
fi
log "merged: $(git -C "$TMP" log --oneline -1)"

# 2. install and build
( cd "$TMP" && npm ci --no-audit --no-fund ) > "$PFX-npm-ci.log" 2>&1
for pkg in domain api-client device-adapters ui; do
  ( cd "$TMP" && npm run build -w "@rideguard/$pkg" ) >> "$PFX-build.log" 2>&1
done
log "install+build done ($(( $(date +%s) - START ))s)"

# 3. the two pending tests, forced on
set +e
( cd "$TMP/apps/rcc" && RCC_EXPECT_P2094B=1 RCC_EXPECT_P2094=1 \
    npx vitest run realapi/p2096pending.realapi.test.ts --reporter=verbose ) > "$PFX-vitest.log" 2>&1
RC=$?
if [[ "${RUN_ALL_REALAPI:-0}" == "1" ]]; then
  ( cd "$TMP/apps/rcc" && RCC_EXPECT_P2094B=1 RCC_EXPECT_P2094=1 \
      npx vitest run realapi --reporter=verbose ) > "$PFX-vitest-realapi-all.log" 2>&1
  RC_ALL=$?
  log "all realapi (forced) exit=$RC_ALL"
  [[ $RC -eq 0 ]] && RC=$RC_ALL
fi
set -e

grep -E "\[p2096pending\]|Tests |Test Files" "$PFX-vitest.log" | tee -a "$PFX-summary.log" || true
log "pending tests exit=$RC elapsed=$(( $(date +%s) - START ))s"
exit $RC
