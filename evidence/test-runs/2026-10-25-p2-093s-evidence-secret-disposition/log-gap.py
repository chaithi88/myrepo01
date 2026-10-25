import re,os,subprocess,collections
os.chdir('/workspace/rideguard-wt-security-p2093s')
tracked=set(subprocess.run(['git','ls-files','evidence'],capture_output=True,text=True).stdout.split())
dirs=sorted(set(os.path.dirname(p) for p in tracked if p.startswith('evidence/test-runs/')))
# group by top-level run dir
top=sorted(set('/'.join(p.split('/')[:3]) for p in tracked if p.startswith('evidence/test-runs/')))
rows=[]
for d in top:
  docs=[p for p in tracked if p.startswith(d+'/') and re.search(r'(README|SUMMARY|COMMANDS|NOTES|INDEX|PLAN|MANIFEST)[^/]*\.(md|txt)$',p,re.I)]
  logs_tracked=[p for p in tracked if p.startswith(d+'/') and p.endswith('.log')]
  refs=set()
  for doc in docs:
    t=open(doc,errors='replace').read()
    for m in re.finditer(r'([A-Za-z0-9_./*-]*\{[^}\s]+\}[A-Za-z0-9_./-]*\.log|[A-Za-z0-9_./*-]+\.log)\b',t):
      r=m.group(1)
      if '*' in r: continue
      mm=re.match(r'(.*)\{([^}]+)\}(.*)$',r)
      for x in ([mm.group(1)+a+mm.group(3) for a in mm.group(2).split(',')] if mm else [r]): refs.add((doc,x))
  missing=set()
  for doc,r in refs:
    base=os.path.basename(r)
    cands=[p for p in tracked if p.startswith(d+'/') and p.endswith('/'+base)]
    if not cands: missing.add(base)
  rows.append((d,len(docs),len(set(r for _,r in refs)),len(logs_tracked),sorted(missing)))
for d,nd,nr,nt,miss in rows:
  if nr or nt: print(f"{d}\tdocs={nd}\treferenced={nr}\ttracked_logs={nt}\tmissing={len(miss)}\t{','.join(miss[:6])}{'…' if len(miss)>6 else ''}")
