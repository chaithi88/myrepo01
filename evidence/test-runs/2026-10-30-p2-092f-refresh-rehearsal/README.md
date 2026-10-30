# P2-092f: refresh rehearsal prep (2026-10-30 CT)

Local synthetic only, loopback only, no push. The running demo (Postgres pid 38233 on 127.0.0.1:5432,
apps on 4000/4100/5173/3002/3003 from `rideguard-wt-devops-p2089`) is **not touched**; :5432 is read only
for the final count check.

Worktree `/workspace/rideguard-wt-devops-p2092f`, branch `task/P2-092f-refresh-rehearsal`, from main `6e95e91`.

Status: in progress (results are filled in below as each step is committed).

- `commands.sh` / `commands.tsv`: every command in order, with start time and exit code.
- `scripts/rec.sh`: the recorder.
