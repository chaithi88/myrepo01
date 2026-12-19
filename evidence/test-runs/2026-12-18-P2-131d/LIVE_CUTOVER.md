# P2-131d — Phase 2: LIVE CUTOVER (0020 on live rideguard_cloud, demo served from d448ce9f)

RG DevOps. Local synthetic demo only, 127.0.0.1. All times America/Chicago (CST), Sat Dec 19 2026.

Authorization: Chandra's own direct answer in chat at 02:48 CST (widget t53s211):
"Yes, apply 0020 and cut over live to d448ce9f (no live session writes)".

Result: **DONE**. 0020 applied cloud-only; six apps serve d448ce9f on the standard loopback ports. No live session or journey writes.

## Timeline

| time (CST) | step |
|---|---|
| 02:51:32 | Baseline read-only counts: cloud 49 / edge 47 tables, identical to the Fri 21:11:58 backup. PG not in recovery. 0 other client backends. |
| 02:51:36 | Six c8e0662e apps (p2129b-serve) stopped with SIGTERM to their process groups: cloud-api 59218, edge 59217, RCC 59170, Teacher 59271, Parent 59270, delegate 59272. By 02:51:40 all exited; ports 4000/4100/5173/3002/3003/3004 free. PG 58104 left running. |
| 02:51:44 | Quiescent pre-0020 dump of both DBs (0 other client backends) -> /workspace/rideguard-backups/2026-12-18-p2-131d/live-pre-0020/ |
| 02:51:47 | preapply-0020.final.sql re-run read-only on live 5432, apps stopped: P0 5/5 OK, P1 0 rows, P3 empty -> PASS |
| 02:51:51 | 0020 applied to rideguard_cloud only: psql -X -1 -v ON_ERROR_STOP=1 (PGOPTIONS unset) -> ALTER TABLE / DO, exit 0 |
| 02:51:55 | Post-0020 verification PASS (below) |
| 02:52:01 | Six d448ce9f apps started from /workspace/rideguard-wt-devops-p2131d-serve (PGOPTIONS unset, SIGNAL_ACTUATION_ENABLED=false, demo helpers unset, agent env cleared) |
| 02:52:05 | All six returned 200 |
| 02:52:11–02:52:20 | Read-only post-cutover verification PASS |

The prepared script was not run as a whole; each step was run by hand with the same commands so that each gate could be checked.

## Quiescent pre-0020 backup

/workspace/rideguard-backups/2026-12-18-p2-131d/live-pre-0020/ (dir 700, files 600), pg_dump -Fc, read-only:

| file | bytes | sha256 |
|---|---|---|
| rideguard_cloud.dump | 141799 | 61122d59d63b0c6f00bd14d79ff8708e98889509add18f3f0f391adf4721d2ed |
| rideguard_edge.dump | 124741 | 3f3bf158826b4c9e4a8cce6c4e1160616186b0de17856c25d7770ce7ce236875 |

pg_restore --list OK (322 / 303 toc lines); sha256sum -c SHA256SUMS OK. Counts: quiescent-backup/counts-pre-0020-*.txt,
identical to the Fri 21:11:58 backup. Cloud audit_event 4. Dumps stay outside git; toc, checksums and counts are in live/quiescent-backup/.

## 0020 verification (02:51:55)

- cloud student_dismissal.other_method TEXT NULL present.
- 3 guarded CHECKs present and validated: student_dismissal_other_method_values (bus|walker), _state (= dismissed_other_method), _unbound (visit_id IS NULL).
- rideguard_edge: no other_method column; edge schema dump identical before/after apart from pg_dump's random \\restrict keys (live/run/edge-schema-diff.txt).
- audit_event 4 -> 4 (monotonic). Rows with other_method set: 0.
- Row counts: all 49 cloud and 47 edge tables unchanged vs the quiescent pre-0020 counts.

## Health and processes (02:52:11)

| port | app | listener PID | npm PID | bind | check |
|---|---|---|---|---|---|
| 4000 | cloud-api | 1114661 | 1114548 | 127.0.0.1 | /health 200 {"ok":true,"service":"cloud-api","persistence":"pg"} |
| 4100 | edge | 1114726 | 1114550 | 127.0.0.1 | /health 200, signalActuationEnabled false |
| 5173 | RCC | 1114672 | 1114552 | 127.0.0.1 | / 200 |
| 3002 | Teacher | 1114725 | 1114554 | 127.0.0.1 | / 200, /pickup 200, /classroom 200 |
| 3003 | Parent | 1114752 | 1114556 | 127.0.0.1 | / 200 |
| 3004 | delegate-web | 1114768 | 1114558 | 127.0.0.1 | / 200 |
| 5432 | PostgreSQL 18.4 | 58104 | - | 127.0.0.1 | left running, not restarted |

All listener cwds are under /workspace/rideguard-wt-devops-p2131d-serve (d448ce9f). The demo ports are loopback only.
(Other 0.0.0.0 listeners on the box belong to the box platform itself, not to RideGuard.)
Dirty next-env.d.ts in the three Next apps reverted after start; serve worktree clean. AGENTS.md there is tracked by the repo; no CLAUDE.md.
p2129b-serve and p2109f-serve left in place.

## Read-only checks (no live session or journey writes)

- GET /v1/me x7 (actors ...01, ...02, ...04, ...05, ...06, ...07, ...a6): all 200 -> PASS (live/run/probes/).
- Historical session bbbb2222-2222-4222-8222-222222222201, 2026-09-25, ENHANCED_SECURITY: active v1.
- Session 54860825-...630d, 2026-10-09: closed v3.
- Jordan dismissal bbbb2222-...221: ready_for_pickup v1 on visit bbbb2222-...211, other_method NULL -> guardian journey untouched.
- Riley dismissal dddd0460-...0046 (2026-10-09): held v2.
- Riley pickup_plan aaaa1111-...1102 on 2026-09-25: **car** v1 (not walker; live never reseeded). Jordan plan 2026-09-25: car v1.
- staff_classroom_assignment: 0 rows (Teacher-side staging still 403 CLASSROOM_DENIED; RCC batch staging works).
- Post-start row counts: cloud 49 / edge 47 tables identical to quiescent pre-0020.

No fresh live session date was created: that would be a live session write, which Chandra's approval excluded.

## Access

Localhost only, from this computer's desktop browser: RCC http://127.0.0.1:5173, Teacher http://127.0.0.1:3002 (/pickup, /classroom),
Parent http://127.0.0.1:3003, delegate-web http://127.0.0.1:3004. Not reachable from Chandra's own device; never a public URL.

Startup commands: see live/PREPARED-LIVE-CUTOVER.sh step 6 (same commands used).

## Rollback

Code only: stop the six d448ce9f apps (their process groups), then start the six from /workspace/rideguard-wt-devops-p2129b-serve (c8e0662e)
on the same ports. 0020 is additive, so c8e0662e works on the 0020 schema. Do not restart PG.
m-db rollback of 0020 is PRINT-ONLY (see ROLLBACK_PLAN.md and the backup dir) and needs Chandra's own approval.
Restore, if ever needed, goes into NEW scratch DBs first.

## Prepared script update

live/PREPARED-LIVE-CUTOVER.sh step 3 previously skipped a fresh dump when counts had not changed since 21:11. It now ALWAYS takes the
quiescent dump into live-pre-0020/ (dir 700, files 600) with SHA256SUMS and pg_restore --list, and uses those counts as the baseline.
