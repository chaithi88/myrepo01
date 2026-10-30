#!/usr/bin/env python3
"""P2-108s token triage: reproduce QA evidence-check.sh scan patterns (P2-108d, tests/e2e-journeys/p2-091/evidence-check.sh)
over evidence/handoffs and list each hit as file:line with a MASKED value (first 6 chars + length + sha256[:12]).
Never prints full token values. Context is printed with the match replaced by <HIT>.
Usage: python3 triage-hits.py <repo-root>"""
import re, sys, os, hashlib, json
root = sys.argv[1] if len(sys.argv) > 1 else '.'
# Same patterns as evidence-check.sh (grep -E -i -o, -a); throwaway-pg-password/hmac-secret env patterns not active (no file/env set).
P = {
 'accept-or-claim-token-value': r'"?(acceptToken|claimToken)"?[ \t\n\r\f\v]*[:=][ \t\n\r\f\v]*"?[A-Za-z0-9_-]{12,}',
 'bearer': r'Bearer [A-Za-z0-9._~+/-]{12,}',
 'claim-or-opaque-token-value': r'"(claimToken|opaqueToken|token)"[ \t]*:[ \t]*"[^"…]{13,}"',
 'claims-url-token': r'/v1/claims/[A-Za-z0-9_%-]{12,}',
 'conn-with-password': r'[a-z][a-z0-9+]*://[^:/@\s"]+:[^*@\s"/]+@',
 'delegate-pass-url-token': r'/d/claim_[A-Za-z0-9_-]{6,}',
 'jwt': r'eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}',
 'password-assign': r'(password|passwd|pwd)["\']?[ \t]*[=:][ \t]*["\']?[^*\s"\',}]{3,}',
 'presentation-token': r'pres_[A-Za-z0-9_-]{12,}',
 'raw-claim-or-invite-token': r'(^|[^A-Za-z0-9])(claim|inv)_[A-Za-z0-9_-]{16,}',
}
def mask(s): return f'{s[:6]}…(len={len(s)},sha256:{hashlib.sha256(s.encode()).hexdigest()[:12]})'
d = os.path.join(root, 'evidence/handoffs'); n = 0; out = []
for f in sorted(os.listdir(d)):
    p = os.path.join(d, f)
    if not os.path.isfile(p): continue
    for i, line in enumerate(open(p, encoding='utf-8', errors='replace'), 1):
        for k, rx in sorted(P.items()):
            for m in re.finditer(rx, line, re.I):
                n += 1; v = m.group(0)
                ctx = (line[max(0, m.start()-50):m.start()] + '<HIT>' + line[m.end():m.end()+50]).strip()
                rec = {'n': n, 'loc': f'evidence/handoffs/{f}:{i}', 'pattern': k, 'masked': mask(v), 'ctx': ctx}
                if k == 'conn-with-password':
                    mm = re.match(r'([a-z0-9+]*)://([^:]+):(.+)@', v, re.I)
                    rec['user'] = mm.group(2); rec['pw_masked'] = mask(mm.group(3)); rec['pw_is_rideguard'] = mm.group(3) == 'rideguard'
                    rec['host_after'] = line[m.end():m.end()+20].split('/')[0]
                out.append(rec)
for r in out: print(json.dumps(r, ensure_ascii=False))
print(f'TOTAL={n}')
