# P2-071 snapshot-restore verification (disposable only)

Input: copy of `/workspace/rideguard-p2063-raw-backup/tcp-postgres-data-precrash-20261015T1855.tgz`
(the exact post-restore damaged data dir captured in P2-063) extracted into this
worktree's own `infra/tcp-postgres/data` (gitignored), port 55432. Live demo cluster
(p2063, :5432) never touched.

- before-start.log: base 86e6093 start.mjs → EXIT=1 (pg_ctl: "data directory has invalid
  permissions"; empty dirs missing and stale pid 1596321 would fail next).
- after-start.log: fixed start.mjs → 14 empty dirs recreated, chmod 0700, stale pid moved
  aside, crash recovery, EXIT=0.
- after-counts.json: cloud 48 tables / 72 rows (= P2-063 recovered count), edge 43 tables / 0 rows.
- after-rerun.log: second start → "already running", no repair actions (idempotent).
- after-stop.log: clean stop.
- negative-missing-pg_wal.log: pg_wal deleted → refuses with EXIT=1, nothing recreated.
Scratch data dir and pristine copy deleted afterwards; :55432 not listening.
