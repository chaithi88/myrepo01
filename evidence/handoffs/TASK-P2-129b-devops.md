# TASK-P2-129b — DevOps PREP, rehearsal on a copy, and live cutover

Local synthetic / loopback only. Times are America/Chicago (CST).

## Live cutover — Wed Nov 25, 2026, 7:24–7:29 PM CST

Chandra's own yes at 7:24 PM CT: "Yes, start the real database, apply 0019 and serve c8e0662e".

**Served SHA:** `c8e0662e7325f4629fccfa285e2b427886cab6fd` from `/workspace/rideguard-wt-devops-p2129b-serve`. Runtime ancestor `a6827d11` (product trees excluding tests: no diff). 0019 SHA256 `fda1e2f1712d52cf783f426cd715f3c118f266597d022dd5db9c8107cf06cbdf`.

**Re-verify before start:** ports free; original still `in production`; SHA256_PASS vs Nov 24 manifest (7206 / 197639143); tools and built serve worktree intact; disk/inodes comfortable.

**PG start:** After `chmod 700` on the data dir (was 0755) and creation of missing empty P2-071 runtime dirs only (pg_notify etc.; same gap as prior snapshot rehearsals — not a WAL repair), 18.4 started at **19:28:13 CST** on 127.0.0.1:5432, PID **58104**, original data dir. Recovery: same short redo 0/9073968 → 0/9073A38, normal end-of-WAL at 0/9073A70. No PANIC/corruption/invalid page/checksum.

**Dumps:** `/workspace/rideguard-backups/2026-11-24-p2-129b/live-pre-0019/` (700/600). Cloud SHA256 `480bbe16c844332aaca9e6ce0ebf2f4321e1cc997773e5620a710b88e70d176b` (141231 B); edge `95ca4a93464645e6561b441685cf5a745811e1806ffd58e1160ec57f5790c73f` (124741 B). `sha256sum -c` and `pg_restore --list` OK. Row counts match the Nov 24 rehearsal pre-0019 inventory.

**Pre-apply:** 0 rows (READ ONLY). A script parse bug (`SET`+`SELECT` in one `-At` string) false-refused once; 0019 was not applied then. Count check fixed. Re-checked 0, then applied.

**0019:** applied 19:28:46 CST cloud-only with `psql -X -1 -v ON_ERROR_STOP=1`. Index `dismissal_session_one_operational_date` present; `invalidated_release_commit_id` / `invalidated_at` nullable on `release_reservation`; edge untouched; counts unchanged.

**Apps:** started 19:29:09 CST, all six health 200 at 19:29:14 CST, 127.0.0.1 only, actuation false, helpers unset, agent-env cleared. PIDs: cloud-api 59218 (npm 59073), edge 59217 (59075), RCC 59170 (59077), Teacher 59271 (59079), Parent 59270 (59081), delegate-web 59272 (59083). `next-env.d.ts` reverted; p2109f-serve left in place.

**Read-only verification:** GET `/v1/me` ×7 PASS; Jordan …221 `ready_for_pickup` v1 on visit …11 PASS; UI roots 200; post-start counts equal pre-app counts. **No journey writes on live.** Arrangement A was verified on a copy Nov 24, not live.

**Access:** localhost only, via this computer's desktop browser: RCC http://127.0.0.1:5173, Teacher http://127.0.0.1:3002, Parent http://127.0.0.1:3003, delegate-web http://127.0.0.1:3004.

Finalized demo script: `evidence/test-runs/2026-11-24-P2-129b/DEMO_SCRIPT.md` (recorded pickup-person ids, not placeholders). Live evidence: `evidence/test-runs/2026-11-25-P2-129b-live/`.

## Rehearsal on a copy — Tue Nov 24, 2026, 6:16–6:31 AM CST

Prep and full rehearsal completed earlier on a copy (PG 55432 / API 4900). Live was not started that day. Journey results (copy only): guardian path PASS after binding Avery `…3306`; delegate QR PASS; teacher verify PASS after binding the delegation id; RCC read PASS; P2-109 placeholders FAIL 422 `DRIVER_PERSON_MISMATCH` (current NF-14 contract, not patched); x and s2 SKIP. Details: `evidence/test-runs/2026-11-24-P2-129b/` and the previous commit `656694ae`.

## Hard limits honored

No initdb, no `pg_resetwal`, no reset/wipe/seed, no plain `npm run migrate`, no product fixes, no QR bypass, no push, loopback only, no writes on live beyond 0019 and the P2-071 empty-dir / mode 700 start prerequisites. Other agents' PGs, p2089, and `rideguard-tools` were not cleaned. Tokens and the mock control-file nonce are redacted.
