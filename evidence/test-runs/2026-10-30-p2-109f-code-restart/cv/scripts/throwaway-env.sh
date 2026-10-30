# source me: the P2-092f throwaway rehearsal cluster on 127.0.0.1:55432 (NOT the demo), p2109 binaries (18.4)
export TB=/workspace/rideguard-wt-devops-p2109f/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native/bin  # P2-109f: p2109 node_modules was removed (not by P2-109f); same embedded-postgres 18.4.0-beta.17, removed after cv
export TD=/workspace/rideguard-rehearsal/p2092f-cluster TPORT=55432 TSOCK=/workspace/rideguard-rehearsal/p2092f-sock
export TLOG=/workspace/rideguard-rehearsal/p2109-throwaway-postgres.log
