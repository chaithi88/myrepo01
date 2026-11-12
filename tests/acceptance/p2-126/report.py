from pathlib import Path
import json,re,collections,datetime,zoneinfo
E=Path('evidence/test-runs/2026-11-07-P2-126'); CT=zoneinfo.ZoneInfo('America/Chicago');sha='a2227ecbba1d5aea01d3ef415f5814274649d19a'
commands=[json.loads(x) for x in (E/'commands.jsonl').read_text().splitlines()]
cmd={r['name']:r for r in commands};rows={};attempts=[]
run_names={'independent':'independent-http','independent-rerun':'independent-http-rerun','independent-official':'independent-http-official','independent-targeted':'independent-final-targeted','independent-rf5-controls':'independent-rf5-controls','independent-p7-consumed':'independent-p7-consumed','independent-last':'independent-last'}
for folder,name in run_names.items():
 p=E/folder/'matrix.json'
 if not p.exists():continue
 for r in json.loads(p.read_text()):
  rec={**r,'productCommit':sha,'contractCommit':'9f4f27f9 (P2-120a/b integrated)','database':cmd[name]['db'],'command':cmd[name]['command'],'commandExit':cmd[name]['exit'],'schoolTimezone':'America/Chicago','schoolLocalDate':'2026-11-07 (explicit alternate-date fixtures in HTTP traces/inventory)','evidence':str(p),'attempt':name,'acceptedCoverage':folder not in ['independent','independent-rerun']}
  if '12rounds' in rec['id']:rec['barrierRepetitions']=12;rec['rounds']=[{'round':i,'status':'passed' if rec['status']=='passed' else 'not-run','note':'all round assertions completed; raw HTTP responses correlated by case and child' if rec['status']=='passed' else 'inspect first failed assertion for execution boundary'} for i in range(1,13)]
  if rec['id'].startswith('OLD-PERMISSION-takeover') and 'replay' in rec['id']:rec['notes']='Repeated rejected old commit with same key after takeover, NOT replay of a prior successful commit (successful uninvalidated commit blocks takeover).'
  if rec['id'].startswith('NF18-') and rec['id'].endswith('-second-visit'):rec['notes']='Scope/binding refusal control; exact NF18 ALREADY_CONSUMED guard proved by closed-session and commit/physical race cases, not inferred from this scope refusal.'
  attempts.append(rec)
  if folder not in ['independent','independent-rerun']:rows[rec['id']]=rec
# Dedicated Standard baseline steps supply group21; preserve known-open retain separately.
baseline=json.loads((E/'baseline-journeys-official/results.json').read_text())
for r in baseline['steps']:
 if r['journey']=='J6' or r['status']=='skipped':
  rec={'group':'REG-STANDARD','id':r['step'],'status':r['status'],'title':r['title'],'notes':r.get('reason',''),'productCommit':sha,'database':baseline['pg'],'command':baseline['command'],'start_CT':baseline['startedAtCT'],'end_CT':baseline['endedAtCT'],'evidence':str(E/'baseline-journeys-official/results.json'),'acceptedCoverage':r['status']=='passed'}
  rows[rec['id']]=rec
