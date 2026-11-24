#!/usr/bin/env bash
# Run node:test files in chunks of 2-3. Unset CLOUD_DB_DRIVER / RG_TEST_TCP_PG unless FORCE_CLOUD_DB_DRIVER is set.
set -u
API="${API:-/workspace/rideguard-wt-backend-P2-123h-rem/services/cloud-api}"
EV="${EV:-/workspace/rideguard-wt-backend-P2-123h-rem/evidence/test-runs/2026-11-23-P2-123h-remainder-backend}"
LIST="$1"
PREFIX="$2"
CHUNK=${3:-3}
cd "$API" || exit 2
export TZ=America/Chicago
unset RG_TEST_TCP_PG

mapfile -t FILES < <(grep -v '^#' "$LIST" | sed '/^$/d')
n=${#FILES[@]}
idx=0
chunk_i=0
fail=0
: > "$EV/${PREFIX}-summary.txt"
echo "START $(date '+%Y-%m-%d %H:%M:%S %Z') files=$n chunk=$CHUNK prefix=$PREFIX FORCE_CLOUD_DB_DRIVER=${FORCE_CLOUD_DB_DRIVER:-unset}" | tee "$EV/${PREFIX}-start.txt"

while (( idx < n )); do
  group=("${FILES[@]:idx:CHUNK}")
  idx=$((idx + CHUNK))
  log="$EV/${PREFIX}-chunk-${chunk_i}.txt"
  echo "==== chunk $chunk_i ${group[*]} $(date '+%H:%M:%S %Z') ====" | tee -a "$EV/${PREFIX}-summary.txt"
  set +e
  unset CLOUD_DB_DRIVER
  if [[ "${FORCE_CLOUD_DB_DRIVER:-}" != "" ]]; then
    export CLOUD_DB_DRIVER="$FORCE_CLOUD_DB_DRIVER"
  fi
  node --import tsx --test "${group[@]}" >"$log" 2>&1
  ec=$?
  set -e
  unset CLOUD_DB_DRIVER
  counts=$(python3 -c '
import re,sys
text=open(sys.argv[1],encoding="utf-8",errors="replace").read()
def last(*names):
    v=0
    for name in names:
        ms=list(re.finditer(r"(?:^# |\u2139 |info )"+name+r" +(\d+)", text, re.M))
        if ms: v=int(ms[-1].group(1))
    return v
print(last("tests"), last("pass"), last("fail"), last("skipped","skip"))
' "$log")
  tests=$(echo "$counts" | awk "{print \$1}")
  pass=$(echo "$counts" | awk "{print \$2}")
  failc=$(echo "$counts" | awk "{print \$3}")
  skip=$(echo "$counts" | awk "{print \$4}")
  echo "chunk $chunk_i EXIT $ec tests=$tests pass=$pass fail=$failc skip=$skip" | tee -a "$EV/${PREFIX}-summary.txt"
  if [[ $ec -ne 0 || $failc -gt 0 ]]; then
    fail=1
    echo "---- tail $log ----" | tee -a "$EV/${PREFIX}-summary.txt"
    tail -60 "$log" | tee -a "$EV/${PREFIX}-summary.txt"
  fi
  chunk_i=$((chunk_i + 1))
done

echo "END $(date '+%Y-%m-%d %H:%M:%S %Z') PREFIX=$PREFIX FAIL=$fail" | tee "$EV/${PREFIX}-end.txt"
python3 -c '
import re,sys
t=p=f=s=0
for line in open(sys.argv[1],encoding="utf-8",errors="replace"):
    m=re.search(r"tests=(\d+) pass=(\d+) fail=(\d+) skip=(\d+)", line)
    if m and line.startswith("chunk "):
        t+=int(m.group(1)); p+=int(m.group(2)); f+=int(m.group(3)); s+=int(m.group(4))
print(f"TOTALS tests={t} pass={p} fail={f} skip={s}")
' "$EV/${PREFIX}-summary.txt" | tee -a "$EV/${PREFIX}-summary.txt" "$EV/${PREFIX}-end.txt"
exit $fail
