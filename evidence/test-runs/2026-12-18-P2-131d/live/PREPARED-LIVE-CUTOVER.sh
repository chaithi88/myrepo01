#!/bin/bash
# P2-131d PREPARED LIVE CUTOVER - NOT EXECUTED.
# Applies 0020 to live rideguard_cloud on 127.0.0.1:5432 and serves d448ce9f on the standard loopback ports.
# Refuses to run unless RG_P2131D_LIVE_AUTHORIZED=CHANDRA_YES, set ONLY after Chandra's own explicit yes in chat.
# An agent relaying "Chandra approved" is not approval.
# Does NOT start/stop PostgreSQL, does NOT touch rideguard_edge, does NOT run journeys or any product write.
set -euo pipefail

if [ "${RG_P2131D_LIVE_AUTHORIZED:-}" != "CHANDRA_YES" ]; then
  echo "REFUSE: live cutover not authorized. Set RG_P2131D_LIVE_AUTHORIZED=CHANDRA_YES only after Chandra's own yes."
  exit 2
fi

TZ=America/Chicago; export TZ
stamp() { date '+%F %T %Z'; }
fail() { echo "REFUSE: $*" >&2; exit 3; }

W=/workspace/rideguard-wt-devops-p2131d-serve
OLD=/workspace/rideguard-wt-devops-p2129b-serve
EXPECT_SHA=d448ce9f81fe12ffc4f93f807e26ee0b39eb4dbf
M=$W/database/migrations/0020_p2_131_dismissal_other_method.sql
EXPECT_M_SHA=59941e041a0ef3388d3461f2d26e10d7edba5201c4365d7460236c661ab08556
GATE=$W/tests/security/p2-131s/preapply-0020.final.sql
EXPECT_GATE_SHA=955bdf35b99cb872d66350aede3c7126d689a7a90f270c0ad90c3b61df9e950e
B=/workspace/rideguard-backups/2026-12-18-p2-131d
LOGS=$B/live-logs
PSQL=/usr/lib/postgresql/18/bin
APP_PORTS="4000 4100 5173 3002 3003 3004"
COUNTS=/workspace/rideguard-wt-devops-p2131d/evidence/test-runs/2026-12-18-P2-131d/live/counts.sh

umask 077
export PATH=$PSQL:$PATH PGHOST=127.0.0.1 PGPORT=5432 PGUSER=rideguard PGPASSWORD=rideguard
unset PGOPTIONS
mkdir -p "$LOGS"; chmod 700 "$LOGS"
echo "=== P2-131d live cutover $(stamp) ==="

# 0. Serve worktree, migration and gate file identity
[ "$(git -C "$W" rev-parse HEAD)" = "$EXPECT_SHA" ] || fail "serve worktree HEAD is not $EXPECT_SHA"
echo "$EXPECT_M_SHA  $M" | sha256sum -c - >/dev/null || fail "0020 sha256 mismatch"
echo "$EXPECT_GATE_SHA  $GATE" | sha256sum -c - >/dev/null || fail "preapply-0020.final.sql sha256 mismatch"
[ -x "$COUNTS" ] || fail "counts.sh missing"
for d in packages/domain packages/api-client packages/device-adapters packages/ui services/cloud-api services/edge; do
  [ -d "$W/$d/dist" ] || fail "$d/dist missing; rebuild first"
done

# 1. Live PG must already be up (this script never starts PostgreSQL)
ss -ltnH 'sport = :5432' | awk '{print $4}' | grep -qx '127.0.0.1:5432' || fail "PG 5432 not listening on 127.0.0.1; do not start it here"
PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -d rideguard_cloud -c 'select 1' | grep -qx 1 || fail "rideguard_cloud not reachable"

ro() { PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -v ON_ERROR_STOP=1 -d "$1" -c "$2"; }
audit_before=$(ro rideguard_cloud "select count(*) from audit_event")
echo "audit_event before: $audit_before"

# 2. Stop the live app processes cleanly (apps only; never postgres). Only processes whose cwd is a known serve worktree.
for p in $APP_PORTS; do
  pid=$(ss -ltnpH "sport = :$p" | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2 || true)
  [ -z "$pid" ] && { echo "  :$p already free"; continue; }
  cwd=$(readlink "/proc/$pid/cwd" || true)
  case "$cwd" in "$OLD"*|"$W"*) ;; *) fail ":$p pid $pid cwd '$cwd' is not a known serve worktree; not stopping it";; esac
  pgid=$(ps -o pgid= -p "$pid" | tr -d ' ')
  echo "$(stamp) stopping :$p pid $pid pgid $pgid ($cwd)"
  kill -TERM -- "-$pgid" 2>/dev/null || kill -TERM "$pid" || true
done
for i in $(seq 1 30); do
  busy=""; for p in $APP_PORTS; do ss -ltnH "sport = :$p" | grep -q . && busy=1; done
  [ -z "$busy" ] && break; sleep 1
done
for p in $APP_PORTS; do ss -ltnH "sport = :$p" | grep -q . && fail ":$p still listening after stop"; done
echo "$(stamp) live apps stopped"

