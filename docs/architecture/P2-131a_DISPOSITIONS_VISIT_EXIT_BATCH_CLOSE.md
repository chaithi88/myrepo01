# P2-131a — Absent / bus / walker dispositions, visit exit, batch clearing + close (contract design)

| Field | Value |
|---|---|
| Task | P2-131a (RG Architect), from Coordinator Thu 2026-12-03 6:58 PM CT |
| Authority | Chandra message **t529u** (Thu 2026-12-03 6:49 PM CT), **as reported by Coordinator**; standing t461u batch 1–17 (ADR-013), esp. decision 15, items 3, 7, 8, 10, 11 |
| Base | main `ba009a1a` (runtime identical to `a826b8c1`; migration ceiling 0019) |
| Kind | **(b) NEW required behavior, contract ahead of Backend.** Contracts / ADR / docs only. No product code, no migration file. |
| ADR | ADR-014 in `docs/architecture/DECISIONS.md` |
| Scope | Local synthetic. Standard and Enhanced only. No GPS, geofence, hardware or QR bypass. |
| Out of scope | Bus routing, transport logistics, vehicle identification, new custody authority, displays (PRD-006.4), native apps, website, SMS, identity integration, analytics, publishing, cloud, pilot, live hardware. Audit retention, custody, offline policy, old P2-076-Q1/Q2/Q4, QR bypass, delegate-without-QR untouched. SEC-004 stays open. Edge parity deferred (item 8). |

Written Thu 2026-12-03, 7:00–7:15 PM CST (America/Chicago).

---

## 0. What exists today (verified at `ba009a1a`, read-only)

| Fact | Where |
|---|---|
| Domain `mark_absent` only from `expected` / `staging_requested`; `absent` terminal | `packages/domain/src/states/studentDismissal.ts:20-58` |
| Domain `dismiss_other` from `expected`, `staging_requested`, `staging_acknowledged`, `ready_for_pickup`, `release_authorized`, **`held`**; `dismissed_other_method` terminal | same file |
| Only product writer of `dismiss_other` is retain (`pickup_staff`, `rcc_operator`) | `dismissalService.ts` `retainDismissal`; `auth/roles.ts` `DISMISSAL_HOLD_RETAIN_ROLES` |
| No API writes `absent` | grep |
| Visit domain `pickup_resolved --exit--> exited`; no route | `packages/domain/src/states/vehicleVisit.ts:10` |
| Batch domain `exit_authorized --begin_clearing--> clearing --close--> closed` (close needs `physicalExitConfirmed`, else `EXIT_NOT_CONFIRMED`); authorize-exit stops at `exit_authorized` | `packages/domain/src/states/batch.ts`; `batchService.ts` `authorizeBatchExit` |
| authorize-exit moves member visits to `pickup_resolved` only when every bound dismissal is `handed_over` / `absent` / `dismissed_other_method` | `batchService.ts` `resolveVisitsWhenStudentsDone` |
| Session close (school_admin only) requires: every dismissal terminal (`handed_over`/`dismissed_other_method`/`absent`/`held`) else 409 `DISPOSITION_INCOMPLETE`; held needs named staff (409 `HELD_STAFF_REQUIRED`); every visit `exited`/`cancelled` and every batch `closed` else 409 `RECONCILIATION_INCOMPLETE`; case owner + ack | `sessionService.ts` `closeSessionInTransaction` |
| Reopen: `closed → reopened`, school_admin, reason list + `Other`; does not touch dismissals/visits/batches | `sessionService.ts` `reopenSessionInTransaction` |
| Dismissal rows are created **only** per car visit (`INSERT … 'expected'`, 409 `DISMISSAL_EXISTS` if a row exists) and by seed; `startSession` creates none | `visitService.ts` create visit; `db/seed.ts` |
| Car availability guard: any `absent` / `dismissed_other_method` row for the student on the same **school date** → 409 `STUDENT_UNAVAILABLE` | `services/releaseAvailability.ts` `assertStudentAvailable` |
| Classroom scope: `assertAssignedClassroomForStaging` → 403 `CLASSROOM_DENIED` | `classroomAssignmentService.ts` |
| `student_dismissal.state`, `vehicle_visit.state`, `batch.state`, `audit_event.action`, `outbox_event.event_type` are TEXT with **no CHECK** | `database/schema.sql` |
| `pickup_plan.method` CHECK `car|bus|walker`, unique per (school, student, plan_date) | `database/schema.sql` |

Consequence (baseline §2): a session with any car visit cannot be closed through product APIs, and students with no car visit are invisible to close and to Teacher.

---

## 1. Rulings

### R1 — Bus / walker reuse decision: **reuse `dismiss_other` → `dismissed_other_method` + method tag** (Coordinator recommendation adopted)

Reasons:
1. No state-set change: `StudentDismissalState` enum, the close terminal set, the remaining-students list, `assertStudentAvailable`, `mapDismissalToBroad` and every read label keep working unchanged.
2. Decision 15 already names `dismissed_other_method` as the non-vehicle, car-blocking disposition, so the block comes for free through the existing `STUDENT_UNAVAILABLE` path.
3. New states (`dismissed_bus` / `dismissed_walker`) would touch domain, close, three apps, edge parity (deferred) and every exhaustive switch, for no safety gain.

Narrowing on top of the domain (service-level, not a domain edit):
- Allowed source states for the new route are **`expected` and `staging_requested` only** (the same set the domain allows for `mark_absent`). The domain's wider `dismiss_other` set (incl. `held`, `ready_for_pickup`, `release_authorized`) stays reserved for retain. Rationale: from `staging_acknowledged` on the student is already in a car flow; switching method there is a plan change, not a classroom disposition (Q3, fail closed). From `held`, holds remain effective (t529u); retain stays the only path out of `held` (item 10).
- The method is stored on the row (`other_method`, R3) and in the audit/event; a retained row keeps `other_method = NULL` and `hold_disposition = 'retained'`. The two are mutually exclusive.

### R2 — Dismissal rows for students with no car visit: **roster provisioning at session start**

- **Mechanism.** Inside the existing `startSession` transaction, after the guarded `draft|ready → active` UPDATE has written exactly one row (`changes === 1`) and before the `session.started` audit insert, insert one `student_dismissal` row per **active student of the session's school/tenant** (`student.active = true`) that has no row for this session:
  `state = 'expected'`, `version = 1`, `visit_id = NULL`, `other_method = NULL`, canonical ids from the session and student rows.
  Implement as `INSERT … SELECT … WHERE NOT EXISTS (SELECT 1 FROM student_dismissal WHERE session_id = ? AND student_id = s.id)`; the existing `UNIQUE (session_id, student_id)` is the backstop (a unique violation rolls back the whole start).
