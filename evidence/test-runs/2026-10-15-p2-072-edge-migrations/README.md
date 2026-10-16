# P2-072 edge migration verification (isolated)
Disposable embedded cluster on 127.0.0.1:55433 in this worktree (deleted afterwards),
scratch DB `edge_p2072_scratch` — NOT rideguard_edge, NOT :5432.
Setup: schema.sql + 0002–0011, 0013, 0014, then the 0012/0015/0016 objects dropped to mirror
the measured demo edge (read-only probe of live rideguard_edge: 47 tables, 0 rows, no
idempotency_record.response_status, only held_responsible_staff_id of the hold columns, no visit_party).
- scratch-before.json: 47 tables, drift reproduced.
- scratch-migrate-run1.log: `EDGE_DATABASE_URL=… node migrate.mjs` EXIT 0 → scratch-after.json 48 tables, all present, 0 rows.
- scratch-migrate-run2.log / scratch-after-rerun.json: re-run EXIT 0, no change (idempotent).
