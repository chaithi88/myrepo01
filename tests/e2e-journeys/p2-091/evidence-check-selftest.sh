#!/usr/bin/env bash
# TASK-P2-108d (QA): prove the evidence-check.sh token patterns FAIL on unredacted synthetic fixtures and PASS once
# lib/redact.ts has rewritten them. Fixture values are synthetic (QAFIXTURE...) and live only in a mktemp dir outside
# the repo evidence; they are never printed (the scan prints pattern names, counts and file names only).
set -uo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
T=$(mktemp -d /tmp/p2108d-evcheck-XXXX); mkdir -p "$T/fx"
# init a throwaway git repo so evidence-check.sh can resolve a toplevel for the fixture dir
git -C "$T" init -q
F="$T/fx"
cat > "$F/api-log.txt" <<'X'
{"level":30,"req":{"method":"GET","url":"/v1/claims/claim_QAFIXTUREqafixtureQAFIXTURE0001"},"msg":"request completed"}
{"level":30,"req":{"method":"POST","url":"/v1/claims/claim_QAFIXTUREqafixtureQAFIXTURE0001/approve-access"}}
GET /d/claim_QAFIXTUREqafixtureQAFIXTURE0001 200 in 12ms
X
cat > "$F/http-bodies.jsonl" <<'X'
{"path":"/v1/invitations","response":{"invitationId":"x","acceptToken":"inv_QAFIXTUREqafixtureQAFIXTURE0002"}}
{"path":"/v1/delegations","response":{"delegationId":"y","claimToken":"claim_QAFIXTUREqafixtureQAFIXTURE0003"}}
X
printf 'debug acceptToken=inv_QAFIXTUREqafixtureQAFIXTURE0004 claimToken: claim_QAFIXTUREqafixtureQAFIXTURE0005\n' > "$F/dev-server.txt"
printf 'raw token seen: inv_QAFIXTUREqafixtureQAFIXTURE0006\n' > "$F/raw.txt"
echo "== 1) scan of UNREDACTED fixtures (must FAIL, exit 1)"
(cd "$T" && bash "$OLDPWD/tests/e2e-journeys/p2-091/evidence-check.sh" scan "$F"); r1=$?
echo "exit=$r1"
echo "== 2) redact-evidence.ts on the fixtures"
node --import tsx tests/e2e-journeys/p2-091/redact-evidence.ts "$F"
echo "redacted shapes (value positions only):"; grep -ohE '/v1/claims/[^/" ]*|/d/[^ ]*|"?(acceptToken|claimToken)"?[:= ]+"?[^", }]*|(inv|claim)_[^ ",/]*' "$F"/* | sort | uniq -c
echo "== 3) scan of REDACTED fixtures (must PASS, exit 0)"
(cd "$T" && bash "$OLDPWD/tests/e2e-journeys/p2-091/evidence-check.sh" scan "$F"); r2=$?
echo "exit=$r2"
rm -rf "$T"
[ $r1 = 1 ] && [ $r2 = 0 ] && { echo "SELFTEST PASSED (unredacted fails, redacted passes)"; exit 0; } || { echo "SELFTEST FAILED r1=$r1 r2=$r2"; exit 1; }
