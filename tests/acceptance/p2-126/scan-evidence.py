from pathlib import Path
import re,json,datetime,zoneinfo
E=Path('evidence/test-runs/2026-11-07-P2-126'); pw=Path('/tmp/rg-qa-p2126-pg/pw').read_text().strip()
patterns={'credential-url':re.compile(rb'(?:postgres(?:ql)?|https?)://[^\s/:]+:([^\s/@]+)@'),'jwt':re.compile(rb'eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}'),'usable-token-field':re.compile(rb'(?:opaqueToken|acceptToken|claimToken|presentationToken)["\s]*[:=]["\s]*([A-Za-z0-9_-]{24,})')}
controls={'actual-password-literal':pw.encode() in b'prefix'+pw.encode()+b'suffix','credential-url':bool(patterns['credential-url'].search(b'postgresql://synthetic:positivecontrol@127.0.0.1/db')),'jwt':bool(patterns['jwt'].search(b'eyJabcdefghijklmnop.abcdefghijklmnop.abcdefghijklmnop')),'usable-token-field':bool(patterns['usable-token-field'].search(b'opaqueToken: abcdefghijklmnopqrstuvwxyz012345'))}
assert all(controls.values())
hits=[];reviewed=[];files=list(E.rglob('*'))+list(Path('tests/acceptance/p2-126').glob('*'))
for p in files:
 if not p.is_file():continue
 data=p.read_bytes()
 if pw.encode() in data:hits.append({'path':str(p),'type':'actual-password-literal'})
 for kind,pattern in patterns.items():
  for m in pattern.finditer(data):
   if p.name=='scan-evidence.py' and kind in ['jwt','usable-token-field']:
    reviewed.append({'path':str(p),'type':kind,'reason':'deliberate nonfunctional positive-control literal in scanner source'});continue
   if p.name=='run.py' and kind=='credential-url' and m.group(1)==b'{pw}':
    reviewed.append({'path':str(p),'type':kind,'reason':'source f-string placeholder, not a credential value'});continue
   if kind=='credential-url' and any(s in m.group(1).lower() for s in [b'redact',b'mask',b'***',b'password',b'positivecontrol']):continue
   hits.append({'path':str(p),'type':kind,'offset':m.start()})
report={'at_CT':datetime.datetime.now(zoneinfo.ZoneInfo('America/Chicago')).isoformat(),'beforeTeardown':True,'filesScanned':sum(p.is_file() for p in files),'positiveControls':controls,'hits':hits,'reviewedFalsePositives':reviewed,'limitations':'Pattern and literal scan; not a proof against every possible encoding. Nonsecret synthetic IDs/token hashes retained, usable token values excluded by capture sanitizers.'}
(E/'SECRET-SCAN.json').write_text(json.dumps(report,indent=2));print(json.dumps(report,indent=2));assert not hits
