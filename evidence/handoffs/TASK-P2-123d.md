# TASK-P2-123d — sessions and return-to-class

2026-11-07, CST. Local only; synthetic data; no push/merge, demo changes, seed reset, or contract edits.

## Base and commits

Branch `task/P2-123d-session-recovery`, worktree `/workspace/rideguard-wt-backend-p2123d`.
Based on rebased P2-116b runtime tip **472289f5** (itself on **b0c8bcd9**), because recovery reuses that release/party coordination and must compose with takeover. P2-116b later evidence-only tip is **ea8fd822**; not an additional runtime dependency.

- **b2ec0367**: committed failing-first initial repro and raw output.
- **e8643820**: additive migration/domain/API implementation.
- **e7adf465**: closed-date replacement refusal and compatible legacy fixtures.
- **8220c662** -> **b914d6c0**: committed 3-driver failing reserve revalidation test, then repeated check/student lock fix.
- **002e32c1** -> **7052dba2**: committed 3-driver failing lost-ack test, then transactional return command replay.
- **10a8ad3d**: explicit role/school/named-staff/version refusal controls.
- **cc843cef** -> **5ed98afe**: committed 3-driver failing timestamp-tie repro, then explicit old-verification ID invalidation in the atomic return audit. Verification source tip.
- Final evidence/teardown commit follows these commits; see branch log. No earlier history rewritten.

## Implementation / decisions

1. One **operational** session per `(school_id, school_date)`, counting both existing `active` and `reopened` statuses. DB partial unique index makes conflicting starts/reopens atomic. Existing version/state checks retained; competing operational date -> **409 SESSION_DATE_ACTIVE**. A closed dated session must be reopened, not replaced: start refuses **409 INVALID_STATE**, the closest existing frozen code (no new contract code invented).
2. Reopen is school-admin-only, audited, reason is the RCC enum or Other. P2-120b supersedes the initial 3-char brief: `trim(reasonExplanation).length >= 10` for Other, otherwise **422 REASON_EXPLANATION_REQUIRED**. Checks run after role/scope and stored-200 replay, after reason presence/enum, before any session read/write. Invalid input stores no idempotency record. Exact padded fixture `"   ab      "` covered. Original closure reports are retained byte-for-byte; a later close still appends its own report.
3. `absent` / `dismissed_other_method` on the same school-local date, including a closed historical session, refuses **409 STUDENT_UNAVAILABLE** on both reserves, both commits, handoff and physical confirm. Invalidated or unavailable cached reserve/commit/handoff acknowledgments cannot revive permission. Existing closed-session release guard remains (P2-115b).
4. Domain `release_authorized --return_to_classroom--> expected`; `handed_over` stays terminal. Atomic student lock + CAS serialize return versus physical confirm. A physical handoff gives **409 HANDOFF_ALREADY_CONFIRMED**, never cleared. Reason and active named school staff required; roles remain classroom_staff/pickup_staff (classroom assignment enforced for classroom-only actor).
5. Return invalidates all outstanding reservations for that school/session/student/visit; copies the old commit id into new history columns, clears usable commit pointers, stamps invalidation/expires reservations, and audits before/after + actor/time/reason/responsible staff. No grant/history deletion or auto-void. Consumed delegate grant/consumption_commit history stays consumed and old QR cannot revive it. Party timestamp refresh plus an explicit immutable list of old verification IDs in the per-dismissal return audit invalidates old Enhanced verification, even if millisecond timestamps tie (does not invalidate sibling students); fresh guardian authorization/reserve/commit plus fresh verification succeeds. Reserves serialize with return/commit and repeat checks. Return command success is stored transactionally: lost-ack replay has one audit/effect, changed body gets IDEMPOTENCY_KEY_REUSE; physical handoff and staff scope are checked before replay.

## Migration / rollout gate

**0019_p2_123d_session_release_recovery.sql is additive and non-destructive only:**
- `CREATE UNIQUE INDEX IF NOT EXISTS dismissal_session_one_operational_date ... WHERE status IN ('active','reopened')`.
- Two nullable release_reservation columns: `invalidated_release_commit_id UUID`, `invalidated_at TIMESTAMPTZ`.
- SQLite equivalent + old-file additive column registration; PGlite migration registered.
- No migration DROP, DELETE, UPDATE, rewrite, seed repair, or auto-close. Real migrated TCP pg used.
- Synthetic legacy duplicate probes fail index creation on all three drivers **without changing either existing row** (3/3).

**Pending operational preflight:** seeded fixture has no duplicates on all three drivers (`[]`); static seed inserts one Oak operational session. **Live demo duplicate count is NOT verified.** Standing no-touch rule means no demo/rideguard_cloud connection or credential lookup was made. Coordinator must run `DEMO-PREFLIGHT-PENDING.sql` read-only before rollout. Do not apply this index to unreviewed existing demo data; it intentionally fails loud rather than repairing duplicates. No demo migration was applied.

## Contracts / policy alignment

