#!/usr/bin/env bash
# P2-125s6 usage: commit.sh "<message>" -- secret-scan, force-add (root .gitignore ignores *.log), verify tracked==disk, refuse product diff, commit as RG Security (env vars only, never git config)
set -uo pipefail
W=/workspace/rideguard-wt-security-p2125s6; cd $W
EVD=evidence/test-runs/2026-11-23-p2-125s6-security-p2123l-recheck; HO=evidence/handoffs/TASK-P2-125s6-security-p2123l-recheck.md
PW=$(cat /tmp/pg-p2125s6/pw 2>/dev/null || echo __nopw__)
if [ "$PW" != __nopw__ ] && grep -rIl -F -e "$PW" $EVD tests/security/p2-125s6 docs/security $HO 2>/dev/null; then echo "SECRET LEAK: pg password in files above"; exit 5; fi
if grep -rIEn --exclude-dir=tools 'postgresql://[^:@/ ]+:[^*@$ ][^@ ]*@' $EVD tests/security/p2-125s6 docs/security 2>/dev/null | head -3 | grep .; then echo "SECRET LEAK: unmasked url"; exit 5; fi
if grep -rIEin "(password|pwfile)[=: ]+[A-Za-z0-9]{12,}" $EVD 2>/dev/null | head -3 | grep .; then echo "SECRET LEAK: password pattern"; exit 5; fi
for p in $EVD tests/security/p2-125s6 docs/security/P2-125s6-* $HO; do [ -e $p ] && git add -f $p; done
BADP=$(git diff --cached --name-only | grep -vE '^(evidence/|tests/security/|docs/security/)' || true); [ -z "$BADP" ] || { echo "REFUSED: staged outside evidence/tests/security/docs/security: $BADP"; exit 7; }
D=$(find $EVD -type f | wc -l); T=$(git ls-files $EVD | wc -l); TL=$(git ls-files $EVD | grep -c '\.log$'); DL=$(find $EVD -type f -name '*.log' | wc -l); echo "evidence disk=$D tracked=$T logs disk=$DL tracked=$TL"; [ "$D" = "$T" ] || { echo "MISMATCH"; exit 6; }
GIT_AUTHOR_NAME='RG Security' GIT_AUTHOR_EMAIL='rg-security@localhost' GIT_COMMITTER_NAME='RG Security' GIT_COMMITTER_EMAIL='rg-security@localhost' git commit -q -m "$1" && git log --oneline -1
