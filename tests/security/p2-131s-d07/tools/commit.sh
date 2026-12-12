#!/usr/bin/env bash
# usage: commit.sh "<message>"  - secret-scan new logs, force-add (root .gitignore ignores *.log), compare tracked vs disk log count, commit as RG Security. Never runs git config.
set -euo pipefail; cd /workspace/rideguard-wt-security-p131s-d07
E=evidence/test-runs/2026-12-12-p2-131s-security-recheck-7908990b
if grep -rEIl "postgresql://[^*:]+:[^*@]+@|PGPASSWORD=[A-Za-z0-9]|BEGIN (RSA|PRIVATE)|rgsec:[A-Za-z0-9]{8,}" $E 2>/dev/null; then echo "SECRET-SCAN HIT"; exit 9; fi
git add -f $E tests/security docs/security evidence 2>/dev/null || true
disk=$(find $E -name '*.log' | wc -l); trk=$(git ls-files $E | grep -c '\.log$' || true); staged=$(git diff --cached --name-only -- $E | grep -c '\.log$' || true)
echo "logs on disk=$disk tracked=$trk (staged now=$staged)"; [ "$disk" = "$trk" ] || { echo "TRACKED != DISK"; git status --short | head; }
GIT_AUTHOR_NAME='RG Security' GIT_AUTHOR_EMAIL='rg-security@localhost' GIT_COMMITTER_NAME='RG Security' GIT_COMMITTER_EMAIL='rg-security@localhost' git commit -q -m "$1" && git log --oneline -1
