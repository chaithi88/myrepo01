cd /workspace/rideguard-wt-backend-P2-131c5
PW=$(sed -nE 's#.*postgresql://[^:]+:([^@]+)@.*#\1#p' /tmp/pg-p2131c5-backend/env | head -1)
T="evidence/test-runs/2026-12-12-P2-131c5-backend evidence/handoffs/TASK-P2-131c5-backend.md services/cloud-api/test/p2-131c5-confirm-physical-terminal.test.ts services/cloud-api/src/services/dismissalService.ts"
a=$(grep -rIlF -- "$PW" $T 2>/dev/null | wc -l)
b=$(grep -rIEl 'postgres(ql)?://[A-Za-z0-9_.-]+:[A-Za-z0-9_.~%!-]+@' $T 2>/dev/null | wc -l)
c=$(grep -rIEil '(api[_-]?key|secret|token|passw(or)?d)[\"'"'"' ]*[:=][\"'"'"' ]*[A-Za-z0-9/+]{16,}' evidence/test-runs/2026-12-12-P2-131c5-backend evidence/handoffs/TASK-P2-131c5-backend.md 2>/dev/null | wc -l)
d=$(grep -rIEl -- '-----BEGIN [A-Z ]*PRIVATE KEY' $T 2>/dev/null | wc -l)
{ echo "credential scan $(date '+%F %T %Z')"; echo "targets: $T"; echo "literal throwaway pg password: $a files"; echo "postgres URL with literal password: $b files"; echo "generic key/secret/token/password assignment: $c files"; echo "private key blocks: $d files"; echo "TOTAL HITS: $((a+b+c+d))"; } | tee /workspace/rideguard-wt-backend-P2-131c5/evidence/test-runs/2026-12-12-P2-131c5-backend/logs/credential-scan.txt