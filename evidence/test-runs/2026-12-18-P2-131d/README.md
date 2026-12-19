# P2-131d — Phase 1: safe preparation only (NO live mutations)

> Update Sat Dec 19 2026: Phase 2 live cutover executed after Chandra's own yes (02:48 CST). See LIVE_CUTOVER.md.

RG DevOps. Local synthetic demo only, 127.0.0.1. Times are America/Chicago (CST), Fri Dec 18 2026.
Requested by RG Coordinator (ask-6oun6h), not by Chandra. **Nothing on live was changed**: no 0020 on live 5432,
no live app stop/restart, no live journey writes. The live cutover waits for Chandra's own explicit yes in chat.

## 1. Live state (read-only, 21:11–21:17 CST)

- PG 18.4 UP on 127.0.0.1:5432, PID 58104 (data dir /workspace/rideguard-wt-devops/infra/tcp-postgres/data/cluster, ready).
- All six apps UP on loopback from /workspace/rideguard-wt-devops-p2129b-serve (c8e0662e): cloud-api 59218, edge 59217,
  RCC 59170, Teacher 59271, Parent 59270, delegate-web 59272. :4000/health 200 persistence pg; :4100 actuation false.
- Disk /workspace 56% used, 5.57M inodes free.
- d448ce9f = d448ce9f81fe12ffc4f93f807e26ee0b39eb4dbf. Local main has moved on since: 9ff8bc08 (P2-131r c4 follow-up)
  and then 01a64db4 (P2-131x) at 21:17 CST. d448ce9f is an ancestor of main. This prep targets d448ce9f as asked.
- 0020 sha256 at d448ce9f = 59941e041a0ef3388d3461f2d26e10d7edba5201c4365d7460236c661ab08556 — MATCH.
- 0020 content: ADD COLUMN IF NOT EXISTS student_dismissal.other_method TEXT NULL + three guarded CHECKs
  (values bus|walker; state must be dismissed_other_method; visit_id must be NULL). No DROP/UPDATE/DELETE/backfill. Additive.
- preapply-0020.final.sql sha256 955bdf35…950e: one BEGIN READ ONLY … ROLLBACK, SELECT only. Read-only.
- Live schema has no other_method column yet (0020 not applied).

## 2. Backup (live up)

/workspace/rideguard-backups/2026-12-18-p2-131d/ (700/600), 21:11:58 CST, pg_dump -Fc read-only:

| file | bytes | sha256 |
|---|---|---|
| rideguard_cloud.dump | 141799 | 1e2aba357c70844935505ac5365ed432045d9df4c40167d0a1dc52f0c28c5c17 |
| rideguard_edge.dump | 124741 | 8264dd7ddbfe9a84a4aed538d93e25f88d0fc90be2754d1df410ad3391c6fbb8 |

pg_restore --list OK (322 / 303 toc lines); sha256sum -c OK. Counts: backup/counts-pre-0020-*.txt (49 cloud / 47 edge).
Cloud audit_event 4, outbox_event 5, student_dismissal 2, dismissal_session 2. Edge audit_event 0.
Edge counts identical to the Nov 25 live-pre-0019 inventory. ROLLBACK_PLAN.md in the backup dir (m-db rollback print-only).

## 3. Mandatory 0020 gate on the ACTUAL live 5432 demo DB — PASS

21:12:03 CST, read-only. Output: gate/preapply-0020.final.live-5432.out.

- P0: 5/5 OK (0019 index, 0019 columns, c2 tables, visit_party.source, visit_id nullable).
- P1: 0 rows (clean pre-0020).
- P3: 0 rows (empty).
- P5 (info): session bbbb2222-…201 (2026-09-25, active) has 1 dismissal row vs 4 active students → not roster-provisioned.
  A P2-131 disposition demo needs a fresh session date.

## 4. Inventory (live, read-only) — gate/live-inventory-readonly.txt

