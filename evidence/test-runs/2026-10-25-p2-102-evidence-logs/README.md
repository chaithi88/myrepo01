# P2-102: force-add DevOps evidence logs dropped by root `.gitignore` `*.log`

Owner: RG DevOps. Base: main `9385b67`. Branch: `task/P2-102-evidence-logs` (local, not pushed).
No demo DB or process was touched. No log was regenerated, edited, or redacted.

## Method
1. For each evidence dir, listed ignored `.log` files with `git status --ignored` in the worktree that produced it, and compared them with `.log` names cited in the dir's README and its DevOps handoff.
2. Copied every on-disk `.log` (with `cp -p`) into `/workspace/p2102-snapshot` at 2026-10-25 15:27 CDT, then scanned and committed that snapshot byte for byte.
3. `git add -f` into the matching paths. All six dirs already exist on main, so nothing was skipped.

## Results
See `counts.txt` (on disk vs tracked vs cited) and `SHA256SUMS` (sha256 of every committed log).
- Cited logs missing on disk: **none**, so no "Missing logs" notes were needed.
- Extra, uncited logs also committed: p2-072 `scratch-start.log`, `scratch-drift-setup.log`; p2-089 `logs/{cloud-api,edge,parent,rcc,teacher}.log`; p2-090 `logs/{cloud-api,edge,parent,rcc,teacher}.log`.
- p2-092-refresh-prep has no `.log` files and cites none.

## Caveat: p2-090 logs are live
The six p2-090 `logs/*.log` files are still open by the running demo (Postgres PID 34180 and the e453dc0 service processes), which keep appending to them. The committed copies are the 15:27 CDT snapshot. `postgres-start.log` (185,914 bytes) and `parent.log`/`teacher.log` therefore include demo activity after P2-090 through Oct 25. They are not regenerated, just captured later than P2-090 itself.

## Secret scan
- gitleaks 8.21.2 (`gitleaks dir` on the snapshot): **no leaks found** (`gitleaks-report.json` = `[]`).
- Manual `rg` for password/passwd/PGPASSWORD, JWT `eyJ`, Bearer, private keys, AWS `AKIA`, GitHub `gh?_`/`github_pat_`, Slack `xox`, `sk-`, api keys, and `postgres://user:pass@`:
  - `Authorization: Bearer <signed-synthetic-jwt>`: placeholder in the cloud-api startup banner (3 files). No token.
  - "secret"/"token" in `postgres-start.log`: schema comments and column names (`token_hash`, `accept_token_hash`). No values.
  - `postgresql://rideguard:rideguard@127.0.0.1:5543{2,3}/rideguard_{cloud,edge}`: 2 each in p2-071 `after-start.log` and p2-072 `scratch-start.log`. This is the documented dev default (`.env.example:12-13`, `infra/docker-compose.yml`) on loopback. Security P2-093s classed it ACCEPT-SYNTHETIC. p2-072 `scratch-migrate-run{1,2}.log` already show the password masked as `***`.
  - Everything else: 0 hits.