- **When it runs.** Once, at start. It does **not** run on create (draft), on reopen, on close, on reads, or on a timer. A failure rolls the start back (no half-provisioned active session).
- **Idempotency.** Start itself runs once per session (CAS on status/version; a replayed start returns the stored response). Provisioning is additionally idempotent by `NOT EXISTS` + the unique key, so re-running cannot create a second row per (session, student) — INV-01 unchanged.
- **Car visit creation then binds, not inserts.** When a car visit names a student whose row is `expected` with `visit_id IS NULL`, Backend **binds** it: `UPDATE student_dismissal SET visit_id = ?, version = version + 1 WHERE id = ? AND state = 'expected' AND visit_id IS NULL` (`changes === 1`, else 409 `DISMISSAL_EXISTS`). A row that is `absent` or `dismissed_other_method` → 409 **`STUDENT_UNAVAILABLE`** (decision 15, checked before `DISMISSAL_EXISTS`). A row bound to another visit or in any other state → 409 `DISMISSAL_EXISTS` (unchanged). A student with no row (inactive, or enrolled after start) keeps today's insert path.
- **Audit.** No per-row audit. The existing `session.started` audit (P2-120g) gains one additive afterState key `rosterRowsProvisioned` (integer count). No PII.
- **Decision 15 interaction.** At most one active session per school date, so provisioning happens at most once per school date: a competing start is refused 409 `SESSION_DATE_ACTIVE` **before** provisioning; starting a replacement for a closed dated session is refused (`INVALID_STATE`, "Reopen the existing dated session") **before** provisioning. Reopen reuses the same session and its rows; it never re-provisions or reverts a disposition. The car-availability guard stays school-date wide, so an `absent` / bus / walker row recorded in a session that is later closed keeps blocking car pickup for that date (closed-session dispositions count).
- **Consequences to flag.** (a) Close now sees the whole roster: a car student whose family never arrived stays `expected` and blocks close until held (T42 path) or marked absent — intended (RG-016 "all remaining students have explicit disposition"). (b) Sessions already active before this lands are **not** backfilled (no data migration; fail closed = today's behaviour for those sessions); the P2-131d demo refresh must start a fresh session date. (c) Seed sessions inserted directly as `active` bypass `startSession`; Backend must provision in seed for synthetic sessions it marks active. (d) Existing tests that close a session with unvisited seeded students will see `DISPOSITION_INCOMPLETE` once provisioning lands; Backend updates fixtures, not the rule. (e) Students enrolled or reactivated after start are not provisioned (known limitation; no policy invented).

### R3 — Migration verdict: **an additive `0020` is needed** (specified here, not written)

`database/migrations/0020_p2_131_dismissal_other_method.sql` (Backend P2-131b writes it):

```
ALTER TABLE student_dismissal ADD COLUMN IF NOT EXISTS other_method TEXT NULL;
-- PostgreSQL has no ADD CONSTRAINT IF NOT EXISTS (P2-131s M1 / Q-A6).
-- Use the 0018 `DO $$` / `pg_constraint` guard (0019 itself only shows
-- `ADD COLUMN IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`).
DO $p2_131$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'student_dismissal_other_method_values'
      AND conrelid = 'student_dismissal'::regclass
  ) THEN
    ALTER TABLE student_dismissal ADD CONSTRAINT student_dismissal_other_method_values
      CHECK (other_method IS NULL OR other_method IN ('bus', 'walker'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'student_dismissal_other_method_state'
      AND conrelid = 'student_dismissal'::regclass
  ) THEN
    ALTER TABLE student_dismissal ADD CONSTRAINT student_dismissal_other_method_state
      CHECK (other_method IS NULL OR state = 'dismissed_other_method');
  END IF;
  -- Q-A5 defense in depth (INV-DISP-4). Allows absent rows to keep visit_id
  -- (P2-131a4 ruling 2); forbids a bus/walker tag on a bound car visit.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'student_dismissal_other_method_unbound'
      AND conrelid = 'student_dismissal'::regclass
  ) THEN
    ALTER TABLE student_dismissal ADD CONSTRAINT student_dismissal_other_method_unbound
      CHECK (other_method IS NULL OR visit_id IS NULL);
  END IF;
END
$p2_131$;
```

- Additive only. Re-applying must be a no-op (Q-A6): `ADD COLUMN IF NOT EXISTS` plus the `DO $$` / `pg_constraint` guards above. Never unguarded `ADD CONSTRAINT` (it fails with `42710` on the second apply after the column step is skipped).
- **sql.js cannot `ALTER TABLE ... ADD CONSTRAINT` (Q-A6 / P2-131s M2).** `database/sqlite/schema.sqlite.sql` must declare the same CHECKs as **column-level CHECK** on `other_method` (and the unbound CHECK) in the `CREATE TABLE` (or a rebuilt schema), so the checks are actually enforced on sql.js. PGlite loads the migration file. `schema.sql` mirrors the PostgreSQL form.
- Existing rows are all NULL, so every CHECK holds. No drop, rename, type change, default backfill, index drop or data rewrite.
- "Enum" = the CHECK value set `bus | walker` (TEXT + CHECK, matching `pickup_plan.method`; no PostgreSQL ENUM type, so edge parity is a plain column when item 8 is picked up).
- Nothing else needs schema: visit `exited`, batch `clearing`/`closed`, the new audit actions and event types are TEXT values already allowed.
- Pre-apply check for DevOps/Security (read-only): `SELECT count(*) FROM student_dismissal` succeeds and `information_schema.columns` has no `other_method` yet.

### R4 — PRD-009.1 verdict: **recording dispositions alone does not satisfy PRD-009.1; the row stays Not met / OPEN**

PRD-009.1: "Car pickup, bus, and walker dismissal are supported." Spec 08:19: "Bus and walker dismissals use their **approved method-specific confirmation**."

This contract delivers, once built and tested: a classroom record of bus/walker/absent; no vehicle evidence (PRD-009.3); car pickup blocked; visible to RCC/Teacher/Parent; counted as terminal at close. It does **not** deliver:
1. An **approved method-specific confirmation** of the student actually leaving by bus or on foot. t529u authorized classroom *recording*; it did not approve a bus-side or walker-point confirmation, a confirming role (P2-121a Q-BW2) or receiving staff (Q-BW3, "not added" per baseline). A classroom record made before the student boards is a disposition, not a dismissal confirmation. Whether the classroom record *is* the approved confirmation is Chandra's call (route via Coordinator); this contract does not decide it.
2. Students whose live plan differs or is missing (Q3) cannot be dismissed by bus/walker at all under the fail-closed default.
3. Evidence: Backend P2-131b routes, Teacher P2-131t control, T41 named test on sql.js + PGlite + TCP pg, PRD-009.3 negatives (QA P2-131q, Security P2-131s). None exist yet.

After this wave the row can move at most to **"Partly met — recording/visibility only"** on evidence; **Not met / OPEN** until item 1 is decided and items 2–3 are evidenced. RG-016 stays OPEN regardless (PRD-006.4 displays Blocked).

---

## 2. Operations (contract)

Common to all five operations:
- `X-School-Id` required; `Idempotency-Key` required; bodies are **strict allowlists** (`additionalProperties: false`); any other key → 422 `VALIDATION`, nothing written.
- **Idempotency (existing convention).** `beginIdempotent` / `createIdempotentInTx`: same actor + route + target + key + same body → the stored 200 response, no new audit, no new event, no write; same key + different body → 409 `IDEMPOTENCY_KEY_REUSE`. The record is written in the **same transaction** as the state change, so any refusal or rollback stores nothing. A *new* key against an already-moved row is not a replay: it gets the refusal for the current state (e.g. 409 `INVALID_TRANSITION`), never a silent 200. Disposition replays re-run the role and classroom-scope checks first (as return-to-class does), so a teacher unassigned since gets 403 `CLASSROOM_DENIED`, not the stored body.
- **Write discipline (P2-058 / P2-073 / P2-120f/g).** Pre-checks, then one transaction: re-read row, re-run every check, guarded CAS `UPDATE … WHERE id = ? AND school_id = ? AND version = ? AND state = ?`; `changes !== 1` → 409 `STALE_VERSION` (or `INVALID_TRANSITION` if the row moved to a state the command cannot run from — `dismissalRaceConflict` / `batchRaceConflict`); then audit insert (`insertSuccessAuditEvent`, same transaction) and outbox insert (raw outbox writer with the core forbidden-key check, same transaction). Response is the row re-read inside the transaction.
- **No refusal audits** (Q-C OPEN) and no replay audits.
- **Never** writes `signal_command`, never touches `release_reservation`, `delegation`, `visit_party`, `driver_verification`, `exception_case`, holds, guardian relationships or authority.

### 2.1 Mark absent — `POST /dismissals/{dismissalId}/mark-absent`

| Item | Contract |
|---|---|
| Domain | `mark_absent`: `expected` / `staging_requested` → `absent` |
| Roles | `classroom_staff`, **assigned classroom of the student only**. All other roles 403 `ROLE_DENIED` (P2-131-Q1 OPEN, default). |
| Body | `{ expectedVersion }` (`MarkAbsentRequest`). No reason field: the audit reason is the server constant `marked_absent` (no free text, C9 / NF-28). |
| Session | session status `active` or `reopened`; `closed` → 409 `SESSION_CLOSED`; `draft`/`ready` → 409 `SESSION_NOT_ACTIVE` |
| Effects | `state = absent`, `version + 1`. `visit_id` left as is (never cleared; history kept). Nothing else. |
| Audit | `dismissal.marked_absent` (§3) |
| Event | `dismissal.marked_absent` (`events/dismissal-marked-absent.payload.schema.json`) |
| 200 | `DismissalRow` (state `absent`, no hold detail, `otherMethod` null/absent) |

### 2.2 Bus / walker — `POST /dismissals/{dismissalId}/dismiss-other-method`

| Item | Contract |
|---|---|
| Domain | `dismiss_other`, narrowed: `expected` / `staging_requested` → `dismissed_other_method` |
| Roles | `classroom_staff`, assigned classroom only (P2-131-Q1 OPEN, default) |
| Body | `{ expectedVersion, method: bus \| walker }` (`DismissOtherMethodRequest`). **No vehicle or release fields**: `visitId`, `batchId`, `vehicleId`, `plate`, `licensePlate`, `laneId`, `observationId`, `rfidTag`, `opaqueToken`, `qrPayload`, `presentationId`, `reservationId`, `releaseCommitId`, `delegationId`, `driverPersonId`, `guardianUserId`, `receivingStaffId` (or any other key) → 422 `VALIDATION`. |
| Plan (Q3 OPEN, fail-closed default) | Live `pickup_plan` for (school, student, session `school_date`) must exist **and** `method` must equal the request `method`; else 409 **`METHOD_MISMATCH`**. A row with `visit_id` not NULL (car visit bound) → 409 `METHOD_MISMATCH` (PRD-009.3: bus/walker rows keep `visit_id` NULL). |
| Effects | `state = dismissed_other_method`, `other_method = method`, `version + 1`; `hold_disposition`, `hold_reason`, `retain_*` untouched (NULL). |
| Audit | `dismissal.dismissed_other_method`, reason `dismissed_bus` / `dismissed_walker` |
| Event | `dismissal.dismissed_other_method` |
| 200 | `DismissalRow` with `otherMethod` |

### 2.3 Visit exit — `POST /visits/{visitId}/exit`

| Item | Contract |
|---|---|
| Domain | `exit`: `pickup_resolved` → `exited` |
| Roles | `rcc_operator` (`RCC_OPS_ROLES`, existing visit/batch lifecycle permission). Others 403 `ROLE_DENIED` (incl. `pickup_staff`, `school_admin`, `exception_operator`). |
| Body | `{ expectedVersion, physicalExitConfirmed }` (`VisitExitRequest`). `physicalExitConfirmed: false` → 400 `EXIT_NOT_CONFIRMED` (mirrors authorize-exit's 400 `MOVEMENT_NOT_CONFIRMED`); missing / non-boolean → 422 `VALIDATION`. |
| Preconditions | visit `pickup_resolved`; its batch in `exit_authorized` or `clearing` (held or other → 409 `INVALID_STATE`); every `student_dismissal` bound to the visit is `handed_over` / `absent` / `dismissed_other_method` (re-checked in the transaction; else 409 `BATCH_UNRESOLVED`, INV-07). |
| Effects | visit `state = exited`, `version + 1`. Does **not** change any dismissal, mark anyone collected, or write a signal. No sensor (T15 stays open). |
| Audit / event | `visit.exited` |
| 200 | `Visit` |

### 2.4 Batch begin-clearing — `POST /batches/{batchId}/begin-clearing`

| Item | Contract |
|---|---|
| Domain | `begin_clearing`: `exit_authorized` → `clearing` |
| Roles | `rcc_operator` only |
| Body | `{ expectedVersion }` (`BatchBeginClearingRequest`) |
| Preconditions | batch has no disassociated visit (409 `VISIT_DISASSOCIATED`, same defense-in-depth as authorize-exit) |
| Effects | batch `state = clearing`, `version + 1`. No visit or dismissal change; no signal command. |
| Audit / event | `batch.clearing_started` |
| 200 | `BatchTransitionResponse` |

### 2.5 Batch close — `POST /batches/{batchId}/close`

| Item | Contract |
|---|---|
| Domain | `close`: `clearing` → `closed` (needs `physicalExitConfirmed`) |
| Roles | `rcc_operator` only |
| Body | `{ expectedVersion, physicalExitConfirmed }` (`BatchCloseRequest`); `false` → 400 `EXIT_NOT_CONFIRMED`; missing → 422 `VALIDATION` |
| Preconditions | every member visit `exited` or `cancelled` (else 409 `RECONCILIATION_INCOMPLETE`, the code session close already uses). **Batch close never exits visits** (explicit per-visit exit; P2-121a Q-VX1 option A, the stricter default). |
| Effects | batch `state = closed`, `version + 1`. No signal, no visit/dismissal change. |
| Audit / event | `batch.closed` |
| 200 | `BatchTransitionResponse` |

### 2.6 Integration with the EXISTING session close / reopen (reuse; no new route)

- **No new session route, no change to close preconditions, roles (school_admin only), closure report, reopen reasons or reopen effects.** Close simply becomes reachable: provisioning (R2) makes every roster student visible; Teacher records absent/bus/walker; pickup_staff/rcc_operator hold/retain stay as they are; RCC exits visits and clears/closes batches; school_admin closes.
- Order for a clean close: dispositions → authorize-exit (existing) → visit exit (each) → begin-clearing → batch close → session close.
- **Reopen** (`closed → reopened`) does not revert, re-provision or re-open dispositions, visits or batches. In a reopened session the disposition routes are available (status `reopened`) for any still non-terminal row; in practice there are none, because close required every row terminal, and **Q2** (correction) has no route.
- **Closed sessions**: disposition / exit / batch routes → 409 `SESSION_CLOSED`. Dispositions recorded before close keep blocking car pickup for the date.

---

## 3. Refusal codes and check order

Codes reused unless marked NEW. Each refusal writes nothing and stores no idempotency record.

**Dispositions (2.1, 2.2):**
1. 400 `VALIDATION` (unparseable JSON), 413 `PAYLOAD_TOO_LARGE` — framework.
2. 403 `CROSS_SCHOOL_DENIED` (no active membership at `X-School-Id`).
3. 403 `ROLE_DENIED` (not `classroom_staff`; P2-131-Q1 default).
4. 400 `IDEMPOTENCY_KEY_MISSING`.
5. 409 `IDEMPOTENCY_KEY_REUSE` / stored replay (replay re-runs 8 first).
6. 422 `VALIDATION` — body: unknown key, **any vehicle/release field (bus/walker: "vehicle fields present")**, `expectedVersion` not a positive integer, `method` missing / not `bus|walker` (2.2), `method` present (2.1).
7. 404 `DISMISSAL_NOT_FOUND` (school/tenant scope; non-uuid id too).
8. 403 `CLASSROOM_DENIED` (student's classroom not assigned to the actor).
9. 409 `SESSION_CLOSED` (session `closed`) / 409 `SESSION_NOT_ACTIVE` (`draft`/`ready`) — **closed session**.
10. 409 `VERSION_CONFLICT` — **stale version** at pre-check (`STALE_VERSION` if lost in the transaction CAS).
11. 409 `INVALID_TRANSITION` — **held student** (state `held`: hold stays effective; retain is the only exit, item 10) and any other state outside `expected`/`staging_requested` (incl. already `absent`/`dismissed_other_method`/`handed_over`).
12. (2.2 only) 409 `METHOD_MISMATCH` **NEW** — **plan mismatch**: no live plan for the date, plan method ≠ request method, or row bound to a car visit. Q3 OPEN; fail-closed default.
13. In-transaction: per-student release lock (`lockStudentRelease`, as return-to-class) so a concurrent reserve/commit/return-to-class serialises; re-check 8–12; CAS → 409 `STALE_VERSION` / `INVALID_TRANSITION`.

**Visit exit (2.3):** 1–5 as above with `rcc_operator`; 6 422 `VALIDATION`; 7 400 `EXIT_NOT_CONFIRMED`; 8 404 `VISIT_NOT_FOUND`; 9 409 `SESSION_CLOSED` / `SESSION_NOT_ACTIVE`; 10 409 `VERSION_CONFLICT`; 11 409 `INVALID_TRANSITION` (not `pickup_resolved`); 12 409 `INVALID_STATE` (batch held / not exit-authorized); 13 409 `BATCH_UNRESOLVED` (bound student not terminal); in-tx CAS → `STALE_VERSION`.

**Begin-clearing (2.4):** 1–6 as visit exit; 404 `BATCH_NOT_FOUND`; 409 `SESSION_CLOSED` / `SESSION_NOT_ACTIVE`; 409 `VISIT_DISASSOCIATED`; 409 `VERSION_CONFLICT`; 409 `INVALID_TRANSITION`; in-tx CAS → `STALE_VERSION` / `INVALID_TRANSITION`.

**Batch close (2.5):** 1–6; 400 `EXIT_NOT_CONFIRMED`; 404 `BATCH_NOT_FOUND`; 409 `SESSION_CLOSED` / `SESSION_NOT_ACTIVE`; 409 `VISIT_DISASSOCIATED`; 409 `VERSION_CONFLICT`; 409 `INVALID_TRANSITION` (not `clearing`); 409 `RECONCILIATION_INCOMPLETE` (member visit not `exited`/`cancelled`); in-tx CAS.

"Vehicle fields present" applies to dispositions; visit/batch bodies are allowlists too, so any extra key (incl. `plate`) → 422 `VALIDATION`.

---

## 4. Audit (catalog `packages/contracts/audit/audit-events.p2-131a.json`)

Conventions (P2-120f/g): `audit_event` row in the same transaction as the change, only after the guarded write `changes === 1`; success only (no refusal, no replay); real authenticated actor (`actor_id`); constant snake_case `reason`; canonical ids from DB rows; allowlisted JSON `before_state` / `after_state`; shared `forbiddenPayloadKeys` denylist (identical to P2-120f/g). Required fields: actor (`actor_id`), role (`afterState.actorRole`), time (`recorded_at`), ids (`entity_id`, `session_id`, plus student/visit/batch ids in afterState), from/to states and versions (`beforeState.{state,version}`, `afterState.{state,version}`, `state_version`), reason code. **No free text, no names, no plate, no guardian data.**

| Action | entity | reason | before | after |
|---|---|---|---|---|
| `dismissal.marked_absent` | `student_dismissal` | `marked_absent` | state, version | state, version, studentId, visitId, actorRole |
| `dismissal.dismissed_other_method` | `student_dismissal` | `dismissed_bus` \| `dismissed_walker` | state, version | state, version, studentId, otherMethod, actorRole |
| `visit.exited` | `vehicle_visit` | `visit_exit_confirmed` | state, version | state, version, batchId, physicalExitConfirmed, actorRole |
| `batch.clearing_started` | `batch` | `batch_clearing_started` | state, version | state, version, actorRole |
| `batch.closed` | `batch` | `batch_closed_exit_confirmed` | state, version | state, version, visitCount, physicalExitConfirmed, actorRole |
| `session.started` (amended) | `dismissal_session` | `session_started` | unchanged | + `rosterRowsProvisioned` |

No audit deletion, purge or retention change (decision 3).

## 5. Events (outbox, same transaction)

`dismissal.marked_absent`, `dismissal.dismissed_other_method`, `visit.exited`, `batch.clearing_started`, `batch.closed` — payload schemas under `packages/contracts/events/`, each with `additionalProperties: false`, canonical ids, `actorRole`, `expectedVersion`/`version`, and `const false` effect flags (`releasesStudent`, `clearsHolds`, `resolvesCases`, `grantsGuardianAuthority`, `writesSignalState`). Bus/walker payload has no vehicle fields. SSE snapshot consumers read the row; no new SSE frame type.

## 6. Hard invariants (written into OpenAPI, events and catalog)

- **INV-DISP-1** Recording a disposition never releases a student, clears holds, resolves cases, or grants guardian authority (also: never writes signal, reservation, delegation, verification, party).
- **INV-DISP-2** `absent` and `dismissed_other_method` block car pickup for the school date via the existing 409 `STUDENT_UNAVAILABLE` path (decision 15), including after close; they are not vehicle releases.
- **INV-DISP-3** No audit deletion or retention change.
- **INV-DISP-4** Bus/walker rows carry no vehicle evidence; `visit_id` stays NULL (PRD-009.3).
- **INV-DISP-5** Visit exit and batch close never change a dismissal or mark a student collected; batch close never exits a visit.
- **INV-REVERT-1** (Chandra approval boundary, as reported by Coordinator): a revert never clears a hold, never releases a student, and never re-binds a visit.
- **INV-TERMINAL-VISIT-NO-AUTH** (P2-131a6 / NF-33): an Enhanced authorization write tied to a visit MUST refuse when `vehicle_visit.state` is `cancelled`, `exited` or `pickup_resolved`, with 409 `INVALID_TRANSITION` and zero writes (no reservation, commit, verification, `visit_party` or audit row). The check uses the visit row's state, not a stale `visit_student` or `visit_party` row and not `student_dismissal.visit_id`. A stale link while the dismissal is unbound MUST NOT authorize the write.



## 7. Status mapping (Teacher / RCC / Parent)

| Row | Teacher (`domainOutcomeLabel`) | RCC (`dispositionTagLabel`) | Parent `broadStatus` / `dismissalState` | Parent additive |
|---|---|---|---|---|
| `absent` | Absent | Absent (disposition; not a vehicle pickup release) | `other` / `absent` (unchanged) | — |
| `dismissed_other_method` + `otherMethod: bus` | Bus (recorded; not a vehicle pickup) | Bus (disposition; not a vehicle pickup release; not collected) | `other` / `dismissed_other_method` (unchanged) | `otherMethod: bus` |
| … + `walker` | Walker (recorded; …) | Walker (disposition; …) | `other` / `dismissed_other_method` | `otherMethod: walker` |
| … retained (`disposition: retained`, `otherMethod` null) | Retained / other method (not collected) — unchanged | unchanged | unchanged | `otherMethod` null |

Item 7: existing `parentStatus`/`broadStatus` meanings are not redefined; `otherMethod` is additive (`ParentTodayChild.otherMethod`, `DismissalRow.otherMethod`). Labels are suggestions for app owners; wording is theirs.

## 8. Acceptance criteria (for Backend/QA/Security)

1. Start provisions exactly one `expected` row per active student; replay or second start writes none; car visit binds the provisioned row (version + 1); absent/bus/walker row → visit create 409 `STUDENT_UNAVAILABLE`.
2. classroom_staff (assigned) can mark absent from `expected`/`staging_requested`; unassigned 403 `CLASSROOM_DENIED`; `school_admin` may also record (P2-131-Q1 approved, required `reasonCode`); pickup_staff/rcc_operator 403 `ROLE_DENIED`.
3. bus/walker with matching live plan → `dismissed_other_method` + `otherMethod`; mismatch, no plan, or bound visit → 409 `METHOD_MISMATCH`; any vehicle field → 422 `VALIDATION`; `visit_id` stays NULL (T41, PRD-009.3).
4. `held` → 409 `INVALID_TRANSITION`, hold unchanged; closed session → 409 `SESSION_CLOSED`; stale → 409 `VERSION_CONFLICT`.
5. After absent/bus/walker: reserve/commit/handoff/confirm → 409 `STUDENT_UNAVAILABLE` (also after session close).
6. Visit exit only from `pickup_resolved`, rcc_operator, `physicalExitConfirmed: true`; batch begin-clearing then close; close refused while a member visit is not `exited`/`cancelled`.
7. A session with car visits, absent, bus and walker students closes through product APIs only (no SQL), closure report lists every student.
8. Exactly one audit row and one outbox row per successful transition, none on refusal or replay; payloads pass the denylist; no signal command written by the new routes.
9. Replay with same key → stored 200, no new audit; same key different body → 409 `IDEMPOTENCY_KEY_REUSE`.
10. Reopen leaves dispositions, visits and batches unchanged.
11. Three drivers (sql.js, PGlite) + canonical TCP pg; `0020` additive check.

## 9. Questions formerly OPEN — P2-131-Q1, Q2, Q3 now approved

**Authority:** Chandra, 2026-12-03 7:47 PM CT, as reported by Coordinator (t529s2288). These replace the fail-closed defaults that shipped in P2-131a.

| ID | Status | Ruling in this contract |
|---|---|---|
| **P2-131-Q1** | **Approved** | `school_admin` may also record absent / bus / walker, school-scoped, and **must** send a closed `reasonCode` (`parent_contacted_school`, `school_record`, `classroom_report`, `other_documented`). `classroom_staff` stays limited to assigned students; `reasonCode` is **optional** for them (as-built Backend `1902b424` has no reason field and does not require one). `rcc_operator` stays 403 `ROLE_DENIED`. Audit stores `actorRole` and, when present, `staffReasonCode`. |
| **Q2** | **Approved** | `school_admin` may revert `absent` / `dismissed_other_method` to `expected` via `POST /dismissals/{id}/revert` while the session is `active` or `reopened`. Closed `reasonCode` required (`recorded_in_error`, `plan_changed`). History is a new transition plus audit, never a deletion. Refused if any release exists for that student on that school date (409 `INVALID_STATE` + `details.blockers`, not `ALREADY_CONSUMED`). Never grants pickup authority; never revives a cancelled visit. |
| **Q3** | **Approved** | A method that differs from the live plan, or no plan, is 409 `METHOD_MISMATCH`. The fix is the existing plan-change flow. A row bound to a car visit is also `METHOD_MISMATCH`. Absent is not plan-checked. |

**Still OPEN (fail-closed defaults stand):** Q4 / PRD-009.1 (R4; whether spec 08:19 counts as approved method-specific confirmation — Not met / OPEN), Q-VC1, Q-VC2 (= Q-A1), Q-LBL1, Q-A2/Q-C4, Q-A3, **Q-A15** (breadth of "any release"; contract ships the fail-closed default in §13), **Q-C10** (extra revert safeguards; asked of Chandra separately — Q2 stays approved with none added). Untouched: audit retention, custody, offline, old P2-076-Q1/Q2/Q4, QR bypass, delegate-without-QR, SEC-004, edge parity (Q-A9).

**Q2 remains exactly as approved** (table above). This wave adds no extra safeguards (no second actor, no notification, no time window, no visible "reverted-from" mark). Q-C10 is pending and is not added here.


---

## 10. P2-131a4 rulings 1 and 2 (RCC live run vs Backend `1902b424`)

Evidence read read-only from RCC worktree `/workspace/rideguard-wt-rcc-p2131r/evidence/test-runs/2026-12-03-p2-131r-rcc/live-1902b424/` (all green; 13/13 forced pending, sql.js and TCP pg). That tree was **not** on local main when this branch started (main was `d19d2222` / later `9eda4401`); cited as RCC's live run against Backend `1902b424`, as reported by Coordinator.

### 10.1 P2-131a4 ruling 1 — check precedence: **state before plan. Matches the contract. No Backend change.**

RCC observed: `dismiss-other-method` on a `ready_for_pickup` row bound to a visit returns **409 `INVALID_TRANSITION`**, not `METHOD_MISMATCH`.

That is what P2-131a already specified. OpenAPI `/dismissals/{dismissalId}/dismiss-other-method` **Check order** lists `409 INVALID_TRANSITION` (held student or any other state) **before** `409 METHOD_MISMATCH`. The design doc §3 items 11 then 12 say the same. As-built Backend `1902b424` `assertDispositionPreconditions` in `dismissalService.ts` checks `isDispositionSourceState` (throws `INVALID_TRANSITION`) before `assertLivePlanMatchesMethod` (throws `METHOD_MISMATCH`).

This is the intended order: cheaper / more fundamental refusals come first, and a state refusal must not leak whether a plan would have matched. A `ready_for_pickup` student is already in a car flow; switching method there is not a classroom disposition (source states stay `expected` / `staging_requested`).

**Backend P2-131c delta: none for precedence.** Keep the current order.

### 10.2 P2-131a4 ruling 2 — mark-absent on an `expected` row bound to a queued car visit: **succeeds and keeps the binding. Intended. No Backend change.**

OpenAPI effects already say `visitId` unchanged. Domain `mark_absent` allows `expected` / `staging_requested`. The "no-car-visit row" ruling is the opposite direction: an **existing** `absent` / `dismissed_other_method` row refuses a **new** car visit with `STUDENT_UNAVAILABLE`. Marking absent *after* binding does not unbind.

This lines up with P2-131a3 `all_students_non_car`: that cancel reason requires every **bound** student to be `absent` or `dismissed_other_method`. If mark-absent cleared `visit_id`, the visit would have no bound students and could not use that reason. A queued visit is a cancel source; always-blockers do not apply to a fully-absent (or absent+bus/walker) set, so cancel covers that visit cleanly.

**Sibling case:** one bound student is marked absent, another stays `expected`. The visit continues for the expected student. The absent student stays blocked from car release by 409 `STUDENT_UNAVAILABLE` on reserve, both commits, handoff and confirm-physical (decision 15 / INV-DISP-2), including after session close, even though `visit_id` is still set. Later batch or exit on that visit must not release the absent student: exit and batch close never change a dismissal, never mark a student collected, and never write a signal. Exit treats `absent` as a terminal bound state (INV-07), so the visit can exit without treating the absent student as handed over. `all_students_non_car` is refused with `student_not_non_car` while the sibling is still `expected`.

**Backend P2-131c delta: none for this binding.** As-built `markAbsent` already updates only `state` and `version`. Un-absent remains Q2 (now the revert route), not a silent unbind.

## 11. Security review `6638d10b` conditions (Architect)

Source: `evidence/handoffs/TASK-P2-131-security-cancel-discard-review.md` (ACCEPT with conditions of `296ffa27`).

| Condition | Architect action |
|---|---|
| **4.1 / Q-A10a** | Stated in OpenAPI session close, visit cancel effects, this doc and ADR-014: roster reconciliation and session close are driven by `student_dismissal` rows. Leftover `visit_student` rows and `Visit.studentIds` are historical on a cancelled visit and do **not** drive close, roster membership, or the RCC unresolved list. Backend may delete `visit_student` in the same cancel transaction; that is optional tightening. The query rule is mandatory. |
| **4.2 / Q-A10b** | New closed blocker `student_not_expected` (snake_case, after `student_not_non_car`, before `not_disassociated`). A `false_detection` cancel is refused in full with 409 `INVALID_STATE` if any bound student is not still `expected` (including `absent` or `dismissed_other_method`). No partial unbind. Mixed fixture: one expected + one absent. |
| **4.3 / Q-A11** | OpenAPI discard check order now requires an in-transaction membership re-read and re-check (`allMemberVisitsCancelled`) before CAS. |
| **4.2-adjacent / Q-A10c** | Attribution for `false_detection` unbind is the single `visit.cancelled` audit/event (`studentCount`, `unboundDismissalCount`). No per-dismissal audit and no student ids. |

Left for others: P2-131s probes in review §7 and plan §12 (including C-VC1..3); Backend implements 4.1–4.3; no matrix rewrite of the four accepted cancel/discard rows (Security said none required).

## 12. P2-131s Q-A1 through Q-A11 (plan `9eda4401`)

Answers for Coordinator. Policy questions are OPEN with a fail-closed default; I did not decide policy.

| ID | Kind | Ruling or OPEN default |
|---|---|---|
| **Q-A1** | OPEN (policy; overlaps **Q-VC2**) | A `pickup_resolved` visit in a `held` batch, a batch mixing cancelled and live visits, or a visit with a **held** student still has no new terminal path. Fail-closed default (P2-131a5 tightens the contract to match this): session stays unclosable; `RECONCILIATION_INCOMPLETE.details` names the visit and batch with `hold_resolution_required`; discard of a `held` batch is 409 `INVALID_TRANSITION`; cancel of a visit in a `held` batch is 409 `INVALID_STATE` / `batch_held`; cancel of a held-student visit stays `student_held`; exit keeps refusing a held or unresolved batch. RCC `NOT_OFFERED` for discard and for cancel/exit inside a held batch is **correct**. Existing hold/retain / return-to-class must be used first where they already apply. No force-close, no cancel-from-held, no discard-from-held, and no held-batch exit until Chandra answers Q-VC2. Question for Chandra: what is the sanctioned route (retain, a defined hold-resolution workflow, or school_admin force-close with a closed reason)? |
| **Q-A2** | Technical mitigation + OPEN (policy = **Q-C4**) | After P2-131-Q1, `school_admin` can record a disposition for any student of the school, including a row with no assigned or a reassigned classroom — so "can never be recorded" is no longer true for the unstaffed-classroom case. Fail-closed for deactivated / withdrawn students: the provisioned row **stays** and still blocks close until a disposition is recorded (`school_admin` can record one). No close override, no auto-exclude, no new "excused" disposition until Chandra answers Q-C4. Question for Chandra: (a) admin must record a disposition [default]; (b) inactive students auto-excluded at close with audit; (c) an "excused" disposition? |
| **Q-A3** | OPEN (policy) with a contract fail-closed default | Should driver-verification, QR validate, presentation mint (and renew), and guardian-arrival also refuse 409 `STUDENT_UNAVAILABLE`? Fail-closed default, written as (b) NEW in OpenAPI: **yes**. They are steps toward a car pickup; nothing is written. No override. Question for Chandra: confirm this widening of decision 15, or keep the block on reserve/commit/handoff/confirm only? |
| **Q-A4** | Technical + interaction with Q2 | A disposition recorded while a reservation or commit already exists **does not touch** `release_reservation` (INV-DISP-1: recording never clears a grant). The pass stays committed-but-unusable; every use point refuses `STUDENT_UNAVAILABLE` (and Q-A3 default). **Interaction with revert:** Q2 revert is refused with 409 `INVALID_STATE` (`release_committed` / `release_reservation_exists` / `already_released_on_date` (Q-A15 also expired, invalidated, and QR-validate rows)) — staff cannot revert in order to make that pass usable again. Auto-invalidation like return-to-class is not added (that would be a new clear of a grant). OPEN only if Chandra wants invalidation; default is leave the pass unusable and refuse revert. |
| **Q-A5** | Technical | Yes: add `CHECK (other_method IS NULL OR visit_id IS NULL)` to 0020 (INV-DISP-4). This still allows an **absent** row to keep `visit_id` (ruling 2). Mutual exclusion with `hold_disposition` is already implied by the state CHECK (`other_method` only when `dismissed_other_method`). Specified, not written. |
| **Q-A6** | Technical | 0020 must be idempotent: `ADD COLUMN IF NOT EXISTS` (0019 style) and `DO $$ IF NOT EXISTS (SELECT 1 FROM pg_constraint ...) THEN ADD CONSTRAINT` (0018 style; 0019 has no CHECK to copy). Unguarded `ADD CONSTRAINT` is forbidden. **sql.js cannot ADD CONSTRAINT**; `schema.sqlite.sql` must carry the CHECKs as column-level CHECKs. |
| **Q-A7** | Technical | `rosterRowsProvisioned` is the count of rows **actually inserted by this start invocation**. A replay or second start that writes none reports `0`. It is not the active roster size. |
| **Q-A8** | Technical (matrix) | Explicit default-deny rows added for every other catalogued role × the seven routes plus revert, in the separate access-matrix commit, flagged for Security review. S1 oracle must also treat `school_admin` as allowed on the two record routes (required `reasonCode`) and on revert. Enforcement labels stay `specified-not-built` / `API-required` until P2-131s flips them. |
| **Q-A9** | Technical (scope) | Edge parity stays deferred. No edge path is authorized to write dispositions, exits, cancels or discards. Backend must confirm none does (UNVERIFIED here). If one is found, it is out of contract and must not ship these transitions without the same guards. |
| **Q-A10** | Technical (done in this wave) | (a) close/roster/unresolved read `student_dismissal` only; `visit_student` / `Visit.studentIds` are historical. (b) `student_not_expected`; whole cancel refused; no partial unbind. (c) one `visit.cancelled` audit/event with `studentCount` and `unboundDismissalCount`; no per-row dismissal audit and no student ids. |
| **Q-A11** | Technical (done in this wave) | Discard check order requires in-transaction membership re-read and re-check before CAS. |


## 13. P2-131a4b — revert route, Q-A12 through Q-A15 (Coordinator 7:58 PM CT)

**Authority:** Coordinator 2026-12-03 7:58 PM CT, folding Security's revised plan `e7cd2fe4` (`docs/security/P2-131s-recheck-plan.md`, read-only). Fail-closed technical defaults. Product-policy breadth is marked OPEN with the default that ships in this contract. Q2 is not re-opened.

### Revert route (adopted)

The contract path is `POST /dismissals/{dismissalId}/revert` (`operationId: revertDismissalDisposition`). That is Security's placeholder `POST /v1/dismissals/{id}/revert`. OpenAPI paths in this repo omit the `/v1` prefix (cloud-api serves `/v1/...`), same as every other dismissal route. Adopted as-is; no alternate path.

### Q-A12 — teacher vs school_admin record payloads: **same schema**

`MarkAbsentRequest` and `DismissOtherMethodRequest` are one shared schema per route for `classroom_staff` and `school_admin`. `reasonCode` is the same closed `DispositionReasonCode` enum (`parent_contacted_school`, `school_record`, `classroom_report`, `other_documented`). It is optional in the schema so existing classroom fixtures and as-built `1902b424` `{expectedVersion}` bodies stay valid. The service requires it for `school_admin` (422 `VALIDATION` if omitted or not in the enum). `classroom_staff` may omit it; if they send one, it must be in the same enum. There is no second body type.

This is a technical confirmation of the P2-131-Q1-approved contract, not a new product policy.

### Q-A13 — revert of an absent row still bound to a visit: **refuse while the visit is live**

Fail-closed default: if `visit_id` is set and the visit is still live (not `cancelled` or `exited`, or the visit is missing), revert is 409 `INVALID_STATE` with blocker `visit_binding_live`. Nothing is written. Staff must cancel the visit first (or it must already be `exited`). After `all_students_non_car` (visit `cancelled`; the dismissal `visit_id` may still be set because cancel leaves those rows untouched), revert is allowed and **clears** `visit_id` to NULL. After `false_detection` the student is already `expected` — revert is 409 `INVALID_TRANSITION`.

This **overrides** the P2-131a4 "keep a live detected..loading binding" effect. A successful revert always leaves `visit_id` NULL. A revert never writes a new `visit_id`.

### Q-A14 — revert of a retained or held student: **refuse**

Security's default, adopted. Source states are `absent`, or `dismissed_other_method` with `other_method` in {`bus`,`walker`} only. `held`, retained (`dismissed_other_method`, `other_method` NULL, `hold_disposition` `retained`), and `handed_over` are 409 `INVALID_TRANSITION`. Zero writes. A revert never clears a hold.

### Q-A15 — "any release" defined (fail-closed default; **OPEN** for Chandra)

Default that ships in this contract: any of the following rows for that student on that school date (any session of that school), **whatever its status**, including live, expired, invalidated, consumed or committed, counts as a release and blocks revert with 409 `INVALID_STATE`:

- any `release_reservation` row (`release_reservation_exists`; replaces the earlier live-only `release_reservation_live` on this route);
- any release commit (`release_committed`: dismissal or reservation `release_commit_id`, including after return-to-class invalidation);
- any physical handoff / `handed_over` / confirm-physical row (`physical_handoff_recorded`);
- any authorize-release / `release_authorized` artefact;
- any successful QR validate / `visit_party` row (Coordinator listed this; `qr_presentation_validated`);
- `already_released_on_date` as a catch-all for any other same-date handover artefact;
- `student_held` if a hold is present (in addition to the Q-A14 source-state refusal).

This is tighter than visit-cancel's live-only reservation blocker, and tighter than the P2-131a4 revert text. It reaches beyond a purely technical reading of "any release" (expired / invalidated / QR-validate-only may be product policy). **OPEN for Chandra:** if a narrower reading is wanted (for example excluding expired or invalidated reservations, or QR-validate-only with no reserve), say so; until then the fail-closed default stands.

### INV-REVERT-1

A revert never clears a hold, never releases a student, and never re-binds a visit. It never grants pickup authority, never writes `hold_*` / `retain_*` / `held_responsible_staff_id` / `invalidated_*` / `release_commit_id`, never sets `visit_id` to a visit, and never writes a signal.

### Q2 / Q-C10

Q2 is written **exactly as approved**. This wave adds no extra safeguards: no dual control, no second actor, no notification to teacher or guardian, no time window, no visible "reverted-from" mark. **Q-C10 pending.** Whether reverts need any of those is being asked of Chandra separately.

### Acceptance additions (Backend / QA / Security)

14. Q-A12: one body schema; `school_admin` 422 without `reasonCode`; `classroom_staff` may omit it.
15. Q-A13: revert of an absent row bound to a live (queued / loading / etc.) visit is 409 `INVALID_STATE` / `visit_binding_live`, zero writes. After the visit is cancelled, revert 200 and `visitId` is null. A revert never re-binds.
16. Q-A14: revert of `held`, retained, or `handed_over` is 409 `INVALID_TRANSITION`, zero writes; the hold stays.
17. Q-A15: expired, invalidated, and consumed reservations, plus a QR-validate `visit_party` row with no reservation, each block revert. No extra Q-C10 safeguard is required or checked.

## 14. P2-131a5 — held batch: no discard, no cancel of member visits (Coordinator 8:19 PM CT)

**Authority:** Coordinator, 2026-12-03 8:19 PM CT, folding RCC P2-131r round 3 (tip `ebeb001f`, built against `d3c97391`). RCC does not offer discard of a held batch, or cancel of a visit inside a held batch, and shows `NOT_OFFERED`. Handoff §10.3 item 4 already said cancel and exit must not be offered as a way out of a hold (Q-A1 / Q-VC2 fail-closed). OpenAPI `discardBatch` had listed `held` among its source states — that inconsistency is removed fail-closed.

### Ruling

1. **`discardBatch`:** `held` is removed from the source states. A held batch is 409 `INVALID_TRANSITION`. Justification: `held` is the batch's own state, and this route already uses `INVALID_TRANSITION` for every other non-source state (`exit_authorized`, `clearing`, `closed`). Discard has no `INVALID_STATE` / `details.blockers` pattern. Nothing is written; the hold is unchanged.
2. **`cancelVisit`:** `student_held` already refused a bound held student (409 `INVALID_STATE`, nothing written, no partial unbind). A visit in a `held` batch can still be in a cancel source state (`assigned_to_batch`, `loading`, etc.). If all of *that* visit's students are absent/bus/walker and none is held, cancel would previously have succeeded. P2-131a5 adds closed blocker `batch_held`. The whole cancel is 409 `INVALID_STATE`, nothing is written, no partial unbind. Justification: the visit *state* is still a valid source, so this is a side-condition blocker like `student_held`, not `INVALID_TRANSITION`.
3. **RCC `NOT_OFFERED` for both is correct.** Q-A1 stays **OPEN**: no terminal path for a held batch; the session stays unclosable; no force-close. `RECONCILIATION_INCOMPLETE.details` uses `hold_resolution_required` for a held batch and for visits in it (not `discard_or_complete_required`, which would imply discard is the way out).

## 15. P2-131a6 — NF-33 terminal visit must not authorize (Coordinator 9:28 PM CT)

**Authority:** Coordinator, 2026-12-03 9:28 PM CT. Source: Security probe ruling `evidence/handoffs/TASK-P2-131bc-security-probe-ruling.md` on main `13e15198`, NF-33 bullet (read-only). Security, QA and Backend files are not edited here.

### Finding (as reported)

After `cancel(all_students_non_car)` + Q2 revert, a cancelled visit could still reserve and commit a release and take a driver verification. Root cause: the Enhanced authorization path never checked visit state (`assertVisitScope` only existence + session; `assertVisitStudentLink` and `resolveRecordedParty` accepted stale `visit_student` / `visit_party` when the dismissal was unbound). `evaluateRevertBlockers` for `qr_presentation_validated` excluded `checkpoint_confirm`, so a guardian-arrival party did not block the revert. `guardianArrivalService` already refused `TERMINAL_VISIT_STATES` (`cancelled`, `exited`, `pickup_resolved`) with 409 `INVALID_TRANSITION`. Regression: probe `C2W-STALE-PARTY` (test V) must flip to PASS.

### INV-TERMINAL-VISIT-NO-AUTH

A visit in `cancelled`, `exited` or `pickup_resolved` refuses every Enhanced authorization write tied to that visit. Code: **409 `INVALID_TRANSITION`**, reused from guardian-arrival / `TERMINAL_VISIT_STATES`. It is already a 409 `ErrorBody` code on these routes (or on sibling state-machine refusals). Check position: after not-found and scope, before student-level checks. Zero writes. Not bypassable through a stale `visit_student` or `visit_party` row while the dismissal is unbound.

### Codes chosen per route

| Route | operationId | Code | Fit |
|---|---|---|---|
| `POST /visits/{visitId}/students/{studentId}/reserve-release` | `reserveVisitRelease` | 409 `INVALID_TRANSITION` | New listing on an existing 409 `ErrorBody` / Conflict response. After `VISIT_SESSION_MISMATCH`, before `VISIT_DISASSOCIATED` / `VISIT_MISMATCH`. |
| `POST /release-reservations/{reservationId}/commit-consumption` | `commitReservation` | 409 `INVALID_TRANSITION` | Same. After the reservation's visit is found (`RESERVATION_VISIT_MISSING` first), before link/party. |
| `POST /delegations/{delegationId}/reserve-release` | `reserveDelegationRelease` | 409 `INVALID_TRANSITION` | `visitId` is required in the body (P2-059a). After visit `NOT_FOUND` / `VISIT_SESSION_MISMATCH`, before (b)/(c) match. |
| `POST /delegations/{delegationId}/commit-consumption` | `commitDelegationConsumption` | 409 `INVALID_TRANSITION` | Second commit. After the reservation's visit is found, before student-level checks. |
| `POST /visits/{visitId}/driver-verifications` | `recordDriverVerification` | 409 `INVALID_TRANSITION` | Added to the existing 409 `ErrorBody`. After 404 visit/session and `ENHANCED_ONLY`, before party binding. Zero writes, no audit row. |
| `POST /qr-presentations/validate` | `validateQrPresentation` | 409 `INVALID_TRANSITION` (not 200 `WRONG_SCOPE`) | Q-A3 already uses 409 `ErrorBody` here for a hard policy refusal with no idempotency record. A terminal visit is the same class. `WRONG_SCOPE` stays the neutral 200 for unknown / out-of-school visits and live-visit binding misses. |
| `POST /visits/{visitId}/guardian-arrival` | `confirmGuardianArrival` | 409 `INVALID_TRANSITION` | **Already contracted** (as-built `TERMINAL_VISIT_STATES`). P2-131a6 pins the check-order position and the invariant. |
| `POST /visits/{visitId}/guardian-takeover` | `guardianTakeover` | 409 `INVALID_TRANSITION` | VisitId-keyed Enhanced write that records a `visit_party`. After 404 / `SESSION_CLOSED`, before student-level checks. |
| `POST /dismissals/{dismissalId}/handoff` | `authorizeHandoff` | 409 `INVALID_TRANSITION` | Path is dismissal-keyed but **requires `visitId`** in the body. The code already exists for dismissal state-machine refusals; P2-131a6 extends it to a terminal visit, after the visit is found, before `NOT_ASSOCIATED`. |
| `POST /dismissals/{dismissalId}/confirm-physical-handoff` | `confirmPhysicalHandoff` | 409 `INVALID_TRANSITION` | Not path-keyed by visitId (body carries `releaseCommitId` only). Same existing code, applied when the visit the row is bound to (`student_dismissal.visit_id`) is terminal, after the dismissal is found and scoped, before `STUDENT_UNAVAILABLE` / `RELEASE_COMMIT_MISMATCH`; **P2-131a10:** not conditional on the commit matching or existing (supersedes "when the commit's visit is terminal"). Unbound row (`visit_id` null): existing order. |

Reads (`GET /visits/{visitId}/students/{studentId}/guardians`) already refuse a terminal visit; unchanged. Claim mint/renew are not visitId-keyed; Q-A3 `STUDENT_UNAVAILABLE` is unchanged and is not this pin.

### Revert blocker, reconciled with Q-A15

New closed blocker **`visit_party_on_cancelled_visit`**: any `visit_party` for that student and school date on a **cancelled** visit, including source `checkpoint_confirm` (guardian-arrival), `qr_validate`, and `guardian_takeover` → 409 `INVALID_STATE`, listed in enum order (after `qr_presentation_validated`, before `already_released_on_date`).

**Q-A15 reconciliation:** `qr_presentation_validated` stays the Q-A15 QR-validate artefact: a `visit_party` with source `qr_validate` for that student and school date (any visit state). It does **not** include `checkpoint_confirm`, matching as-built `evaluateRevertBlockers` and Security's observation. The new blocker is additive, not a narrowing. Q-A15 stays OPEN for Chandra; this NF-33 pin stands independently. Both codes are listed when both apply (QR party on a cancelled visit).

Together with INV-TERMINAL-VISIT-NO-AUTH, either a refused revert (stale `checkpoint_confirm` party) or a 409 on reserve/commit/verify after a revert that had no such party is enough for `C2W-STALE-PARTY` to PASS. Test S (revert after cancel with no party) still expects 200 and a cleared `visit_id`.

## 16. P2-131a8 — Standard-mode handoff guard and NF-30 scope (Coordinator 12:36 AM CT, Sat 2026-12-12)

### 16.1 Standard mode on `authorizeHandoff` / `confirmPhysicalHandoff`: **refuse in every mode**

`15 worded INV-TERMINAL-VISIT-NO-AUTH as "every Enhanced authorization write", and Backend c3 made the two handoff guards Enhanced-only (`requireEnhanced: true`). Ruling: the two handoff routes are the only routes of the ten that exist in Standard, and they refuse a visit in `cancelled`, `exited` or `pickup_resolved` in **Standard and Enhanced alike**.

Technical basis:
- **Standard carries the visit.** `authorizeHandoff` requires `visitId` in the body in both modes and checks association against it (P2-086a "Association (both modes)"). Standard also requires a recorded pickup party on that visit (`recordedPickupEligible`). `confirmPhysicalHandoff` reads the visit stored on the dismissal (`student_dismissal.visit_id`, written by the handoff). So a Standard handoff is a write tied to a visit in the same sense as an Enhanced one.
- **State-machine semantics.** `cancelled` and `exited` are terminal in `vehicleVisit` (no outgoing transition). `pickup_resolved` only goes to `exited`. A cancelled visit is not a live pickup. A `pickup_resolved` visit is reached only when every dismissal bound to it is `handed_over`, `absent` or `dismissed_other_method` (`resolveVisitsWhenStudentsDone`), so no legitimate Standard handoff is pending on it.
- **Reachability.** Cancel is refused while a bound student is `release_authorized`, `handed_over`, held or staging, so a visit cannot be cancelled between handoff and confirm. The window is the NF-33 one: cancel (or exit), then a Q2 revert returns the student to `expected` with `visit_id` NULL while stale `visit_student` / `visit_party` rows remain, and the student can be staged again. In Standard the handoff needs no reservation or commit, so the same stale rows can satisfy association and party eligibility. Standard is therefore not safer than Enhanced here.
- **No legitimate Standard exception found** in OpenAPI, the design doc or ADR-014. No product ambiguity found, so nothing is OPEN.

**INV-TERMINAL-VISIT-NO-AUTH (amended, P2-131a8):** a visit in `cancelled`, `exited` or `pickup_resolved` refuses every authorization write tied to that visit, in **every mode**. For `authorizeHandoff` and `confirmPhysicalHandoff` this holds in Standard and Enhanced; the other eight routes are Enhanced-only by their own mode checks. Code, check position and zero-writes rule are unchanged: 409 `INVALID_TRANSITION` (`Visit is <state>`), after not-found and scope, before student-level checks.

### 16.2 NF-30 scope: the three disposition writes are covered

Rule (Security `evidence/handoffs/TASK-P2-131bc-security-probe-ruling.md` NF-30; `docs/security/P2-131s-recheck-plan.md` :150 and S5-CANON :185; C11 in `docs/security/P2-120f-ruling.md` :59): audit `entity_id`, afterState ids, outbox ids and the idempotency `target` use the canonical lower-case id from the DB row (or the lower-cased path id); a lower-case then upper-case request with the same key and body writes one audit and one idempotency record.

Security's NF-30 text already names revert, mark-absent and dismiss-other-method (idempotency `target` only; they use `row.id` for audit and outbox). Ruling: **covered, lower-case canonical.** Same fix as c3: lower-case a uuid-shaped path id at entry. This does not decide the separate backlog item P2-113 (whether upper-case ids should be refused contract-wide); accepting and canonicalizing is what c3 did for the five visit/batch routes.

Uncovered mutating routes are listed in handoff section 15.3.

### Untouched

Q-A15 (whether `guardian_takeover` counts toward `qr_presentation_validated`): Chandra's open policy question. Left as built; not ruled here.

## 17. P2-131a10 — confirm-physical terminal check keys on the bound visit (Coordinator 1:19 AM CT, Sat 2026-12-12)

**Finding (Teacher `5bcbb253`, live on `d9ec4c6e`):** confirm-physical-handoff on a cancelled visit returned 409 `STUDENT_UNAVAILABLE`, not `INVALID_TRANSITION`, in Standard and Enhanced.

**Cause (read-only, `services/cloud-api/src/services/dismissalService.ts` `confirmPhysicalHandoff` :728-733):** the early terminal guard runs only when `row.release_commit_id && String(row.release_commit_id) === body.releaseCommitId && row.visit_id`. A cancelled visit never has a commit, so the guard is skipped and `assertStudentAvailable` (:734) answers first for an absent / dismissed-other-method student. The in-transaction guard (:787) keys on `visit_id` alone but runs inside `applyTransition`, after `STUDENT_UNAVAILABLE` and `RELEASE_COMMIT_MISMATCH`. Cancel keeps `visit_id` on a bound row that is not `expected` (only `false_detection` unbinds, and only `expected` rows), so the row is still bound to the cancelled visit.

**Ruling (Coordinator option (b)):** INV-TERMINAL-VISIT-NO-AUTH (a6) and the section 15 / a8 precedence put the terminal refusal before `STUDENT_UNAVAILABLE` and `NOT_ASSOCIATED`. The confirm-physical terminal check keys on the visit the row is bound to (`visit_id`), and on any visit the request names. The confirm-physical body names no visit (`expectedVersion`, `releaseCommitId` only), so the bound visit is the only key. If that visit is `cancelled`, `exited` or `pickup_resolved`: 409 `INVALID_TRANSITION` (`Visit is <state>`), zero writes, Standard and Enhanced, before any availability, commit-match or association check. If the row is bound to no visit, the existing order stands.

**Siblings checked (read-only):** `authorizeHandoff` keys on the body `visitId` (:610); `confirmGuardianArrival` and `guardianTakeover` use `assertArrivalContext` on the path visit; `recordDriverVerification`, QR validate and `reserveVisitRelease` key on the path/body visit; `commitReservation` keys on the reservation's visit. `reserveDelegationRelease` and `commitDelegationConsumption` gate the early guard on the delegation matching the student / reservation, which keeps their not-found and mismatch precedence and is not commit keying. No sibling has commit-only keying, so the Backend delta is confirm-physical only.

Backend delta, tests and QA delta: handoff section 17.
