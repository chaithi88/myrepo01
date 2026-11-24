#!/usr/bin/env python3
"""P2-125s7 R-RAW-2 static complement to pin-coverage.mts: for every insertRawAuditEvent / insertRawOutboxEvent call in services/cloud-api/src,
extract action/eventType and the top-level keys of literal beforeState/afterState/payload objects; compare with RAW_AUDIT_EMITTER_ALLOWED_KEYS
(read from rawAudit.ts via tsx, passed in as JSON on stdin). Non-literal values are reported as NONLITERAL for manual review. usage: pin-static.py <src-dir> < pin.json"""
import json, os, re, sys
src = sys.argv[1]; PIN = json.load(sys.stdin)
def balanced(s, i, o='(', c=')'):
    d = 0; j = i; q = None
    while j < len(s):
        ch = s[j]
        if q:
            if ch == '\\': j += 2; continue
            if ch == q: q = None
        elif ch in '\'"`': q = ch
        elif ch == o: d += 1
        elif ch == c:
            d -= 1
            if d == 0: return j
        j += 1
    return -1
def topkeys(obj):
    inner = obj[1:-1]; keys = []; d = 0; tok = ''; q = None; i = 0
    parts = []; cur = ''
    while i < len(inner):
        ch = inner[i]
        if q:
            cur += ch
            if ch == '\\': cur += inner[i+1]; i += 2; continue
            if ch == q: q = None
        elif ch in '\'"`': q = ch; cur += ch
        elif ch in '([{': d += 1; cur += ch
        elif ch in ')]}': d -= 1; cur += ch
        elif ch == ',' and d == 0: parts.append(cur); cur = ''
        else: cur += ch
        i += 1
    parts.append(cur)
    for p in parts:
        p = p.strip()
        if not p: continue
        if p.startswith('...'): keys.append('SPREAD:' + p[3:].strip()[:40]); continue
        m = re.match(r"^['\"]?([A-Za-z_$][\w$]*)['\"]?\s*(:|$)", p)
        keys.append(m.group(1) if m else 'UNPARSED:' + p[:30])
    return keys
viol = 0; rows = []
for dp, _, fs in os.walk(src):
    for f in fs:
        if not f.endswith('.ts'): continue
        p = os.path.join(dp, f); t = open(p).read(); rel = os.path.relpath(p, src)
        for m in re.finditer(r'(?<!function )\b(insertRawAuditEvent|insertRawOutboxEvent)\s*\(\s*db\s*,', t):
            end = balanced(t, t.index('(', m.start())); call = t[m.start():end+1]; line = t[:m.start()].count('\n') + 1
            am = re.search(r"\b(action|eventType)\s*:\s*([^,\n]+)", call); act = am.group(2).strip() if am else '?'
            al = re.match(r"^['\"]([^'\"]+)['\"]$", act); actions = [al.group(1)] if al else []
            if not al:  # variable action: resolve a literal union in the enclosing function signature if any
                actions = sorted(set(re.findall(r"'([a-z_.\-]+)'", t[max(0, m.start()-1500):m.start()])) & {k.rsplit('.', 1)[0] for k in PIN})
            for col, keyname in (('before_state', 'beforeState'), ('after_state', 'afterState'), ('payload', 'payload')):
                km = re.search(r"\b%s\s*:\s*" % keyname, call)
                if not km: continue
                v = call[km.end():]
                if v.startswith('{'):
                    obj = v[:balanced(v, 0, '{', '}')+1]; keys = topkeys(obj); kind = 'LITERAL'
                else:
                    keys = []; kind = 'NONLITERAL:' + re.split(r',\s*\n', v)[0].strip()[:70]
                for a in actions or [act]:
                    pin = PIN.get(f'{a}.{col}')
                    extra = [k for k in keys if pin is not None and not k.startswith(('SPREAD:', 'UNPARSED:')) and k not in pin]
                    flag = 'NOPIN' if pin is None else ('VIOLATION' if extra else ('CHECK' if any(k.startswith(('SPREAD:', 'UNPARSED:')) for k in keys) or kind != 'LITERAL' else 'OK'))
                    if flag == 'VIOLATION': viol += 1
                    rows.append(f"{flag} {rel}:{line} {a}.{col} {kind} keys={keys}" + (f" UNPINNED={extra}" if extra else ''))
print(f"# static raw emitter call sites: {len(set(r.split()[1] for r in rows))} ; key rows={len(rows)} ; violations={viol}")
print('\n'.join(sorted(rows)))
sys.exit(1 if viol else 0)
