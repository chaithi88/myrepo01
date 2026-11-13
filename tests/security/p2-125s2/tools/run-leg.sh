#!/usr/bin/env bash
# usage: run-leg.sh <probe-file> <driver sqljs|pglite|pg> <outlog> [fixed|baseline] [target-root]
# target-root: dir containing services/cloud-api (default this worktree = d0d25eb5). Control (older SHA): /workspace/rideguard-wt-security-p2125s-control (501fe3e2, read-only)
set -uo pipefail
W=/workspace/rideguard-wt-security-p2125s2
PROBE="$1"; DRV="$2"; OUT="$3"; EXPECT="${4:-fixed}"; TARGET="${5:-$W}"
EV=$W/evidence/test-runs/2026-11-12-p2-125s2-authz-revision
export PROBE_DRIVER="$DRV" PROBE_EXPECT="$EXPECT" PROBE_ROOT="$TARGET/services/cloud-api" CLOUD_DB_DRIVER=$([ "$DRV" = pg ] && echo pg || echo sqljs)
if [ "$DRV" = pg ]; then set -a; . /tmp/pg-p2125s2/env; set +a; export RG_QA_PG_GUARD_LOG="$EV/pg-guard.jsonl"; fi
echo "# RUN $(date '+%F %T %Z') probe=$PROBE driver=$DRV expect=$EXPECT target=$(git -C $TARGET rev-parse --short HEAD) root=$PROBE_ROOT" > "$OUT"
cd "$W" && timeout "${LEG_TIMEOUT:-900}" node --import tsx --test "$PROBE" >> "$OUT" 2>&1; RC=$?
echo "# EXIT $RC $(date '+%F %T %Z')" >> "$OUT"; sed -E 's#(postgresql://[^:]+:)[^@]+@#\1***@#g' -i "$OUT"
echo "exit=$RC $OUT"; grep -E '^(# |ℹ )(tests|pass|fail|skipped) ' "$OUT" | tr '\n' ' '; echo
exit $RC
