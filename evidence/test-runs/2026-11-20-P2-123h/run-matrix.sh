#!/usr/bin/env bash
# P2-123h clock-independence matrix. Faketime is applied only to the node test process.
set -euo pipefail
QA=/workspace/rideguard-wt-qa-p2123h
EVID="$QA/evidence/test-runs/2026-11-20-P2-123h"
LIBFAKE=/tmp/libfaketime/src/libfaketime.so.1
PG_PORT=55770
CLOSED_PORT=55771
BYPASS_PORT=45773
NATIVE=/workspace/rideguard-tools/embedded-pg-18.4/node_modules/@embedded-postgres/linux-x64/native
COUNTS="$EVID/CLOCK-COUNTS.md"
CMDS="$EVID/logs/commands.jsonl"
mkdir -p "$EVID/logs" "$EVID/runs"
cd "$QA"
export TZ=America/Chicago

ct() { TZ=America/Chicago date '+%Y-%m-%d %H:%M:%S %z'; }

# Parse node:test footer. not-run := cancelled.
parse_counts() {
  local f="$1"
  python3 - "$f" << 'PY'
import re,sys,pathlib
t=pathlib.Path(sys.argv[1]).read_text(errors="replace")
def n(label):
    ms=re.findall(r"^ℹ %s (\d+)"%re.escape(label), t, re.M)
    return int(ms[-1]) if ms else None
print(n("pass") or 0, n("fail") or 0, n("skipped") or 0, n("cancelled") or 0, n("tests") or 0)
PY
}

record_row() {
  local scenario="$1" file="$2" driver="$3" kind="$4" fake="$5" start="$6" end="$7" exitc="$8" logfile="$9"
  local counts; counts=$(parse_counts "$logfile")
  local p f s n t
  read p f s n t <<<"$counts"
  echo "| $scenario | $file | $driver | $kind | $fake | $p | $f | $s | $n | $exitc | $start | $end |" >> "$COUNTS"
  python3 -c "import json,sys; print(json.dumps({'scenario':sys.argv[1],'file':sys.argv[2],'driver':sys.argv[3],'kind':sys.argv[4],'faketime':sys.argv[5],'start_ct':sys.argv[6],'end_ct':sys.argv[7],'exit':int(sys.argv[8]),'passed':int(sys.argv[9]),'failed':int(sys.argv[10]),'skipped':int(sys.argv[11]),'not_run':int(sys.argv[12]),'tests':int(sys.argv[13]),'log':sys.argv[14]}, separators=(',',':')))" \
    "$scenario" "$file" "$driver" "$kind" "$fake" "$start" "$end" "$exitc" "$p" "$f" "$s" "$n" "$t" "$logfile" >> "$CMDS"
  echo "  $file $driver: $p/$f/$s/$n exit=$exitc"
}

run_one() {
  local scenario="$1" file="$2" driver="$3" kind="$4" fake="$5"
  local base slim
  slim=$(basename "$file" .test.ts)
  local outdir="$EVID/runs/${kind}-${scenario}-${driver}"
  mkdir -p "$outdir/p2045/logs" "$outdir/p2045/db"
  local logfile="$outdir/${slim}.txt"
  local start end e
  start="$(ct)"
  local envcmd=(env TZ=America/Chicago
    P2045_EVIDENCE_DIR="$outdir/p2045"
    P2045_BYPASS_PORT="$BYPASS_PORT"
    P2123H_SEED_LOG="$outdir/seed-dates.jsonl")
  if [[ "$driver" == "pg" ]]; then
    envcmd+=(CLOUD_DB_DRIVER=pg RG_QA_PG_ADMIN_URL="$RG_QA_PG_ADMIN_URL")
  elif [[ "$driver" == "pglite" ]]; then
    envcmd+=(CLOUD_DB_DRIVER=pglite)
  else
    envcmd+=(CLOUD_DB_DRIVER=sqljs)
  fi
  # do not leak faketime into date/ss; only the test process
  if [[ -n "$fake" ]]; then
    envcmd+=(LD_PRELOAD="$LIBFAKE" "FAKETIME=@${fake}" FAKETIME_DONT_FAKE_MONOTONIC=1)
  fi
  set +e
  "${envcmd[@]}" node --import tsx --test "$file" >"$logfile" 2>&1
  e=$?
  set -e
  end="$(ct)"
  record_row "$scenario" "$file" "$driver" "$kind" "${fake:-real-clock}" "$start" "$end" "$e" "$logfile"
  # leftover bypass port
  if ss -ltnH "sport = :$BYPASS_PORT" | grep -q .; then
    for pid in $(ss -ltnpH "sport = :$BYPASS_PORT" | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u); do
      kill "$pid" 2>/dev/null || true
    done
  fi
  return 0
}

