# P2-108s phase-2 (66775d3) throwaway TCP pg env (127.0.0.1:55883). Password read from a 0600 file outside the repo; never logged.
T=$(cat /tmp/p2108s-pgdir); PW=$(cat $T.pw)
export RG_QA_PG_ADMIN_URL="postgresql://rgsec:${PW}@127.0.0.1:55883/postgres"
export RG_QA_PG_GUARD_LOG=/workspace/rideguard-wt-security-p2108s/evidence/test-runs/2026-10-30-p2-108s-security-fix-recheck/66775d3/pg-guard.jsonl
export RG_QA_PG_DB_PREFIX=rg_sec_p2108s RG_QA_TASK=P2-108s CLOUD_DB_DRIVER=pg SIGNAL_ACTUATION_ENABLED=false
unset CLOUD_DATABASE_URL
node -e 'const u=new URL(process.env.RG_QA_PG_ADMIN_URL);const ok=u.port!==""&&+u.port!==5432&&!/rideguard_cloud/.test(u.pathname)&&u.hostname==="127.0.0.1";console.log(`PRECONNECT-GUARD host=${u.hostname} port=${u.port} db=${u.pathname.slice(1)} not5432=${+u.port!==5432} notRideguardCloud=${!/rideguard_cloud/.test(u.pathname)} => ${ok?"OK":"REFUSE"}`);process.exit(ok?0:1)'