- Historical session bbbb2222-2222-4222-8222-222222222201, 2026-09-25, ENHANCED_SECURITY, **active**, v1. Unchanged.
- Session 54860825-…630d, 2026-10-09, STANDARD, closed v3; its Riley dismissal dddd0460-…0046 is held v2.
- **Jordan** dismissal bbbb2222-…221: ready_for_pickup v1 on visit …211 → guardian journey still untouched.
- **Riley walker status**: pickup_plan aaaa1111-…1102 for Riley Quinn on 2026-09-25 is **car** (v1), not walker.
  The P2-131b seed change (Riley → walker) only affects fresh seeds; the live demo DB was never reseeded.
  Riley has no dismissal row in the 2026-09-25 session. On a new date Riley has no plan until a guardian change request
  creates one (COPY showed Avery's walker request applies immediately for a future date).

## 5. Serve worktree

/workspace/rideguard-wt-devops-p2131d-serve detached at d448ce9f. npm ci; prebuilds domain, api-client, device-adapters, ui;
services build; rcc, teacher-web, parent-web, delegate-web builds: all exit 0. Dirty next-env.d.ts reverted. No CLAUDE.md.
p2129b-serve untouched.

## 6. COPY rehearsal (disposable PG 18.4 on 127.0.0.1:55433, restored from the dumps; apps on 14000/14100/15173/13002/13003/13004)

All results below are **COPY, not live**.

- Restore: counts equal the live backup counts; schema hashes equal live; copy gate output identical to live.
- 21:14:05 CST 0020 applied to copy rideguard_cloud with psql -X -1 -v ON_ERROR_STOP=1: ALTER TABLE / DO, exit 0.
  Re-apply is a no-op (NOTICE column already exists). Schema diff = only other_method + 3 CHECKs.
  Row counts unchanged (cloud and edge). dismissal_session, audit_event and student_dismissal (excluding other_method)
  content hashes unchanged. other_method non-null rows = 0. Edge schema and data unchanged. Historical …201 active v1,
  Jordan ready_for_pickup v1.
- Apps started 21:14:18 CST, all six 200 by 21:14:24 CST, loopback only. Health re-checked 21:16:56 CST:
  :14000/health 200 persistence pg; :14100/health 200 actuation false; RCC, Teacher (/, /pickup, /classroom), Parent,
  delegate-web 200. /v1/me ×7 PASS.
- Note: the first copy cloud-api start inherited PGOPTIONS=read-only from the operator shell, so writes returned 500
  (run1 logs, 21:15:16–21:15:31 CST). No rows were written. Restarted without PGOPTIONS. The cutover script unsets PGOPTIONS.
- P2-131 flow on NEW synthetic date 2026-12-21 (STANDARD session 82a64d4d-e184-4783-86cb-ac677ae0399b), 21:15:45–21:16:50 CST:
  - create 201, start 200; roster provisioned: Alice, Bob, Jordan, Riley all expected v1.
  - Avery plan change Riley → walker for 2026-12-21: 201 applied. Riley plan = walker.
  - school_admin: Riley dismiss-other-method walker 200 (dismissed_other_method, otherMethod walker).
  - negatives: Riley bus after walker 409 INVALID_TRANSITION; Bob bus with no plan 409 METHOD_MISMATCH; Jordan walker 409 METHOD_MISMATCH.
  - Alice mark-absent 200; revert (recorded_in_error) 200 → expected; mark-absent again 200. Bob mark-absent 200.
  - Jordan car visit 7e213a14-… 201 queued.
  - Jordan staging by classroom_staff …02: **403 CLASSROOM_DENIED** — staff_classroom_assignment has 0 rows on this DB
    (seed-only table; live also 0). Batch staging by RCC worked: batch 78249376 created 201, lock 200, stage 200 → Jordan staging_requested.
  - Close (school_admin) needs reconciliationReportId (uuid) and unresolvedCaseAcknowledgements (array).
    Close with Jordan staging_requested → 409 DISPOSITION_INCOMPLETE (remainingStudents: Jordan).
  - school_admin mark-absent Jordan from staging_requested → 200 absent (visit kept).
    Close → 409 RECONCILIATION_INCOMPLETE: visit assigned_to_batch (cancel_or_complete_required), batch staging (discard_or_complete_required).
  - RCC visit cancel (all_students_non_car) 200 cancelled; RCC batch discard 200 (batch closed).
  - Close 200: session closed v3, closure report ad4d614d-…, counts dismissed_other_method 1, absent 3.
  - Car handoff path (staging ack → ready → handoff → confirm → visit exit → batch close) was NOT completed on the copy
    because of the CLASSROOM_DENIED gap.
  - Parent Today on the copy for 2026-12-21: Riley walker / dismissed_other_method / otherMethod walker; Jordan absent.
    For 2026-09-25: Jordan car ready_for_pickup; Riley car.
- Historical …201 on the copy stayed active v1; Jordan …221 ready_for_pickup v1 throughout.
- Copy audit_event 4 → 15 from the rehearsal writes. Edge counts unchanged.
- Stopped 21:17 CST: rehearsal apps and copy PG stopped; no stray listeners. Live PIDs unchanged, live :4000/health 200,
  live row counts unchanged vs backup.

## 7. Findings / blockers

1. staff_classroom_assignment is empty (live and copy). Teacher classroom_staff …02 cannot acknowledge staging / ready
   (403 CLASSROOM_DENIED). The Teacher-driven car path is blocked on the demo DB unless the assignment is restored
   (seed-only; not done, no DB writes allowed). RCC batch staging still moves students to staging_requested.
2. Live Riley plan on 2026-09-25 is car, not walker (see §4).
3. Live session …201 is not roster-provisioned (P5); use a new session date for P2-131 dispositions. Creating a session is a
   live write and needs Chandra's own authorization.
4. Local main is ahead of d448ce9f (01a64db4). Serving d448ce9f as requested.
5. Close requires reconciliationReportId and unresolvedCaseAcknowledgements in the body (contract behavior, not a defect).

## 8. Files

- live/PREPARED-LIVE-CUTOVER.sh (gated on RG_P2131D_LIVE_AUTHORIZED=CHANDRA_YES; refuses otherwise, exit 2; NOT EXECUTED), live/counts.sh
- DEMO_SCRIPT.md, ../../handoffs/TASK-P2-131d-devops.md