# ---- header ----
{
  echo "# P2-123h clock-independence counts"
  echo
  echo "Times are America/Chicago (UTC-6). Faketime TZ=America/Chicago; only the node test process is preloaded."
  echo "Throwaway PG 127.0.0.1:${PG_PORT}. Closed-port control ${CLOSED_PORT}."
  echo
  echo "| Scenario | File | Driver | Kind | Faketime (America/Chicago) | Passed | Failed | Skipped | Not-run | Exit | Start CT | End CT |"
  echo "|---|---|---|---|---|---:|---:|---:|---:|---:|---|---|"
} > "$COUNTS"
: > "$CMDS"

# ---- closed-port control (fail-loud, no sqljs/PGlite fallback) ----
echo "===== closed-port control :$CLOSED_PORT ====="
if ss -ltnH "sport = :$CLOSED_PORT" | grep -q .; then echo "ERROR: closed-port $CLOSED_PORT is unexpectedly listening"; exit 2; fi
start="$(ct)"
set +e
CLOUD_DB_DRIVER=pg RG_QA_PG_ADMIN_URL="postgresql://rg_qa_p2123h:REDACTED@127.0.0.1:${CLOSED_PORT}/postgres" \
  node --import tsx --test tests/acceptance/t01-standard-single-child.test.ts \
  >"$EVID/logs/closed-port-control.txt" 2>&1
closed_rc=$?
set -e
end="$(ct)"
echo "closed-port exit=$closed_rc start=$start end=$end"
# must fail; must mention ECONNREFUSED or connection refused; must not silently pass on sqljs
if [[ $closed_rc -eq 0 ]]; then
  echo "FAIL: closed-port control unexpectedly passed" | tee -a "$EVID/logs/closed-port-control.txt"
  exit 2
fi
if ! rg -q "ECONNREFUSED|connect ECONNREFUSED|ECONNREFUSED" "$EVID/logs/closed-port-control.txt"; then
  # still fail-loud if it refused pg before connecting? show snippet
  echo "NOTE: exit=$closed_rc; checking for sqljs fallback or other fail-loud error"
  if rg -q "sqljs|PGlite|pglite" "$EVID/logs/closed-port-control.txt" && ! rg -q "refused|ECONNREFUSED|connect" "$EVID/logs/closed-port-control.txt"; then
    echo "FAIL: possible fallback"; exit 2
  fi
fi
# confirm no sqljs success path
if rg -q "ℹ pass 1" "$EVID/logs/closed-port-control.txt" && ! rg -q "ℹ fail" "$EVID/logs/closed-port-control.txt"; then
  echo "FAIL: tests passed under closed-port (fallback?)"; exit 2
fi
echo "closed-port control: fail-loud exit $closed_rc (see logs/closed-port-control.txt)"

# ---- start throwaway PG ----
echo "===== start throwaway PG :$PG_PORT ====="
if ss -ltnH "sport = :$PG_PORT" | grep -q .; then echo "ERROR: $PG_PORT in use"; exit 2; fi
for p in 5432 4000 3002 3003 5173 4100 3004; do
  if ss -ltnH "sport = :$p" | grep -q .; then echo "REFUSED: demo port $p is listening"; exit 2; fi
done
unset RG_QA_PG_ROOT RG_QA_PG_PORT RG_QA_PG_USER RG_QA_PG_ADMIN_URL RG_QA_PG_DATABASE_URL RG_QA_PG_HOST RG_QA_PG_PASSWORD || true
export RG_QA_PG_NATIVE="$NATIVE"
export RG_QA_PG_PORT="$PG_PORT"
export RG_QA_PG_ROOT=/tmp/rg-qa-p2123h-pg
export RG_QA_PG_USER=rg_qa_p2123h
bash "$QA/tests/acceptance/p2-085/throwaway-pg.sh" start | tee "$EVID/logs/throwaway-pg-start.txt"
# do not print the password URL into evidence later
eval "$(bash "$QA/tests/acceptance/p2-085/throwaway-pg.sh" env | sed '/ADMIN_URL/s/:[^@]*@/:***@/' >/dev/null)"
# actually need the real URL in the env of this process, but not in committed logs
eval "$(bash "$QA/tests/acceptance/p2-085/throwaway-pg.sh" env)"
# redact the URL if it landed in throwaway-pg-start (script doesn't print URL on start)
export RG_QA_PG_ADMIN_URL

cleanup_pg() {
  bash "$QA/tests/acceptance/p2-085/throwaway-pg.sh" stop >>"$EVID/logs/throwaway-pg-stop.txt" 2>&1 || true
}
trap cleanup_pg EXIT

