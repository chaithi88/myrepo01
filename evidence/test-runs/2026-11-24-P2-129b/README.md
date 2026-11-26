# P2-129b test run — 2026-11-24 (America/Chicago, CST)

PREP + FULL REHEARSAL ON A COPY of the local synthetic demo, targeting product
`c8e0662e7325f4629fccfa285e2b427886cab6fd` (runtime ancestor `a6827d11`; product
trees `apps/` `packages/` `services/` `infra/` `database/` excluding tests have
**no diff**). Migration 0019 under Security P2-125s5 GO conditions.
**NOT** `a826b8c1`. Live PG start on the original data dir and live 0019 apply
were **not authorized** and were **not run**.

Times below are America/Chicago (CST).

## 1. Re-verify (read-only)

Workspace hydration settled ~6:18:27–6:19:23 AM CST (mid-sync file counts had
been climbing; do not treat the mid-sync absence as a permanent STOP). After
settle:

- Demo ports 5432 / 4000 / 4100 / 5173 / 3002 / 3003 / 3004: **free**.
- Original cluster `pg_controldata` (18.6 client, SHA256 of the 18.6 deb previously
  recorded `bf4062a44757c3f7a207a1b9e20c2bf93f9847257516c2ce0befc1257d3dcf8e`):
  **Database cluster state: in production**. Last modified Fri Oct 30 14:48:57 2026.
  Checkpoint 0/90739C0, redo 0/9073968, WAL `000000010000000000000009`.
  Mock authentication nonce **redacted** in `original-reverify/pg_controldata.txt`.
- Original SHA256 vs Nov 12 `SHA256SUMS.original` (7206 files, 197639143 bytes):
  **SHA256_PASS**, 0 missing / 0 extra / 0 changed. Re-verified after rehearsal
  stop at **6:28:02 AM CST** — still 7206 / 197639143, SHA256_PASS, set-diff 0/0.
  `postmaster.pid` left in place (129 bytes, recorded PID 38233, not alive;
  listen address in the pid file is 127.0.0.1 / 5432). Nothing listened on :5432
  at any time during this task.