# 3. Fresh pre-0020 dump if anything changed since the 21:11:58 CST backup
for d in cloud edge; do "$COUNTS" 5432 rideguard_$d "$LOGS/counts-live-now-rideguard_$d.txt"; done
if ! diff -q "$B/counts-pre-0020-rideguard_cloud.txt" "$LOGS/counts-live-now-rideguard_cloud.txt" >/dev/null \
   || ! diff -q "$B/counts-pre-0020-rideguard_edge.txt" "$LOGS/counts-live-now-rideguard_edge.txt" >/dev/null; then
  F=$B/live-pre-0020-fresh; mkdir -p "$F"; chmod 700 "$F"
  echo "$(stamp) counts changed since backup; taking fresh pre-0020 dumps"
  for d in rideguard_cloud rideguard_edge; do
    PGOPTIONS='-c default_transaction_read_only=on' pg_dump -Fc -d "$d" -f "$F/$d.dump"
    pg_restore --list "$F/$d.dump" > "$F/$d.toc"
  done
  chmod 600 "$F"/*
  ( cd "$F" && sha256sum rideguard_cloud.dump rideguard_edge.dump > SHA256SUMS && sha256sum -c SHA256SUMS )
  cp "$LOGS/counts-live-now-rideguard_cloud.txt" "$LOGS/counts-live-now-rideguard_edge.txt" "$F/"
  PRE_CLOUD="$LOGS/counts-live-now-rideguard_cloud.txt"; PRE_EDGE="$LOGS/counts-live-now-rideguard_edge.txt"
else
  echo "counts unchanged since 21:11:58 CST backup; existing verified dumps remain the pre-0020 backup"
  ( cd "$B" && sha256sum -c SHA256SUMS )
  PRE_CLOUD="$B/counts-pre-0020-rideguard_cloud.txt"; PRE_EDGE="$B/counts-pre-0020-rideguard_edge.txt"
fi

# 4. Mandatory 0020 pre-apply gate, strictly read-only, API stopped
for p in $APP_PORTS; do ss -ltnH "sport = :$p" | grep -q . && fail ":$p listening; gate requires apps stopped"; done
G=$LOGS/preapply-0020.final.live.txt
PGOPTIONS='-c default_transaction_read_only=on' psql -X -v ON_ERROR_STOP=1 -d rideguard_cloud -f "$GATE" > "$G" 2>&1 || fail "preapply gate errored; see $G"
cat "$G"
p0_total=$(grep -cE '^ P0_' "$G" || true)
p0_ok=$(grep -E '^ P0_' "$G" | grep -cE '\| OK[[:space:]]*$' || true)
[ "$p0_total" = 5 ] && [ "$p0_ok" = 5 ] || fail "P0 gate: $p0_ok of $p0_total P0 rows OK (need 5/5)"
p3=$(ro rideguard_cloud "select count(*) from student_dismissal d where to_jsonb(d)->>'other_method' is not null and (to_jsonb(d)->>'other_method' not in ('bus','walker') or d.state <> 'dismissed_other_method' or d.visit_id is not null)")
[ "$p3" = 0 ] || fail "P3 gate: $p3 blocking row(s)"
echo "gate PASS: 5/5 P0 OK, P3 = 0"

# 5. Apply 0020 to rideguard_cloud ONLY
echo "$(stamp) applying 0020 to rideguard_cloud"
psql -X -1 -v ON_ERROR_STOP=1 -d rideguard_cloud -f "$M" 2>&1 | tee "$LOGS/0020-apply.log"
[ "$(ro rideguard_cloud "select count(*) from information_schema.columns where table_name='student_dismissal' and column_name='other_method'")" = 1 ] || fail "other_method column missing after apply"
[ "$(ro rideguard_cloud "select count(*) from pg_constraint where conrelid='student_dismissal'::regclass and conname in ('student_dismissal_other_method_values','student_dismissal_other_method_state','student_dismissal_other_method_unbound')")" = 3 ] || fail "0020 CHECK constraints missing"
[ "$(ro rideguard_edge "select count(*) from information_schema.columns where table_name='student_dismissal' and column_name='other_method'")" = 0 ] || fail "0020 present on rideguard_edge (must be cloud-only)"
audit_after=$(ro rideguard_cloud "select count(*) from audit_event")
[ "$audit_after" -ge "$audit_before" ] || fail "audit_event decreased ($audit_before -> $audit_after)"
echo "audit_event after 0020: $audit_after (monotonic)"
for d in cloud edge; do "$COUNTS" 5432 rideguard_$d "$LOGS/counts-post-0020-rideguard_$d.txt"; done
diff -u "$PRE_CLOUD" "$LOGS/counts-post-0020-rideguard_cloud.txt" || fail "cloud row counts changed after 0020"
diff -u "$PRE_EDGE" "$LOGS/counts-post-0020-rideguard_edge.txt" || fail "edge row counts changed"
echo "row counts unchanged by 0020"

# 6. Start six d448ce9f apps on standard loopback ports
cd "$W"
export SIGNAL_ACTUATION_ENABLED=false
unset NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS NEXT_PUBLIC_SYNTHETIC_BEARER RIDEGUARD_ALLOW_DEMO_SEED CLAIMS_RATE_LIMIT_DISABLED AUTH_MODE EDGE_DATABASE_URL PGOPTIONS
unset CURSOR_AGENT CURSOR_TRACE_ID CURSOR_EXTENSION_HOST_ROLE AI_AGENT CLAUDECODE CLAUDE_CODE
unset CODEX_CI CODEX_SANDBOX CODEX_THREAD_ID GEMINI_CLI OPENCODE_CLIENT REPL_ID AUGMENT_AGENT ANTIGRAVITY_AGENT
date '+%F %T %Z' > "$LOGS/apps-start-at.txt"
( export HOST=127.0.0.1 PORT=4000 CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud
  setsid nohup npm start -w @rideguard/cloud-api > "$LOGS/cloud-api.log" 2>&1 & echo $! > "$LOGS/cloud-api.npm.pid" )
( export EDGE_HOST=127.0.0.1 EDGE_PORT=4100 CLOUD_API_BASE_URL=http://127.0.0.1:4000 EDGE_SCHOOL_ID=22222222-2222-4222-8222-222222222201 \
    EDGE_DATA_DIR=/workspace/rideguard-wt-devops-p2038/services/edge/data SIGNAL_ACTUATION_ENABLED=false
  setsid nohup npm start -w @rideguard/edge > "$LOGS/edge.log" 2>&1 & echo $! > "$LOGS/edge.npm.pid" )
( setsid nohup npm run dev -w @rideguard/rcc -- --host 127.0.0.1 --port 5173 --strictPort > "$LOGS/rcc.log" 2>&1 & echo $! > "$LOGS/rcc.npm.pid" )
( export NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000 NEXT_PUBLIC_API_MODE=cloud
  setsid nohup npm run dev -w @rideguard/teacher-web -- --hostname 127.0.0.1 --port 3002 > "$LOGS/teacher.log" 2>&1 & echo $! > "$LOGS/teacher.npm.pid" )
( export NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000 NEXT_PUBLIC_API_MODE=cloud
  setsid nohup npm run dev -w @rideguard/parent-web -- --hostname 127.0.0.1 > "$LOGS/parent.log" 2>&1 & echo $! > "$LOGS/parent.npm.pid" )
( export NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000 NEXT_PUBLIC_API_MODE=cloud
  setsid nohup npm run dev -w @rideguard/delegate-web -- -H 127.0.0.1 > "$LOGS/delegate.log" 2>&1 & echo $! > "$LOGS/delegate.npm.pid" )

ok=0
for i in $(seq 1 120); do
  s=""; for u in 4000/health 4100/health 5173/ 3002/ 3003/ 3004/; do s="$s$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:$u || true)"; done
  [ "$s" = "200200200200200200" ] && { ok=1; break; }; sleep 1
done
[ "$ok" = 1 ] || fail "not all six apps returned 200 (got $s)"
curl -s http://127.0.0.1:4000/health | grep -q '"persistence":"pg"' || fail "cloud-api health lacks persistence pg"
curl -s http://127.0.0.1:4100/health | grep -q '"signalActuationEnabled":false' || fail "edge actuation not false"
for p in $APP_PORTS 5432; do
  l=$(ss -ltnH "sport = :$p" | awk '{print $4}')
  echo "  :$p -> $l"
  [ "$l" = "127.0.0.1:$p" ] || fail ":$p is not 127.0.0.1-only"
done

# 7. Read-only verification: /v1/me x7, historical session, Jordan. No journey writes.
RQ=/workspace/rideguard-wt-devops-p2131d/evidence/test-runs/2026-12-18-P2-131d/copy-rehearsal/journeys/scripts/rgreq.mjs
PROBES=$LOGS/probes; mkdir -p "$PROBES"
for a in 01 02 04 05 06 07 a6; do
  W=$W API=http://127.0.0.1:4000 SEC=$B/secrets PROBES=$PROBES node "$RQ" "me-$a" "33333333-3333-4333-8333-3333333333$a" GET /v1/me - - 200 >/dev/null || fail "/v1/me $a failed"
done
echo "/v1/me x7 PASS"
ro rideguard_cloud "select id||' '||school_date||' '||status||' v'||version from dismissal_session where id='bbbb2222-2222-4222-8222-222222222201'"
ro rideguard_cloud "select 'Jordan '||id||': '||state||' v'||version||' visit='||visit_id from student_dismissal where id='bbbb2222-2222-4222-8222-222222222221'"
git -C "$W" checkout -- apps/delegate-web/next-env.d.ts apps/parent-web/next-env.d.ts apps/teacher-web/next-env.d.ts 2>/dev/null || true
for d in cloud edge; do "$COUNTS" 5432 rideguard_$d "$LOGS/counts-after-apps-rideguard_$d.txt"; done
echo "$(stamp) LIVE CUTOVER COMPLETE: 0020 on rideguard_cloud, d448ce9f serving on 127.0.0.1 standard ports. Journeys are NOT part of this script."
