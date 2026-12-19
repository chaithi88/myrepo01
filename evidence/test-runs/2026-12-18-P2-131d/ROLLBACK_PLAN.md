# P2-131d ROLLBACK PLAN (local synthetic demo, 127.0.0.1 only)

Prepared Fri Dec 18 2026, ~21:18 CST. Nothing here has been executed. America/Chicago times.

## Backups (pre-0020, taken while live PG 5432 was up and apps were serving)

Directory: /workspace/rideguard-backups/2026-12-18-p2-131d/ (dir 700, files 600)
Taken: 2026-12-18 21:11:58 CST with pg_dump -Fc (PGDG 18.7 client), PGOPTIONS default_transaction_read_only=on.

| file | bytes | sha256 |
|---|---|---|
| rideguard_cloud.dump | 141799 | 1e2aba357c70844935505ac5365ed432045d9df4c40167d0a1dc52f0c28c5c17 |
| rideguard_edge.dump | 124741 | 8264dd7ddbfe9a84a4aed538d93e25f88d0fc90be2754d1df410ad3391c6fbb8 |

Both verified with pg_restore --list (toc files alongside) and sha256sum -c SHA256SUMS: OK.
Row counts: counts-pre-0020-rideguard_cloud.txt (49 tables), counts-pre-0020-rideguard_edge.txt (47 tables).
audit_event (cloud) = 4 at backup time.

The prepared live cutover takes a fresh dump into live-pre-0020-fresh/ if row counts changed since this backup.

## Rollback of the code refresh (no DB change)

Stop only the six app processes started from /workspace/rideguard-wt-devops-p2131d-serve, then start the
previous six from /workspace/rideguard-wt-devops-p2129b-serve (c8e0662e) on the same loopback ports.
0020 is additive, so c8e0662e keeps working on a 0020 schema (it never reads other_method). Do not restart PG.

## Rollback of migration 0020

m-db rollback is PRINT-ONLY. Print, do not run, unless Chandra gives her own explicit approval:

    -- PRINT ONLY. Destructive to schema (drops the P2-131 column and its CHECKs).
    ALTER TABLE student_dismissal DROP CONSTRAINT IF EXISTS student_dismissal_other_method_unbound;
    ALTER TABLE student_dismissal DROP CONSTRAINT IF EXISTS student_dismissal_other_method_state;
    ALTER TABLE student_dismissal DROP CONSTRAINT IF EXISTS student_dismissal_other_method_values;
    ALTER TABLE student_dismissal DROP COLUMN IF EXISTS other_method;

Preferred recovery if data were ever damaged: restore the verified dump into NEW scratch databases first,
compare counts, and only replace the live databases with Chandra's own explicit approval (a --clean restore
into live rideguard_cloud is destructive).

    createdb -h 127.0.0.1 -p 5432 -U rideguard p2131d_restore_check_cloud
    pg_restore -h 127.0.0.1 -p 5432 -U rideguard --no-owner --exit-on-error -d p2131d_restore_check_cloud \
      /workspace/rideguard-backups/2026-12-18-p2-131d/rideguard_cloud.dump
    (same for edge), then compare per-table counts with counts-pre-0020-*.txt.

Never: initdb, pg_resetwal, seed, reset, wipe, or plain npm run migrate.
