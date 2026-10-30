#!/bin/bash
# P2-109: prebuilds + per-package typecheck/build in the p2109 worktree; one log per step, summary in 39-build-summary.log
E=/workspace/rideguard-wt-devops-p2109/evidence/test-runs/2026-10-30-p2-109-cutover-prep; R=$E/scripts/rec.sh
S=$E/39-build-summary.log; : > $S
run(){ $R 2 "$1" "$2" >/dev/null 2>&1; rc=$?; printf '%-28s exit=%s  %s\n' "$1" "$rc" "$2" | tee -a $S; }
run 11-prebuilds "npm run build -w @rideguard/domain -w @rideguard/api-client -w @rideguard/device-adapters -w @rideguard/ui && ls -d packages/{domain,api-client,device-adapters,ui}/dist"
n=12
for p in cloud-api edge rcc teacher-web parent-web delegate-web; do
  run $n-typecheck-$p "npm run typecheck -w @rideguard/$p"; n=$((n+1))
  run $n-build-$p "npm run build -w @rideguard/$p"; n=$((n+1))
done
echo DONE >> $S
