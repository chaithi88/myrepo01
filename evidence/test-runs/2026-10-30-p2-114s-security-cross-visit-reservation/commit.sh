#!/bin/bash
# P2-114s milestone commit: secret-scan -> force-add evidence dir (+handoff if present) -> commit as RG Security -> tracked==disk.
E=$(dirname $(readlink -f $0)); cd /workspace/rideguard-wt-security-p2114s
bash $E/secret-scan.sh >> $E/secret-scan.log 2>&1 || { echo "SECRET HIT - abort"; tail -5 $E/secret-scan.log; exit 1; }
git add -f evidence/test-runs/2026-10-30-p2-114s-security-cross-visit-reservation
[ -f evidence/handoffs/TASK-P2-114s-security-cross-visit-reservation.md ] && git add -f evidence/handoffs/TASK-P2-114s-security-cross-visit-reservation.md
GIT_AUTHOR_NAME='RG Security' GIT_AUTHOR_EMAIL='rg-security@localhost' GIT_COMMITTER_NAME='RG Security' GIT_COMMITTER_EMAIL='rg-security@localhost' git commit -q -m "$1" && git log --oneline -1
t=$(git ls-files evidence/test-runs/2026-10-30-p2-114s-security-cross-visit-reservation | wc -l); d=$(find $E -type f | wc -l); echo "tracked=$t disk=$d $([ $t = $d ] && echo MATCH || echo MISMATCH)"
git status --porcelain | head -5