Return route and schemas **already exist in merged P2-120a**: `POST /v1/dismissals/{dismissalId}/return-to-class`, `Idempotency-Key`, request `{expectedVersion,reason,responsibleStaffId}`, response `{dismissalId,state:'expected',releasePermissionInvalidated:true,responsibleStaffId,reason}`. Errors: HANDOFF_ALREADY_CONFIRMED / INVALID_TRANSITION / VERSION_CONFLICT / STALE_VERSION / IDEMPOTENCY_KEY_REUSE; ROLE_DENIED, DISMISSAL_NOT_FOUND, REASON_REQUIRED, RESPONSIBLE_STAFF_REQUIRED / INVALID, VALIDATION. **No route/schema gap and no contract edits.** Runtime aligns instead of cherry-picking contracts.

P2-120b **9f4f27f9** is an explicit dependency for Other trimmed length >=10. Its snapshot validates **253/0**, versus base **252/0**; snapshot matches merged main **e6f0e722** contracts exactly (merge observed 2026-11-07 15:19 CST). Do not ship against older 3-char docs.

**Item 10:** `services/cloud-api/src/auth/roles.ts:52-55` still permits pickup_staff + rcc_operator for Hold/Retain; routes use that constant. No role changes. Documented approval matches code; older contradictory docs remain Architect's flagged issue, not a reason to alter behavior.

**RF-5 scope:** follow P2-120a Q-RF5-D working ruling: invalidate release permission, not auto-void presentation/grant history. Enhanced consumed grant stays unusable; all subsequent pickup stages need fresh checks. Broad ineligibility by-id/replay fail-closed (Q-RF5-A/B, pending Chandra) belongs P2-123c, not claimed closed here. No policy invented for it.

## Security RF-5 E-line mapping (inventory c169e08b)

| E-line | Coverage in this handoff / remaining owner |
|---|---|
| E1/E2 | By-id get/revoke ineligibility: not asserted here; P2-123c fail-closed pending Chandra. |
| E3 | Claim/mint eligibility: not changed here; P2-123c. |
| E4/E5/E7 | `delegated return-to-class preserves consumed grant history; old presentation/reserve/commit cannot revive it`; unavailable-disposition six-usepoint tests; P2-004 revoke-before-commit regression. Broader eligibility P2-123c. |
| E6 | `absent` and `dismissed_other_method` tests + `reserve revalidates disposition after initial availability read`; fresh-guardian recovery. |
| E8 | `return-to-class refuses cached old permission; same visit can obtain genuinely fresh guardian authorization` (old handoff refused, new verification required). Broader eligibility P2-123c. |
| E9 | Standard per-person eligibility is P2-123c, not claimed here. |
| E10 | Same cached-old-permission test; return lost-ack one-effect test. Broad after-ineligibility replay P2-123c (fail-closed pending Chandra). |
| E11 | Both return/recovery tests, delegated history test, explicit exactly-tied-clock test, physical-terminal test, 12-round return-v-confirm race. |
| E12/E13 | P2-116b file re-run 57/57; existing explicit takeover/Q3 behavior unchanged. |
| E14/E15 | Invitation races/acceptance Q5: P2-123a, not asserted here. |
| E16 | NF-14 identity binding: P2-123b, not asserted here. |
| E17 | `return-to-class keeps role/school/named-staff/version checks, no side effects on refusal`; existing suite regressions. |
| E18 | P2-115b file 69/69 including closed historical sessions; no physical handoff erased. |

## Verification

See `evidence/test-runs/2026-11-07-P2-123d/SUMMARY.txt` and raw logs. Initial repro 30 tests /6 pass /24 fail, committed first (2 pass,8 fail per driver). One old race assertion accepted a 404 loser; strengthened to exact [200,409] before claiming a passing race. Final recovery file **20/20 per sql.js, PGlite and real TCP pg**, 60/60. Combined recovery + P2-116b + P2-115b **186/186**.

Real-pg races: 12 competing-start rounds, one competing-reopen pair (both reports retained), 12 return-v-physical-confirm rounds; all exact one success / one409, no erased handoff. Additional P2-108d HTTP TCP pg journey10/10 + 96 same-key-create contention rounds in four tests4/4 (**14/14**, 0 cancelled).

Full-suite progression retained: run1 1324/1212 pass/111 fail/1 skip; run2 1324/1309 pass/14 fail/1 skip; run3 1326/1325 pass/0 fail/1 skip; run4 1330/1329 pass/0 fail/1 skip; run5 1332/1331 pass/0 fail/1 skip. Final adds the tied-clock repro/fix (see SUMMARY). The old failures were incompatible fixtures (multiple operational sessions per date / arbitrary reopen reasons), not relaxed product checks. Test-only adaptations use distinct dates, one shared case-variant session, or explicitly closed historical sessions; existing P2-115b guard assertions/races preserved. Domain unit tests14/14, cloud-api tsc0, base contracts252/0 and P2-120b253/0.

P2-108d first concurrent-file run collided on its own default/shared API port; both attempted runs retained, no demo listener touched. Final used 45328 with `--test-concurrency=1`; 14 pass, no fail/cancel. Historical evidence accidentally generated by the first defaults was restored, not carried into this task.

## Teardown / evidence hygiene

Final completion time, credential scan and resource teardown are recorded in SUMMARY/TEARDOWN. Temporary PG55328 and API45328 only; all task DBs checked; no demo changes. Only task-owned /tmp and this task's node_modules removed after verification; P2-116b dependencies retained as instructed. No credentials in committed evidence (own temp password positive-control scan plus unmasked URL/key/token patterns).
