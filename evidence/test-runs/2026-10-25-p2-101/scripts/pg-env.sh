# source me: throwaway TCP pg env for P2-101 (127.0.0.1:55101; never 5432 / rideguard_cloud)
W=/workspace/rideguard-wt-backend-p2101
export RG_QA_PG_PORT=55101 RG_QA_PG_ROOT=/tmp/p2101-pg RG_QA_PG_USER=rg_p2101
export RG_QA_PG_NATIVE="$W/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native"
eval "$($W/tests/acceptance/p2-085/throwaway-pg.sh env)"
export RG_QA_TASK=P2-101
