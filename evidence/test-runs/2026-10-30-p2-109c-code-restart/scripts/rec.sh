#!/bin/bash
# usage: rec.sh <step> <logname|-> <command...>  (tees to $E/<log>.log, appends commands.sh / commands.tsv)
E=/workspace/rideguard-wt-devops-p2109c/evidence/test-runs/2026-10-30-p2-109c-code-restart
step=$1; log=$2; shift 2
cmd="$*"; start=$(date +%FT%T%z)
echo "# [$step] $start" >> $E/commands.sh; echo "$cmd" >> $E/commands.sh
cd /workspace/rideguard-wt-devops-p2109c-serve
if [ "$log" = "-" ]; then bash -c "$cmd"; rc=$?; logf=-
else bash -c "$cmd" > $E/$log.log 2>&1; rc=$?; logf=$log.log; tail -c 6000 $E/$log.log; fi
printf '%s\t%s\t%s\t%s\t%s\n' "$start" "$step" "$rc" "$logf" "$(echo "$cmd" | tr '\t\n' '  ')" >> $E/commands.tsv
echo "[rec] exit=$rc"; exit $rc
