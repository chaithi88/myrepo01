#!/usr/bin/env python3
"""P2-093s evidence secret scan. Read-only. Prints only 10-char prefixes of tokens; never a full token or signature."""
import re,os,sys,json,base64,hmac,hashlib,subprocess,collections,datetime
root=sys.argv[1] if len(sys.argv)>1 else '.'; os.chdir(root)
DEV_KEY_FILE='services/cloud-api/src/auth/syntheticToken.ts'
key=re.search(r"INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET =\s*'([^']+)'",open(DEV_KEY_FILE).read()).group(1).encode()
ids=open('services/cloud-api/src/db/ids.ts').read()
seed=dict((u.lower(),n) for n,u in re.findall(r"(\w+)\s*[:=]\s*['\"]([0-9a-fA-F-]{36})['\"]",ids))
files=subprocess.run(['git','ls-files','evidence'],capture_output=True,text=True).stdout.split()
now=int(datetime.datetime(2026,10,25,20,30,tzinfo=datetime.timezone.utc).timestamp())
def b64d(s): return base64.urlsafe_b64decode(s+'='*(-len(s)%4))
def ts(x): return datetime.datetime.fromtimestamp(x,datetime.timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
EYJ=re.compile(r'eyJ[A-Za-z0-9_.\-]*')
print('# JWT-like strings (any eyJ…) in tracked evidence/')
per=collections.OrderedDict()
for f in files:
  try:t=open(f,errors='replace').read()
  except: continue
  for m in EYJ.finditer(t):
    s=m.group(0).rstrip('.'); segs=s.split('.')
    if len(m.group(0))<=3 and not t[m.end():m.end()+1].isalnum(): kind='literal-eyJ-pattern'
    else: kind=None
    rec=dict(prefix=s[:10]+'…',segs=[len(x) for x in m.group(0).split('.')])
    try: H=json.loads(b64d(segs[0])); rec['hdr']=H
    except Exception: rec['hdr']='undecodable/partial'
    full=len(segs)==3 and all(len(x)>=20 for x in segs)
    if full:
      P=json.loads(b64d(segs[1])); sig_ok=hmac.compare_digest(base64.urlsafe_b64encode(hmac.new(key,(segs[0]+'.'+segs[1]).encode(),hashlib.sha256).digest()).rstrip(b'=').decode(),segs[2])
      rec.update(kind='FULL-JWT',iss=P.get('iss'),aud=P.get('aud'),sub=P.get('sub'),sub_seed=seed.get(str(P.get('sub')).lower()),syn=P.get('syn'),iat=ts(P['iat']),exp=ts(P['exp']),expired=P['exp']<now,sig_verifies_with_committed_dev_key=sig_ok)
    else:
      if kind is None:
        kind='fixture-fake' if len(segs)==3 and max(len(x) for x in segs[1:])<=3 else ('literal-eyJ-pattern' if len(s)<=8 else 'TRUNCATED/REDACTED (no usable signature)')
      rec['kind']=kind
      if kind.startswith('TRUNC') and len(segs)>1 and segs[1]:
        try: rec['payload_prefix_decoded']=b64d(segs[1][:8]).decode('utf-8','replace')
        except Exception: pass
    per.setdefault(f,[]).append(rec)
for f,rs in per.items():
  print(f'{f}\t{len(rs)}'); [print('   ',json.dumps(r,default=str)) for r in rs]
print(f'TOTAL files={len(per)} occurrences={sum(len(v) for v in per.values())} full_jwts={sum(1 for v in per.values() for r in v if r["kind"]=="FULL-JWT")}')
print('\n# postgres URLs with userinfo in tracked evidence/')
URL=re.compile(r'postgres(?:ql)?://([^@\s:/]+):([^@\s]+)@([^/\s:\'"`]+)(?::(\d+))?(/[A-Za-z0-9_]*)?')
PH={'***','<pw>','<throwaway-pw>','${PW}','${PGPW}','<redacted>'}
agg=collections.Counter(); rr=collections.Counter(); flags=[]
for f in files:
  try:t=open(f,errors='replace').read()
  except: continue
  for m in URL.finditer(t):
    u,p,h,port,db=m.groups()
    if u.startswith('[^'): agg['sed-redaction-regex (not a URL)']+=1; continue
    pw='dev-default(rideguard)' if (u,p)==('rideguard','rideguard') else ('masked/placeholder' if p in PH else 'CLEARTEXT-NONDEFAULT')
    loop=h in('localhost','127.0.0.1','postgres')
    agg[(pw,'loopback' if loop else 'host='+h)]+=1
    if (u,p)==('rideguard','rideguard'): rr[(f,h,port,db)]+=1
    if pw=='CLEARTEXT-NONDEFAULT' or not loop: flags.append((f,u,pw,h,port))
for k,v in agg.most_common(): print(f'  {v}\t{k}')
print('rideguard:rideguard@ occurrences:',sum(rr.values()),'files:',len(set(k[0] for k in rr)))
for k,v in sorted(rr.items()): print(f'  {v}\t{k[0]}\t{k[1]}:{k[2]}{k[3] or ""}')
print('FLAGGED (non-loopback or non-default cleartext):'); [print('  ',x) for x in flags]

print('\n# Archives (rg does not look inside .zip): full JWTs inside tracked evidence archives')
import zipfile
ZJ=re.compile(rb'eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}')
for z in [f for f in files if f.endswith('.zip')]:
  occ=0; uniq={}
  with zipfile.ZipFile(z) as zf:
    for n in zf.namelist():
      for m in ZJ.finditer(zf.read(n)):
        occ+=1; t=m.group(0)
        if t in uniq: continue
        h,p,s=t.split(b'.'); P=json.loads(b64d(p.decode()))
        ok=hmac.compare_digest(base64.urlsafe_b64encode(hmac.new(key,h+b'.'+p,hashlib.sha256).digest()).rstrip(b'='),s)
        uniq[t]=dict(prefix=t[:10].decode()+'…',hdr=json.loads(b64d(h.decode())),iss=P.get('iss'),aud=P.get('aud'),sub=P.get('sub'),sub_seed=seed.get(str(P.get('sub')).lower(),'e2e/acceptance fixture (tests/acceptance/p2-045/harness.ts)'),syn=P.get('syn'),exp=ts(P['exp']),expired=P['exp']<now,sig_verifies_with_committed_dev_key=ok)
  print(f'{z}\toccurrences={occ}\tunique={len(uniq)}'); [print('   ',json.dumps(u)) for u in uniq.values()]
