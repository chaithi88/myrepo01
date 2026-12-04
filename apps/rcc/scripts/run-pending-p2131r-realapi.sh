#!/usr/bin/env bash
# TASK-P2-131r: run pending RCC real-API tests (p2131rpending.realapi.test.ts) FORCED ON against a
# Backend tip that claims P2-131b/c, so they pass or fail hard (never silent skip).
# Usage: apps/rcc/scripts/run-pending-p2131r-realapi.sh <backend-tip-sha> [rcc-ref]
set -euo pipefail
BACKEND_SHA="${1:?usage: run-pending-p2131r-realapi.sh <backend-tip-sha> [rcc-ref]}"
RCC_REF="${2:-task/P2-131r-rcc-dispositions}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_WT="$(git -C "$SCRIPT_DIR" rev-parse --show-toplevel)"
EVID="$REPO_WT/evidence/test-runs/2026-12-03-p2-131r-rcc"
mkdir -p "$EVID"
FULL_SHA="$(git -C "$REPO_WT" rev-parse --verify "${BACKEND_SHA}^{commit}")"
RCC_SHA="$(git -C "$REPO_WT" rev-parse --verify "${RCC_REF}^{commit}")"
SHORT="${FULL_SHA:0:7}"
PFX="$EVID/pending-realapi-$SHORT"
TMP="$(mktemp -d /tmp/rcc-pending-p2131r-XXXXXX)"
START=$(date +%s)
log() { echo "[run-pending-p2131r $(date '+%H:%M:%S %Z')] $*" | tee -a "$PFX-summary.log"; }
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
git -C "$REPO_WT" worktree add --detach "$TMP" "$FULL_SHA" > "$PFX-worktree.log" 2>&1
if ! git -C "$TMP" -c user.name="RG RCC (throwaway)" -c user.email="rg-rcc@localhost" \
     merge --no-ff --no-edit "$RCC_SHA" >> "$PFX-worktree.log" 2>&1; then
  git -C "$TMP" diff --name-only --diff-filter=U >> "$PFX-worktree.log" 2>&1 || true
  git -C "$TMP" merge --abort >> "$PFX-worktree.log" 2>&1 || true
  log "MERGE CONFLICT merging $RCC_REF into $SHORT"
  exit 3
fi
( cd "$TMP" && npm ci --no-audit --no-fund ) > "$PFX-npm-ci.log" 2>&1
for pkg in domain api-client device-adapters ui; do
  ( cd "$TMP" && npm run build -w "@rideguard/$pkg" ) >> "$PFX-build.log" 2>&1
done
set +e
( cd "$TMP/apps/rcc" && RCC_EXPECT_P2131BC=1 \
    npx vitest run realapi/p2131rpending.realapi.test.ts --reporter=verbose ) > "$PFX-vitest.log" 2>&1
RC=$?
set -e
grep -E "\[p2131rpending\]|Tests |Test Files" "$PFX-vitest.log" | tee -a "$PFX-summary.log" || true
log "pending tests exit=$RC elapsed=$(( $(date +%s) - START ))s"
exit $RC
