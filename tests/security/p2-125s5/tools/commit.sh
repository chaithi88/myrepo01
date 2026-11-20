#!/usr/bin/env bash
# usage: commit.sh "<message>"  -- secret-scan, force-add (root .gitignore ignores *.log), verify tracked==disk, commit as RG Security (no git config)
set -uo pipefail
W=/workspace/rideguard-wt-security-p2125s5; cd $W
EVD=evidence/test-runs/2026-11-20-p2-125s5-security-p2123k-a-recheck
PW=$(cat /tmp/pg-p2125s5-r/pw 2>/dev/null || echo __nopw__)
if [ "$PW" != __nopw__ ] && grep -rIl -e "$PW" $EVD tests/security/p2-125s3 tests/security/p2-125s4 tests/security/p2-125s5 docs/security evidence/handoffs/TASK-P2-125s5-security-p2123k-a-recheck.md 2>/dev/null; then echo "SECRET LEAK: pg password in files above"; exit 5; fi
if grep -rIEn 'postgresql://[^:@/ ]+:[^*@ ][^@ ]*@' $EVD 2>/dev/null | head -3 | grep .; then echo "SECRET LEAK: unmasked url"; exit 5; fi
[ "$PW" = __nopw__ ] && echo "pg torn down: exact-password scan n/a (scanned before teardown); url/password-pattern scan only" && if grep -rIEin "(password|pwfile)[=: ]+[A-Za-z0-9]{12,}" $EVD 2>/dev/null | head -3 | grep .; then echo "SECRET LEAK: password pattern"; exit 5; fi
for p in $EVD tests/security/p2-125s3 tests/security/p2-125s4 tests/security/p2-125s5 docs/security/P2-125s5-* evidence/handoffs/TASK-P2-125s5-security-p2123k-a-recheck.md; do [ -e $p ] && git add -f $p; done
D=$(find $EVD -type f | wc -l); T=$(git ls-files $EVD | wc -l); echo "evidence disk=$D tracked=$T"; [ "$D" = "$T" ] || { echo "MISMATCH"; git status --short | head; }
GIT_AUTHOR_NAME='RG Security' GIT_AUTHOR_EMAIL='rg-security@localhost' GIT_COMMITTER_NAME='RG Security' GIT_COMMITTER_EMAIL='rg-security@localhost' git commit -q -m "$1" && git log --oneline -1