- `df` after settle / after rehearsal (no inode emergency; did not delete
  anything outside this task's scratch):
  - `/` : 128G, 5% used, 123G avail; inodes 4% used, 1,971,751 free.
  - `/workspace` : 125G, 21% used, 95G avail; inodes 13% used, 7,367,671 free
    (QA's earlier ~83% inode figure is not the current state).
- Dedicated tools: `/workspace/rideguard-tools/embedded-pg-18.4` reinstalled
  (`npm ci --ignore-scripts` + hydrate). `postgres`/`pg_ctl` **18.4**.
  PGDG client 18 (`psql`/`pg_dump`/`pg_restore` 18.7-1.pgdg13+5). Other agents'
  55xxx Postgres processes: **none present; none started**.
- p2089 `node_modules` was not recreated.

## 2. Backups

Directory `/workspace/rideguard-backups/2026-11-24-p2-129b/` (umask 077, dir 700, files 600):

- `cold-cluster/` — fresh cold copy of the original, 7206 files, SHA256 exact
  match to Nov 12. `SHA256SUMS.cold-copy` verified `sha256sum -c` OK at
  **6:21:26–6:21:27 AM CST**.
  SHA256(`SHA256SUMS.cold-copy`)=`410b44ba50672c7f3f1720ad5e1bb96c60f85eb6dbf0193fddd270b641630d8e`.
- `SHA256SUMS.original-nov12` — copy of the Nov 12 manifest.
- `serve-config/` — copies of p2109f-serve `restart.sh` / start-delegate /
  `.env.example` files only. Inventory: p2109f-serve HEAD still
  `ff0554ab2459158b899df3fd97d082253296640e`. **NO_REAL_DOTENV**.
- After rehearsal recovery (before 0019 / journeys): `pg_dump -Fc` both DBs with
  `PGOPTIONS='-c default_transaction_read_only=on'` from the recovered copy
  (live was not running; these dumps represent the same data as live):
  - `rideguard_cloud.dump` 141231 bytes
    SHA256 `7656a982e11fa1cc88ed6db2f26c190971528bdce190c17916ae068b922ca2ad`
  - `rideguard_edge.dump` 124741 bytes
    SHA256 `0900ca24bd3216c2298e443d943d6ca59518813100643f1306566a471e5b29f4`
  - `SHA256SUMS.dumps` verified `sha256sum -c` OK and `pg_restore --list`
    wrote `rideguard_cloud.toc` / `rideguard_edge.toc`.
    SHA256(`SHA256SUMS.dumps`)=`b42960586d7c38ed8ef7410c361cbd636f88974c78d7c273076837f0e3238edc`.
- `rehearsal-cluster/` kept for evidence (0019 applied + journey writes; **not**
  a substitute for the cold copy).
- `secrets/` is **outside git** (mode 700); claim tokens were never written into
  evidence.

## 3. Serve worktree

```
git worktree add --detach /workspace/rideguard-wt-devops-p2129b-serve c8e0662e
HEAD = c8e0662e7325f4629fccfa285e2b427886cab6fd
```

Runtime compare vs `a6827d11`: ancestor relationship holds. Diff of
apps/packages/services/infra/database is **test-only** (45 cloud-api test files).
Excluding tests: empty. 0019 SHA256
`fda1e2f1712d52cf783f426cd715f3c118f266597d022dd5db9c8107cf06cbdf`.

`npm ci` 1078 packages **6:22:15–6:22:27 AM CST**; four prebuilds
(`@rideguard/domain`, `api-client`, `device-adapters`, `ui`) **6:22:27–6:22:31 AM CST**,
agent-env vars cleared (restart.sh method). After `next dev` stopped, dirty
`apps/{delegate,parent,teacher}-web/next-env.d.ts` were `git checkout --`'d.
No uncommitted `AGENTS.md` / `CLAUDE.md`. Serve tree left clean, detached at
c8e0662e. No commits in the serve worktree.

## 4. Rehearsal on a copy

Working cluster: copy of the verified cold copy at
`/workspace/rideguard-backups/2026-11-24-p2-129b/rehearsal-cluster/`.
Stale pid removed **only there**. Started with 18.4:

```
postgres -D .../rehearsal-cluster -p 55432 -h 127.0.0.1 -k /tmp/p2129b-rehearsal-sock
PID 10583  started 6:22:49 AM CST  stopped clean (pg_ctl -m fast) 6:27:25 AM CST
```

### Recovery log summary (`rehearsal/startup.log`)

- 6:22:49.955 CST: starting PostgreSQL 18.4, listening 127.0.0.1:55432.
- 6:22:49.960 CST: interrupted; last known up 2026-10-30 14:48:57 CDT.
- 6:22:50.116 CST: not properly shut down; automatic recovery in progress.
- redo starts at 0/9073968; normal end-of-WAL
  `invalid record length at 0/9073A70: expected at least 24, got 0`;
  redo done at 0/9073A38; ready 6:22:50.134 CST.
- No PANIC, no corruption. Same short redo as the Nov 12 rehearsal.
- One later `FATAL: database "rideguard" does not exist` at 6:26:08 CST is an
  operator typo (psql defaulted to the role name); not cluster damage.
- Clean fast shutdown 6:27:25 CST; rehearsal `postmaster.pid` removed by
  `pg_ctl`. Original pid file still present; :5432 never listened.

### 0019 (cloud-only, no API connected)

Security pre-apply query (READ ONLY transaction, `rehearsal/pre-apply.sql`),
**6:23 AM CST**: **0 rows**. Operational sessions on this DB: 1 active + 1 closed.
GO condition met; applied with runbook §4 method:

```
psql -h 127.0.0.1 -p 55432 -U rideguard -X -1 -v ON_ERROR_STOP=1 -d rideguard_cloud \
  -f database/migrations/0019_p2_123d_session_release_recovery.sql
```

Never `npm run migrate`. Log: `CREATE INDEX` + two `ALTER TABLE`.
Post-apply: index `dismissal_session_one_operational_date` present;
`release_reservation.invalidated_release_commit_id` (uuid, nullable) and
`invalidated_at` (timestamptz, nullable) present. Edge: 0019 objects **absent**.
Pre/post public table row counts: 49 cloud / 47 edge, **NO_DIFFERENCES**.

### Apps on alternate loopback ports (all six ran; no product code changes)

Started 6:23:45 AM CST; health captured 6:23:49 and again 6:26:38 AM CST.
`SIGNAL_ACTUATION_ENABLED=false`, `NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS` unset,
binds 127.0.0.1 only. Stopped 6:27:03–6:27:24 AM CST (TERM npm roots under the
serve worktree only).

| Service | Port | Listener PID | npm root | Health 6:26:38 CST | Notes |
|---|---|---|---|---|---|
| cloud-api | 127.0.0.1:4900 | 11304 | 11278 | 200 `{"ok":true,"service":"cloud-api","persistence":"pg"}` | |
| edge | 127.0.0.1:4910 | 11362 | 11336 | 200 actuationEnabled/signalActuationEnabled false | EDGE_DATA_DIR=`.../2026-11-24-p2-129b/edge-data` |
| RCC | 127.0.0.1:5917 | 11459 | 11396 | 200 | 5902/5903 are x11vnc — not used |
| Teacher | 127.0.0.1:5922 | 11511 | 11398 | 200 | |
| Parent | 127.0.0.1:5923 | 11521 | 11400 | 200 | |
| delegate-web | 127.0.0.1:5924 | 11532 | 11402 | 200 | |

### Journeys on the COPY (6:25:19–6:26:22 AM CST)

API `http://127.0.0.1:4900`. Arrangement A, lower-case ids, no concurrent
double-submits of POST `/v1/invitations` or `/v1/visits`. No session start on
2026-09-25 (Riley visit created in the **existing** session …201). Results in
`journeys/results.tsv` and `journeys/run.log` (tokens redacted by `rgreq.mjs`).

| Step | Result | Notes |
|---|---|---|
| GET /v1/me × 7 personas (…01,02,04,05,06,07,a6) | PASS | |
| Jordan …221 inventory | PASS | `ready_for_pickup` v1 on visit …11 (pre-handoff) |
| k (parent today 2026-09-25, bus change-request + cancel + replay, guardians, arrival created:false) | PASS | plan 62101763-… cancelled |
| k-dv placeholder `guardian-avery-synthetic` | FAIL (422 `DRIVER_PERSON_MISMATCH`) | P2-109 placeholder rejected on this runtime (NF-14 / P2-123b). Not a product defect to patch. |
| k-dv-bound Avery `…3306` | PASS | 201 verification 28cc545a-… |
| k-release | PASS | reservation 079c1f6c-… committed 3588dd2a-… |
| k-handoff | PASS | Jordan `release_authorized` v2 on …11 |
| v | PASS | Riley visit `989c00c8-c455-4019-8f9a-07fc181cde8a` in existing session |
| g, h, i | PASS | delegation 81b3750a-…; QR `valid:true` `consumed:false` on Riley visit; …11 party unchanged |
| j placeholder `delegate-pat-synthetic` | FAIL (422 `DRIVER_PERSON_MISMATCH`) | same NF-14 binding; Teacher UI constant is no longer accepted |
| j-bound recorded grant 81b3750a-… | PASS | 201 verification 6cb725dc-…; journey ends here |
| x (delegate reserve/commit/handoff) | SKIP | known 403 `AUTHORIZATION_INVALID` (Riley has no `authorized_driver`; seed-only) |
| s2 (second same-date session) | SKIP | never start a session on a date that already has one; known 409 `ALREADY_CONSUMED` after Jordan's handoff |
| RCC snapshot of existing session …201 | PASS | 200, no session start |

## 5. Prepared live script (NOT executed)

`live/PREPARED-LIVE-CUTOVER.sh` — guards: refuses unless
`RG_P2129B_LIVE_AUTHORIZED=CHANDRA_YES`; refuses if any of
5432/4000/4100/5173/3002/3003/3004 is busy; refuses non-loopback binds;
refuses if the pre-apply query is not 0 rows; applies 0019 cloud-only via
`psql -X -1 -v ON_ERROR_STOP=1`; starts six apps from p2129b-serve on
127.0.0.1 standard ports with actuation false and helpers unset.
Syntax-checked (`bash -n`). Invoked once **without** the auth flag: exit 2,
:5432 still down, original `postmaster.pid` still present.

## 6. Blockers / residual

- **Live steps still wait for Chandra's own yes.** Original cluster remains
  `in production` with the stale pid in place.
- Draft `DEMO_SCRIPT.md` must use **recorded pickup-person ids** for
  `POST /v1/visits/:id/driver-verifications` (Avery UUID on the guardian path;
  delegation id on the delegate path). P2-109 placeholders return 422.
- Known product limits unchanged: 409 `ALREADY_CONSUMED` for a second release
  on the same school date; delegate Enhanced handoff 403 `AUTHORIZATION_INVALID`
  because Riley has no `authorized_driver` (seed-only; no API).
- Edge parity migrations 0012/0015/0016 still deferred.
