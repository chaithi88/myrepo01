#!/usr/bin/env bash
# usage: run-leg.sh <probe-file> <driver sqljs|pglite|pg> <outlog> [fixed|baseline] [target-root]
# Default target = this worktree (a6b68304; runtime = c5874ffa). Control: /workspace/rideguard-wt-security-p2125s5-kb re-pointed to c8e0662e (runtime = a6827d11).
# FAIL LOUD: pg leg exits 97 if the throwaway pg env/port is not up (no fallback to another driver).
set -uo pipefail
# P2-125s4 lesson: never inherit a DB prefix/task from the calling shell; each probe-db sets its own guarded default.
unset RG_QA_PG_DB_PREFIX RG_QA_TASK RG_TEST_TCP_PG CLOUD_DATABASE_URL
W=/workspace/rideguard-wt-security-p2125s6
PROBE="$1"; DRV="$2"; OUT="$3"; EXPECT="${4:-fixed}"; TARGET="${5:-$W}"
EV=${EV_GUARD_DIR:-$W/evidence/test-runs/2026-11-23-p2-125s6-security-p2123l-recheck}
PGB=${PG_BASE:-/tmp/pg-p2125s6}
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
