# TASK-P2-131d — DevOps: refresh local synthetic demo to d448ce9f + migration 0020

Local synthetic / loopback only. Phase 1 prep: Fri Dec 18 2026, 21:11–21:25 CST. Phase 2 live cutover: Sat Dec 19 2026, 02:51–02:52 CST.
Requested by RG Coordinator (ask-6oun6h). Live cutover authorized by Chandra's own direct yes in chat at 02:48 CST:
"Yes, apply 0020 and cut over live to d448ce9f (no live session writes)".

## Phase 2 result: DONE

- 02:51:36 CST: six c8e0662e apps stopped; PG 5432 (PID 58104) left running.
- 02:51:44: quiescent pre-0020 dumps, /workspace/rideguard-backups/2026-12-18-p2-131d/live-pre-0020/ (700/600):
  cloud 61122d59d63b0c6f00bd14d79ff8708e98889509add18f3f0f391adf4721d2ed; edge 3f3bf158826b4c9e4a8cce6c4e1160616186b0de17856c25d7770ce7ce236875.
  pg_restore --list OK; sha256sum -c OK.
- 02:51:47: gate on live 5432 read-only, apps stopped: P0 5/5 OK, P1 0, P3 empty -> PASS.
- 02:51:51: 0020 applied to rideguard_cloud only (psql -X -1 -v ON_ERROR_STOP=1). other_method + 3 validated CHECKs present; edge untouched;
  audit_event 4 -> 4; all 49 cloud / 47 edge row counts unchanged.
- 02:52:01–02:52:05: six apps from /workspace/rideguard-wt-devops-p2131d-serve (d448ce9f) up on 127.0.0.1.

| port | app | listener PID | npm PID |
|---|---|---|---|
| 4000 | cloud-api | 1114661 | 1114548 |
| 4100 | edge | 1114726 | 1114550 |
| 5173 | RCC | 1114672 | 1114552 |
| 3002 | Teacher | 1114725 | 1114554 |
| 3003 | Parent | 1114752 | 1114556 |
| 3004 | delegate-web | 1114768 | 1114558 |

- Health: :4000/health 200 persistence pg; :4100/health 200 actuation false; 5173, 3002 (/, /pickup, /classroom), 3003, 3004 all 200. /v1/me x7 PASS.
- Historical bbbb2222-...201 (2026-09-25) active v1. Jordan ...221 ready_for_pickup v1 on visit ...211. Riley 2026-09-25 plan = car.
  Post-start counts unchanged. No live session writes, no live journey writes; no fresh session date created.
- Known gaps unchanged: staff_classroom_assignment empty (Teacher staging 403 CLASSROOM_DENIED); Riley car on 2026-09-25; ...201 not roster-provisioned.
- Access: localhost only via this computer's desktop browser; not from Chandra's own device; never a public URL.
- Rollback: code-only back to p2129b-serve (c8e0662e); m-db rollback print-only.
- Details: evidence/test-runs/2026-12-18-P2-131d/LIVE_CUTOVER.md, DEMO_SCRIPT.md, ROLLBACK_PLAN.md.

## Phase 1 (prep, not live)

- Backup Fri 21:11:58: cloud 1e2aba357c70844935505ac5365ed432045d9df4c40167d0a1dc52f0c28c5c17; edge 8264dd7ddbfe9a84a4aed538d93e25f88d0fc90be2754d1df410ad3391c6fbb8.
- Gate Fri 21:12:03 PASS. COPY rehearsal (55433 / 14000...) PASS for 0020 and the P2-131 flow on 2026-12-21.

Hard limits honored: loopback only, no push, no product code changes, actuation false, demo helpers unset, PGOPTIONS unset for writes/app start,
no seed/reset/migrate, no AGENTS.md/CLAUDE.md/next-env.d.ts committed, p2129b-serve and other agents' resources untouched.
