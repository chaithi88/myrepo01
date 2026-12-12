cd /workspace/rideguard-wt-backend-P2-131c3
PW=$(sed -nE 's#.*postgresql://[^:]+:([^@]+)@.*#\1#p' /tmp/pg-p2131c3-backend/env | head -1)
T="evidence/test-runs/2026-12-12-P2-131c3-backend evidence/handoffs/TASK-P2-131c3-backend.md services/cloud-api/test/p2-131c3-nf33-nf30-nf31.test.ts services/cloud-api/src/services"
a=$(grep -rIlF -- "$PW" $T 2>/dev/null | wc -l)
b=$(grep -rIEl 'postgres(ql)?://[A-Za-z0-9_.-]+:[A-Za-z0-9_.~%!-]+@' $T 2>/dev/null | wc -l)
c=$(grep -rIEil '(api[_-]?key|secret|token|passw(or)?d)[\"'"'"' ]*[:=][\"'"'"' ]*[A-Za-z0-9/+]{16,}' evidence/test-runs/2026-12-12-P2-131c3-backend evidence/handoffs/TASK-P2-131c3-backend.md 2>/dev/null | wc -l)
d=$(grep -rIEl -- '-----BEGIN [A-Z ]*PRIVATE KEY' $T 2>/dev/null | wc -l)
{ echo "credential scan $(date '+%F %T %Z')"; echo "targets: $T"; echo "literal throwaway pg password: $a files"; echo "postgres URL with unmasked password: $b files"; echo "generic key/secret/token/password assignment: $c files"; echo "private key blocks: $d files"; echo "TOTAL HITS: $((a+b+c+d))"; } | tee /workspace/rideguard-wt-backend-P2-131c3/evidence/test-runs/2026-12-12-P2-131c3-backend/logs/credential-scan.txt
grep -n "121 pass 110" /workspace/rideguard-wt-backend-P2-131c3/evidence/test-runs/2026-12-12-P2-131c3-backend/SUMMARY.txt