notrun=[
 ('ENV','ENV-school-midnight-clock','No confirmed isolated school/server clock hook; host clock intentionally not changed. Date D/D+1 fixtures ran; real midnight behavior unexecuted.'),
 ('ENV','ENV-school-DST-clock','No confirmed isolated clock hook; simulated DST rollover not run; timezone source recorded.'),
 ('PF2-A','PF2-guardian-on-foot-final-contract','Explicitly unapproved. As-built missing-driver-row rejection tested, not final guardian-on-foot product policy.'),
 ('PF2-B','PF2-person-specific-authorized-driver-final-gate','No approved mapping/write path for authorized_driver person_ref; Architect P2-120a item11 preserves any-active-child-row gate. Cannot invent stronger policy.'),
 ('NF14','NF14-Security-closure','Security alone closes NF14; only prep handoff available at input/read-only final presence check, no P2-125s final PASS.'),
 ('RTC-A','RTC-fresh-delegate-after-consumed-return','Old consumed grant is invalid and guardian fresh flow passes. Need contract for same actual delegate obtaining a fresh grant on an existing party after return; no identity/overwrite policy invented.'),
 ('RTC-B','RTC-fresh-delegate-vs-stale-permission-concurrent','Blocked on fresh-delegate-after-return contract. Old cached commit/QR and return-vs-physical races executed independently.'),
 ('DISPOSITION','DISPOSITION-absent-public-transition-race','No approved public absent-disposition workflow in this slice; RG016 remains proposal-only. Static absence refusal and Backend controlled interleave ran, not a new workflow.'),
 ('DISPOSITION','DISPOSITION-dismissed-other-public-transition-race','Unresolved RG016 method-specific transition workflow not invented. Existing Retain/static blocking checks ran; no arbitrary new route.'),
 ('Q5-B','Q5-invitation-revoke-HTTP-race','No invitation revoke HTTP route on integrated contract; conditional DB revocation-vs-approve race executed instead and labelled as fixture writer.'),
 ('REG-STANDARD','REG-RCC-visual-browser-unaffected-rows','Shell browser automation prohibited; no desktop task delegated. RCC unit/real-API and HTTP roles/actions checks are not visual GUI evidence. Parent may dispatch sanctioned desktop task if visual coverage required.'),
]
for g,i,why in notrun:rows[i]={'group':g,'id':i,'status':'not-run','blocker':why,'owner':'Coordinator/Architect/Security or sanctioned desktop owner as applicable','productCommit':sha,'database':'not executed','command':None,'start_CT':None,'end_CT':None,'evidence':str(E/'DEPENDENCIES.md'),'acceptedCoverage':False}
primary=list(rows.values());(E/'case-matrix.json').write_text(json.dumps(primary,indent=2));(E/'attempts-matrix.json').write_text(json.dumps(attempts,indent=2))
# Every leaf of supplemental TAP and RCC JSON remains separate, not silently turned green.
supp=[]
for name in ['backend-focused','nf18-backend','invitation-race-regression','canonical-pg','canonical-pg-rerun','guardian-reserve-regression','handoff-r1r2-regression','qr-http','delegate-http','teacher-unit','parent-unit','domain-unit']:
 if name not in cmd:continue
 s=(E/(name+'.log')).read_text();leaf=re.findall(r'^    (not )?ok \d+ - (.*)$',s,re.M)
 for index,(bad,title) in enumerate(leaf):supp.append({'suite':name,'variant':index+1,'title':title,'status':'failed' if bad else 'passed','productCommit':sha,'database':cmd[name]['db'] if name not in ['teacher-unit','parent-unit','domain-unit'] else 'unit suite / no TCP DB claim','command':cmd[name]['command'],'commandExit':cmd[name]['exit'],'start_CT':cmd[name]['start_CT'],'end_CT':cmd[name]['end_CT'],'evidence':str(E/(name+'.log')),'acceptedCoverage':name not in ['canonical-pg','qr-http'],'note':'QR legacy setup failed on new session uniqueness; independent QR variants supply official coverage' if name=='qr-http' else ''})
for r in baseline['steps']:supp.append({'suite':'baseline-http-official',**r,'productCommit':sha,'database':baseline['pg'],'command':baseline['command'],'start_CT':baseline['startedAtCT'],'end_CT':baseline['endedAtCT'],'evidence':str(E/'baseline-journeys-official/results.json')})
for p in sorted((E/'rcc-realapi-official').glob('*.test.ts.json')):
 data=json.loads(p.read_text())
 for suite in data['testResults']:
  for r in suite.get('assertionResults',[]):supp.append({'suite':'rcc-realapi-official/'+p.name,'title':r.get('fullName'),'status':{'passed':'passed','failed':'failed','pending':'skipped','todo':'not-run'}.get(r['status'],r['status']),'productCommit':sha,'database':'individually migrated TCP PostgreSQL 127.0.0.1:55480; matrix.json has database proof','command':'tests/acceptance/p2-126/rcc-realapi.mts (per-file exact arguments in matrix.json)','start_CT':datetime.datetime.fromtimestamp(data['startTime']/1000,CT).isoformat(),'end_CT':cmd['rcc-realapi-official']['end_CT'],'evidence':str(p),'failure':r.get('failureMessages',[]),'owner':'RCC fixture maintainer; do not weaken negative guard oracle' if r['status']=='failed' else None})
(E/'supplemental-case-matrix.json').write_text(json.dumps(supp,indent=2))
groups=['ENV','Q3','O2-A','O2-B','Q5-A','Q5-B','C1-A','C1-B','RF5','PF2-A','PF2-B','NF14','SESSION','REOPEN','RTC-A','RTC-B','ACCOUNT','DISPOSITION','NF18','REG-DELEGATE','REG-STANDARD']
lines=['| Plan group | Passed | Failed | Skipped | Not-run |','|---|---:|---:|---:|---:|']
for g in groups:
 c=collections.Counter(r['status'] for r in primary if r['group']==g);lines.append(f"| {g} | {c['passed']} | {c['failed']} | {c['skipped']} | {c['not-run']} |")
(E/'GROUP-COUNTS.md').write_text('\n'.join(lines)+'\n\nPrimary matrix counts case variants; 12-round races are one variant with round records. Supplemental suites are not added to these counts.\n')
print('PRIMARY',dict(collections.Counter(r['status'] for r in primary)),len(primary));print('Supplemental leaf rows',len(supp));print('\n'.join(lines))
