import json,sys,statistics as st
for f in sys.argv[1:]:
    rt=[]
    for l in open(f,errors='ignore'):
        try: j=json.loads(l)
        except: continue
        if 'responseTime' in j: rt.append((j['responseTime'],j.get('req',{}).get('url','') if isinstance(j.get('req'),dict) else ''))
    if not rt: print(f,'no data'); continue
    v=sorted(x for x,_ in rt); q=lambda p:v[min(len(v)-1,int(p*len(v)))]
    print(f"{f.split('/')[-1]}: n={len(v)} p50={q(.5):.0f}ms p95={q(.95):.0f}ms max={v[-1]:.0f}ms >1s={sum(x>1000 for x in v)}")
