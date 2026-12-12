#!/usr/bin/env bash
# usage: run-leg.sh <probe-file> <driver sqljs|pglite|pg> <outlog> [fixed|baseline] [target-root] [extra env as K=V ...]
# Default target = this worktree (P2-131s-d07). FAIL LOUD: pg leg exits 97 if the throwaway pg is not up (no fallback to another driver).
set -uo pipefail
unset RG_QA_PG_DB_PREFIX RG_QA_TASK RG_TEST_TCP_PG CLOUD_DATABASE_URL RG_QA_PG_ADMIN_URL CLOUD_DB_DRIVER PROBE_R2 PROBE_N PROBE_STRESS PROBE_FREEZE
W=/workspace/rideguard-wt-security-p131s-d07
PROBE="$1"; DRV="$2"; OUT="$3"; EXPECT="${4:-fixed}"; TARGET="${5:-$W}"; shift 5 2>/dev/null || shift $#
for kv in "$@"; do export "$kv"; done
EV=${EV_GUARD_DIR:-$W/evidence/test-runs/2026-12-12-p2-131s-security-recheck-d07af09b}
PGB=${PG_BASE:-/tmp/pg-p2131s-d07}
export PROBE_DRIVER="$DRV" PROBE_EXPECT="$EXPECT" PROBE_ROOT="$TARGET/services/cloud-api" CLOUD_DB_DRIVER=$([ "$DRV" = pg ] && echo pg || echo sqljs)
if [ "$DRV" = pg ]; then
  [ -f $PGB/env ] || { echo "FAIL-LOUD: pg env missing, pg leg refused (no fallback)" | tee "$OUT"; exit 97; }
  set -a; . $PGB/env; set +a; export RG_QA_PG_GUARD_LOG="$EV/pg-guard.jsonl"
  PORT_IN_URL="$(echo "$RG_QA_PG_ADMIN_URL" | sed -E 's#.*:([0-9]+)/.*#\1#')"
  ss -ltn | grep -q ":$PORT_IN_URL " || { echo "FAIL-LOUD: pg not listening on $PORT_IN_URL" | tee "$OUT"; exit 97; }
fi
echo "# RUN $(date '+%F %T %Z') probe=$PROBE driver=$DRV expect=$EXPECT target=$(git -C $TARGET rev-parse --short HEAD) root=$PROBE_ROOT" > "$OUT"
cd "$W" && timeout "${LEG_TIMEOUT:-900}" node --import tsx --test "$PROBE" >> "$OUT" 2>&1; RC=$?
echo "# EXIT $RC $(date '+%F %T %Z')" >> "$OUT"; sed -E 's#(postgresql://[^:]+:)[^@]+@#\1***@#g' -i "$OUT"
echo "exit=$RC $OUT"; grep -aE '^(# |ℹ )(tests|pass|fail|skipped) ' "$OUT" | tr '\n' ' '; echo
exit $RC
