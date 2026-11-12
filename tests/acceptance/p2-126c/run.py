import subprocess,os,json,datetime,sys,pathlib
root=pathlib.Path(__file__).resolve().parents[3]
e=root/'evidence/test-runs/2026-11-12-P2-126c';e.mkdir(parents=True,exist_ok=True)
env=os.environ.copy()
for k in list(env):
    if k.startswith('RG_QA_PG_'):
        del env[k]
port='55740'
pw=pathlib.Path('/tmp/rg-qa-p2126c-pg/pw').read_text().strip()
env.update(
    RG_QA_PG_ADMIN_URL=f'postgresql://rg_qa_p2126c:{pw}@127.0.0.1:{port}/postgres',
    RG_QA_PG_DB_PREFIX='rg_qa_p2126c',
    RG_QA_TASK='P2-126c',
    RG_QA_PG_GUARD_LOG=str(e/'pg-guard.txt'),
    RG_TEST_TCP_PG='1',
    CLOUD_DB_DRIVER='pg',
    RG_QA_PG_MIGRATE_CLI='1',
    AUTH_MODE='signed-synthetic',
    NEXT_PUBLIC_API_BASE_URL='http://127.0.0.1:45740',
    P2091_API_PORT='45740',
    PRESENTATION_TTL_MS='600000',
    EDGE_DATA_DIR='/tmp/rg-qa-p2126c-edge',
)
name=sys.argv[1];cmd=sys.argv[2:]
start=datetime.datetime.now().astimezone().isoformat()
r=subprocess.run(cmd,cwd=root,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
text=r.stdout.replace(pw,'<redacted>')
(e/(name+'.txt')).write_text(text)
qa_head=subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()
dirty=subprocess.check_output(['git','diff','--name-only'],cwd=root,text=True).splitlines()
row=dict(qaHead=qa_head,qaDirtyPaths=dirty,name=name,command=cmd,exit=r.returncode,start_CT=start,end_CT=datetime.datetime.now().astimezone().isoformat(),commit='d0d25eb5484a4c008ad4c602c97b30c107790f42',db='TCP PostgreSQL 127.0.0.1:55740',evidence=str(e/(name+'.txt')))
with (e/'commands.jsonl').open('a') as f:f.write(json.dumps(row)+'\n')
print(json.dumps(row));print(text[-4000:]);sys.exit(r.returncode)
