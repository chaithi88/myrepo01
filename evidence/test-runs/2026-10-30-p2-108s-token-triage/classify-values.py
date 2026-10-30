#!/usr/bin/env python3
"""P2-108s: per-hit value classification helper. For each token value (match with key/prefix stripped) prints only
first 6 chars + length + sha256[:12], a character-shape summary, whether it contains placeholder words, and where else
in the repo (non-evidence product/seed/test source at 7129761) the exact value occurs. Never prints the full value."""
import re, sys, os, hashlib, subprocess
root = sys.argv[1]
H = [('TASK-P2-001.md',46,r'Bearer ([A-Za-z0-9._~+/-]{12,})'),('TASK-P2-005.md',56,r'Bearer ([A-Za-z0-9._~+/-]{12,})'),
     ('TASK-P2-005.md',59,r'Bearer ([A-Za-z0-9._~+/-]{12,})'),('TASK-P2-005.md',62,r'"opaqueToken"\s*:\s*"([^"]+)"'),
     ('TASK-P2-010.md',54,r'/v1/claims/([A-Za-z0-9_%-]{12,})'),('TASK-P2-015.md',45,r'Bearer ([A-Za-z0-9._~+/-]{12,})'),
     ('TASK-P2-020a.md',67,r'/v1/claims/([A-Za-z0-9_%-]{12,})'),('TASK-P2-097.md',617,r'((?:claim|inv)_[A-Za-z0-9_-]{16,})'),
     ('TASK-P2-093s-evidence-secret-disposition.md',58,r'PASSWORD[=:]\s*([^*\s"\',}`]+)'),
     ('TASK-P2-093s-evidence-secret-disposition.md',84,r'PASSWORD[=:]\s*([^*\s"\',}`]+)'),
     ('TASK-P2-093s-evidence-secret-disposition.md',84,r'password[=:]\s*["\']?([^*\s"\',}`]+)')]
WORDS = re.compile(r'synth|demo|test|example|placeholder|dummy|fake|seed|dev|local|redact|xxx|parent|staff|admin|jordan|delegate|guardian|rideguard', re.I)
for f, ln, rx in H:
    line = open(os.path.join(root, 'evidence/handoffs', f), encoding='utf-8').read().split('\n')[ln-1]
    for m in re.finditer(rx, line, re.I if 'password' in rx else 0):
        v = m.group(1); h = hashlib.sha256(v.encode()).hexdigest()[:12]
        words = sorted(set(w.lower() for w in WORDS.findall(v)))
        shape = 'hex' if re.fullmatch(r'[0-9a-f]+', v) else ('b64url' if re.fullmatch(r'[A-Za-z0-9_-]+', v) else 'mixed')
        hyph = v.count('-') + v.count('_')
        r = subprocess.run(['git','-C',root,'grep','-lF',v,'7129761','--',':!evidence'], capture_output=True, text=True).stdout.split()
        r = [x.split(':',1)[1] for x in r][:6]
        print(f'{f}:{ln}  value={v[:6]}…len={len(v)} sha={h} shape={shape} sep={hyph} words={words} jwt={v.startswith("eyJ")} in_source={r}')
