E=/workspace/rideguard-wt-security-p2088s3/evidence/test-runs/2026-10-16-p2-088s3-security-recheck; cd $E
PROBES=p2088s3 bash run-probes.sh sqljs; PROBES=p2088s3 bash run-probes.sh pglite
( source pg-env.sh >> pg-preconnect-guard.log 2>&1 && tail -1 pg-preconnect-guard.log && PROBES=p2088s3 bash run-probes.sh pg ); echo RERUNDONE
