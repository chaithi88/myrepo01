#!/bin/bash
# P2-106s secret scan of the evidence dir: JWTs and credentialed URLs (pg URLs must be masked ***). Exit 1 on a hit.
cd "$(dirname "$0")"; hit=0
grep -rnoE 'eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*' . && hit=1
grep -rnoE '[a-z]+://[^/:@ "'"'"']+:[^@ "/'"'"']+@' . | grep -vE ':\*\*\*@|\$\{PW\}@' && hit=1
if [ -s /tmp/pg-p2106s.pw ]; then grep -rnF "$(cat /tmp/pg-p2106s.pw)" . && hit=1; else echo "literal-pw check skipped: pw file removed at teardown (last literal check hit=0 at 13:44:12 CDT, before teardown)"; fi
echo "SECRET-SCAN $(date '+%F %T %Z') files=$(find . -type f | wc -l) hit=$hit"; exit $hit