# ---- negative control: unmodified copies run from same dirs (imports resolve) ----
echo "===== negative control ====="
NEG_DIR_ACC="$QA/tests/acceptance"
NEG_DIR_SEC="$QA/tests/security"
NEG_DIR_P45="$QA/tests/acceptance/p2-045"
cp "$EVID/negative-control/t01-standard-single-child.unmodified.test.ts" "$NEG_DIR_ACC/t01-standard-single-child.unmodified.test.ts"
cp "$EVID/negative-control/priority-failures.unmodified.test.ts" "$NEG_DIR_ACC/priority-failures.unmodified.test.ts"
cp "$EVID/negative-control/disassociation-bypass.unmodified.test.ts" "$NEG_DIR_P45/disassociation-bypass.unmodified.test.ts"
cp "$EVID/negative-control/ab-pd-12-csrf-delegation.unmodified.test.ts" "$NEG_DIR_SEC/ab-pd-12-csrf-delegation.unmodified.test.ts"
cleanup_unmod() {
  rm -f "$NEG_DIR_ACC/t01-standard-single-child.unmodified.test.ts" \
        "$NEG_DIR_ACC/priority-failures.unmodified.test.ts" \
        "$NEG_DIR_P45/disassociation-bypass.unmodified.test.ts" \
        "$NEG_DIR_SEC/ab-pd-12-csrf-delegation.unmodified.test.ts"
}
trap 'cleanup_unmod; cleanup_pg' EXIT

# negative clocks: real + each old literal
declare -a NEG_SCENARIOS=(
  "neg-real-clock|"
  "neg-2026-09-17|2026-09-17 12:00:00"
  "neg-2026-10-05|2026-10-05 12:00:00"
  "neg-2026-10-06|2026-10-06 12:00:00"
  "neg-2026-12-20|2026-12-20 12:00:00"
)
declare -a NEG_FILES=(
  tests/acceptance/t01-standard-single-child.unmodified.test.ts
  tests/acceptance/priority-failures.unmodified.test.ts
  tests/acceptance/p2-045/disassociation-bypass.unmodified.test.ts
  tests/security/ab-pd-12-csrf-delegation.unmodified.test.ts
)
for entry in "${NEG_SCENARIOS[@]}"; do
  scen="${entry%%|*}"; fake="${entry#*|}"
  echo "--- $scen faketime='${fake:-none}' sqljs ---"
  for f in "${NEG_FILES[@]}"; do
    run_one "$scen" "$f" sqljs unmodified "$fake"
  done
done
# one pg negative at the priority literal
echo "--- neg-2026-10-05 pg ---"
run_one "neg-2026-10-05" tests/acceptance/priority-failures.unmodified.test.ts pg unmodified "2026-10-05 12:00:00"
cleanup_unmod
trap cleanup_pg EXIT

# ---- official patched matrix ----
echo "===== official patched matrix ====="
declare -a CLOCKS=(
  "real-clock|"
  "around-t01-2026-09-17|2026-09-17 12:00:00"
  "around-pf-2026-10-05|2026-10-05 12:00:00"
  "around-pf-2026-10-06|2026-10-06 12:00:00"
  "around-disassoc-2026-12-20|2026-12-20 12:00:00"
  "month-boundary-2026-09-30|2026-09-30 23:30:00"
  "month-boundary-2026-10-01|2026-10-01 00:30:00"
  "month-boundary-2026-12-31|2026-12-31 23:30:00"
  "month-boundary-2027-01-01|2027-01-01 00:30:00"
  "dst-start-2026-03-08-0130-CST|2026-03-08 01:30:00"
  "dst-start-2026-03-08-0330-CDT|2026-03-08 03:30:00"
  "dst-end-2026-11-01-0030-CDT|2026-11-01 00:30:00"
  "dst-end-2026-11-01-0230-CST|2026-11-01 02:30:00"
)
declare -a PATCHED=(
  tests/acceptance/t01-standard-single-child.test.ts
  tests/acceptance/priority-failures.test.ts
  tests/acceptance/p2-045/disassociation-bypass.test.ts
  tests/security/ab-pd-12-csrf-delegation.test.ts
)
for entry in "${CLOCKS[@]}"; do
  scen="${entry%%|*}"; fake="${entry#*|}"
  echo "--- $scen faketime='${fake:-none}' ---"
  for f in "${PATCHED[@]}"; do
    run_one "$scen" "$f" sqljs patched "$fake"
    run_one "$scen" "$f" pg patched "$fake"
    if [[ "$f" == *disassociation-bypass.test.ts ]]; then
      run_one "$scen" "$f" pglite patched "$fake"
    fi
  done
done

echo "===== matrix complete $(ct) ====="
