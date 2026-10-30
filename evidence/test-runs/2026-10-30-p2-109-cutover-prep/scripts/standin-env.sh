# source me: P2-109 STAND-IN for the live demo Postgres (127.0.0.1:55433), a separate throwaway cluster restored from
# the P2-092 dumps under the live DB names. Never the demo (:5432) and never the copy-verification throwaway (:55432).
export SB=/workspace/rideguard-wt-devops-p2109/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native/bin
export SD=/workspace/rideguard-rehearsal/p2109-standin-cluster SPORT=55433 SSOCK=/workspace/rideguard-rehearsal/p2109-standin-sock
export SLOG=/workspace/rideguard-rehearsal/p2109-standin-postgres.log SAPI_PORT=4911
