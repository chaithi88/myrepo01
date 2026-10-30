#!/bin/bash
# usage: rec.sh <step> <logname|-> <command...>
# Runs a command, tees output to $E/<logname>.log, appends the command to commands.sh and a row to commands.tsv.
E=/workspace/rideguard-wt-devops-p2092f/evidence/test-runs/2026-10-30-p2-092f-refresh-rehearsal
step=$1; log=$2; shift 2
cmd="$*"
start=$(date +%FT%T%z)
echo "# [$step] $start" >> $E/commands.sh
echo "$cmd" >> $E/commands.sh
if [ "$log" = "-" ]; then bash -c "$cmd"; rc=$?; logf=-
else bash -c "$cmd" > $E/$log.log 2>&1; rc=$?; logf=$log.log; cat $E/$log.log; fi
printf '%s\t%s\t%s\t%s\t%s\n' "$start" "$step" "$rc" "$logf" "$(echo "$cmd" | tr '\t\n' '  ')" >> $E/commands.tsv
echo "[rec] exit=$rc"
exit $rc
