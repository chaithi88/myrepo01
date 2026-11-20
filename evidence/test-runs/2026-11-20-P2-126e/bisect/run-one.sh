#!/usr/bin/env bash
# Targeted run-p2091 for one bisect SHA. Unique throwaway PG ROOT. Sequential :55480.
set -euo pipefail
SHA_IN="${1:?usage: run-one.sh <sha> [journeys] [label]}"
JOURNEYS="${2:-J1}"
LABEL="${3:-}"
QA=/workspace/rideguard-wt-qa-p2126e
EVID_BASE="$QA/evidence/test-runs/2026-11-20-P2-126e/bisect"
SHORT="$(git -C /workspace/rideguard rev-parse --short=12 "${SHA_IN}^{commit}")"
FULL="$(git -C /workspace/rideguard rev-parse "${SHA_IN}^{commit}")"
LABEL="${LABEL:-$SHORT}"
EVID="$EVID_BASE/$LABEL"
mkdir -p "$EVID"
# inherited PG env must not leak between steps (except NATIVE + unique ROOT)
unset RG_QA_PG_ROOT RG_QA_PG_PORT RG_QA_PG_USER RG_QA_PG_ADMIN_URL \
      RG_QA_PG_DATABASE_URL RG_QA_PG_HOST RG_QA_PG_PASSWORD RG_QA_PG_BIN \
      RG_QA_PG_DATA RG_QA_PG_DBNAME || true
export RG_QA_PG_NATIVE="${RG_QA_PG_NATIVE:-/workspace/rideguard-tools/embedded-pg-18.4/node_modules/@embedded-postgres/linux-x64/native}"
export RG_QA_PG_ROOT="/tmp/rg-qa-p2126e-bisect-${LABEL}"
START="$(TZ=America/Chicago date '+%Y-%m-%d %H:%M:%S %z')"
{
  echo "step label=$LABEL"
  echo "sha=$FULL"
  echo "short=$SHORT"
  echo "journeys=$JOURNEYS"
  echo "start_ct=$START America/Chicago (UTC-6)"
  echo "RG_QA_PG_ROOT=$RG_QA_PG_ROOT"
  echo "RG_QA_PG_NATIVE=$RG_QA_PG_NATIVE"
  echo "command: (unset inherited RG_QA_PG_* except NATIVE+ROOT); bash tests/e2e-journeys/p2-091/run-p2091.sh $FULL $JOURNEYS $EVID"
} | tee "$EVID/step-meta.txt"
# refuse demo / 55410
if ss -ltnH "sport = :55480" | grep -q .; then echo "ERROR: :55480 in use" >&2; exit 2; fi
cd "$QA"
set +e
bash tests/e2e-journeys/p2-091/run-p2091.sh "$FULL" "$JOURNEYS" "$EVID"
RC=$?
set -e
END="$(TZ=America/Chicago date '+%Y-%m-%d %H:%M:%S %z')"
# classify J1.06 / J1B.08 / J5.04 / J5R.04 / J2B.06 from SUMMARY or results
RESULT=SETUP
if [[ -f "$EVID/SUMMARY.md" || -f "$EVID/results.json" ]]; then
  python3 - "$EVID" $RC << 'PY'
import json,sys,re,pathlib
evid=pathlib.Path(sys.argv[1]); rc=int(sys.argv[2])
want=["J1.06","J1B.08","J5.04","J5R.04","J2B.06"]
rows=[]
p=evid/"results.json"
if p.exists():
    data=json.loads(p.read_text())
    steps=data if isinstance(data,list) else data.get("steps") or data.get("results") or []
    if isinstance(data,dict) and "journeys" in data:
        for j in data["journeys"]:
            for s in j.get("steps",[]):
                steps.append(s)
    for s in steps:
        sid=s.get("id") or s.get("step") or s.get("stepId")
        if sid in want:
            st=s.get("status") or s.get("result") or s.get("outcome")
            rows.append((sid,st,s.get("error") or s.get("message") or ""))
sm=evid/"SUMMARY.md"
if sm.exists():
    text=sm.read_text()
    print("SUMMARY_HEAD:")
    print("\n".join(text.splitlines()[:40]))
print("TARGET_STEPS:")
for r in rows:
    print(f"  {r[0]}: {r[1]} {r[2][:200]}")
print("run_p2091_exit",rc)
PY
fi
echo "end_ct=$END America/Chicago (UTC-6)" | tee -a "$EVID/step-meta.txt"
echo "run_p2091_exit=$RC" | tee -a "$EVID/step-meta.txt"
# leftover PG?
if ss -ltnH "sport = :55480" | grep -q .; then echo "WARNING: :55480 still listening after run" | tee -a "$EVID/step-meta.txt"; fi
exit $RC
