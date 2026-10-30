#!/bin/bash
# psql against the THROWAWAY cluster only (port hard-wired to 55432; refuses anything else)
. /workspace/rideguard-wt-devops-p2092f/evidence/test-runs/2026-10-30-p2-092f-refresh-rehearsal/scripts/throwaway-env.sh
[ "$TPORT" = 55432 ] || { echo "refusing: TPORT=$TPORT"; exit 9; }
PGPASSWORD=rideguard exec /usr/bin/psql -h 127.0.0.1 -p "$TPORT" -U rideguard -X -v ON_ERROR_STOP=1 "$@"
