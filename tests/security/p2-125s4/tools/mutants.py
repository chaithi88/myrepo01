#!/usr/bin/env python3
"""P2-125s4 item 4: oracle strength. Runs NEW (23f16cb2) and OLD (86c7b76f) versions of the two edited invitation oracles
(+ Backend's audit-coverage test) against mutants of guardianService.ts in a scratch worktree (never a product branch).
Usage: mutants.py <mutant-worktree> <out-dir>"""
import subprocess, sys, re, os, datetime
MW, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True)
GS = 'services/cloud-api/src/services/guardianService.ts'
TESTS = ['invitation-decide-atomic-p2-107', 'invitation-expiry-p2-104']
def sh(c, **k): return subprocess.run(c, shell=True, cwd=MW, capture_output=True, text=True, **k)
def restore(): sh(f'git checkout -- {GS} services/cloud-api/test')
def edit(fn):
    p = os.path.join(MW, GS); s = open(p).read(); s2 = fn(s); assert s2 != s, 'mutation did not apply'; open(p, 'w').write(s2)
ANCHOR = "      if (upd.changes !== 1) continue;\n      await insertSuccessAuditEvent(db, {"
MUT = {
 'M0-none': None,
 'M1-no-expiry-audit': lambda s: s.replace(ANCHOR, "      if (upd.changes !== 1) continue;\n      if (Date.now() < 0) await insertSuccessAuditEvent(db, {"),
 'M2-duplicate-expiry-audit': lambda s: s.replace(ANCHOR, "      if (upd.changes !== 1) continue;\n      for (let m2 = 0; m2 < 2; m2++) await insertSuccessAuditEvent(db, {"),
 'M3-extra-non-expiry-audit-per-sweep': lambda s: s.replace("        recordedAt: now,\n      });\n    }\n  });\n}", "        recordedAt: now,\n      });\n    }\n    await insertSuccessAuditEvent(db, { tenantId: 'm3', schoolId, actorId: 'm3', action: 'guardian_invitation.mutant_swept', entityType: 'school', entityId: schoolId, reason: null, stateVersion: 0, beforeState: null, afterState: null });\n  });\n}", 1),
 'M4-no-rowcount-gate': lambda s: s.replace(ANCHOR, "      await insertSuccessAuditEvent(db, {"),
 'M5-old-guardianService-86c7b76f': 'OLD',
}
def run_tests(label, versions):
    res = {}
    for v in versions:
        for t in TESTS + (['audit-coverage-p2-123j'] if v == 'new' else []):
            if v == 'old': sh(f'git show 86c7b76f:services/cloud-api/test/{t}.test.ts > services/cloud-api/test/{t}.test.ts')
            r = sh(f'cd services/cloud-api && timeout 600 node --import tsx --test test/{t}.test.ts')
            o = r.stdout + r.stderr; open(os.path.join(OUT, f'{label}--{v}--{t}.log'), 'w').write(o)
            p = re.search(r'ℹ pass (\d+)', o); f = re.search(r'ℹ fail (\d+)', o)
            fails = sorted(set(m.strip() for m in re.findall(r'^\s*✖ (.+?) \(\d', o, re.M)))[:6]
            res[f'{v}:{t}'] = f"pass={p.group(1) if p else '?'} fail={f.group(1) if f else '?'}" + (f" first-fails={fails}" if f and f.group(1) != '0' else '')
            if v == 'old': sh(f'git checkout -- services/cloud-api/test/{t}.test.ts')
    return res
summary = []
for name, m in MUT.items():
    restore()
    if m == 'OLD': sh(f'git show 86c7b76f:{GS} > {GS}')
    elif m: edit(m)
    diff = sh(f'git diff --stat -- {GS}').stdout.strip().splitlines()
    res = run_tests(name, ['new', 'old'])
    line = f"[{datetime.datetime.now().strftime('%F %T')} CST] {name} ({diff[-1] if diff else 'no diff'})\n" + '\n'.join(f'   {k}: {v}' for k, v in res.items())
    print(line, flush=True); summary.append(line)
restore()
open(os.path.join(OUT, 'MUTANTS-SUMMARY.txt'), 'w').write('\n'.join(summary) + '\n')
