# P2-121a — RG-016 next-wave proposal (bus/walker, absent, visit exit, batch closure, indoor displays)

**Status:** PROPOSAL ONLY. Not accepted. **RG-016 stays OPEN.** Nothing in this document is authorized for implementation until Chandra approves the choices below (and Coordinator schedules follow-on contract/Backend/app tasks). Local synthetic build only. No contracts, product code, migrations, or other agents' files are changed by this task.

**Source of truth:** Chandra decision batch 1–17, 2026-11-07, as recorded by Coordinator in `/workspace/rideguard-coord/CHANDRA_DECISIONS_2026-11-07.md`. This proposal implements **item 9** (proposal-only remaining RG-016 scope) and must respect **item 15** (sessions & release accounting). Cite as: *Chandra decision N, 2026-11-07, as recorded by Coordinator*.

**Base:** main `501fe3e2`. Branch `task/P2-121a-rg016-next-wave`. Worktree `/workspace/rideguard-wt-architect-prop` (architect worktree was dirty; fresh prop worktree per Coordinator instruction).

**Depends on (read, do not stall):** P2-120a session/accounting contract deltas for decision 15 (one active session per school+date; closed-session releases count; absent / dismissed_other_method block car pickup; return-to-class; commit vs physical handoff). This proposal sketches APIs only; OpenAPI / fixtures stay with Architect contract tasks after approval.

---

## 0. Binding constraints (do not reinterpret)

From *Chandra decision 9, 2026-11-07, as recorded by Coordinator*:
- Proposal only for bus/walker dismissal, absent disposition, visit exit, batch closure, indoor displays — permissions, workflow rules, acceptance criteria, dependencies, estimates.
- **No implementation of unresolved policy. RG-016 stays OPEN.**

From *Chandra decision 15, 2026-11-07, as recorded by Coordinator*:
- At most **one active** dismissal session per school + school-local date; competing start refused atomically.
- This slice: audited reopen of the existing dated session, not a replacement session.
- Actual releases in **closed** sessions still count.
- **Absent** and **dismissed_other_method** do **NOT** count as vehicle pickup releases but remain explicit dispositions and **must NOT leave the student available for car pickup**.
- Document authorization commit vs physical handoff; never weaken duplicate-release protection.

From PRD-009.3 / matrix row PRD-009.3 (`docs/architecture/RG016_ACCEPTANCE_MATRIX.md`):
- **"Bus and walker flows do not borrow vehicle identification as release evidence."** Bus/walker must not use RFID/LPR/vehicle_visit/batch/authorize-exit/QR vehicle binding as proof of release.

---

## 1. Current state at `501fe3e2` (evidence)

Matrix baseline: `docs/architecture/RG016_ACCEPTANCE_MATRIX.md` (assessment as of earlier main; code paths below re-checked at `501fe3e2`).

| Area | Matrix rows | Current state at `501fe3e2` |
|---|---|---|
| Bus / walker dismissal | **PRD-009.1 Not met**, **T41 Not met**, **PRD-009.3 Unverified** | `pickup_plan.method` allows `car\|bus\|walker` (`database/schema.sql:164,180`; `pickupPlanService.ts:34-35`). Plan-change may apply car/walker immediately or send bus to school review (`pickupPlanService.ts:500-562`). **No** dismissal route for bus/walker. Dismissal routes are ack/ready/handoff/confirm-physical/hold/retain only (`routes/register.ts:627-812`). Batch routes are create/lock/stage/authorize-exit/hold (`:439-593`). RCC has no bus/walker product path (matrix PRD-009.1). |
| Absent disposition | **RG-016 Met** (close enforces disposition) but achievability gap | Terminal set includes `absent` (`sessionService.ts:152-156`). Close requires every student in `{handed_over, dismissed_other_method, absent, held}` else 409 `DISPOSITION_INCOMPLETE`. **No API writes `absent`.** `dismissed_other_method` is reachable only via retain (`dismissalService.ts:770+`; matrix PRD-009.1 / RG-016 caveats). |
| Visit exit | Reconciliation gate (RG-016 / A2) | Domain allows `pickup_resolved → exit → exited` (`packages/domain/src/states/vehicleVisit.ts:10-11`). Close requires visits `exited` or `cancelled` (`sessionService.ts:166,520-528`). Batch authorize-exit advances visits at most to `pickup_resolved` via `resolve_pickup` (`batchService.ts:442-463`) and batch to `exit_authorized` (`batchService.ts:486-560`; domain `batch.ts:20`). **No route issues visit `exit` or batch `begin_clearing`/`close`.** |
| Batch closure | Same reconciliation gate | Domain `clearing → close → closed` requires `physicalExitConfirmed` (`packages/domain/src/states/batch.ts:22-23,62-70`). Close session refuses any batch not `closed` (`sessionService.ts:536-542`). **No `POST .../close` (or equivalent) on batches.** |
| Indoor displays | **PRD-006.4 Blocked** (P2-098) | `apps/display` is scaffold + gap tests only (`apps/display/README.md`; `evidence/handoffs/TASK-P2-098.md`). No `display_account` role (`auth/roles.ts` Roles enum has no display). No display OpenAPI path. Staff stand-in can read scoped snapshot; that is not a display product. |

**Decision-15 readiness gap (relevant dependency):** `startSession` (`sessionService.ts:100-138`) does **not** yet refuse a second active session on the same `school_id`+`school_date`. P2-115b `studentDateRelease.ts` blocks a second **vehicle release** (`release_authorized`/`handed_over`/committed reservation) across sessions, but **does not** treat `absent` / `dismissed_other_method` as blocking car pickup — exactly the accounting rule decision 15 now requires. P2-120a is expected to contract that; this wave must implement against it.

---

## 2. Area proposals

Each area: permissions → workflow / state transitions → sketched API/events (**not contract**) → acceptance criteria tied to matrix → open policy questions with recommendation.

### 2.1 Bus and walker dismissal (PRD-009.1, T41, PRD-009.3)

#### Proposed permissions (by role)

| Role | May |
|---|---|
| `school_admin` | Configure bus routes / walker cohorts for a school date (Admin); override method after review; read all. |
| `rcc_operator` | Mark bus/walker cohort "ready to dismiss" and confirm method-specific release for students whose **live plan method** is bus or walker; cannot invent car authority; cannot run vehicle batch/exit as bus proof. |
| `classroom_staff` | Ack staging / ready for assigned classroom students on bus/walker plans (same classroom gates as car). |
| `pickup_staff` | Confirm physical release to bus staff / walker checkpoint **without** vehicle_visit binding; reason + optional named receiving staff. |
| `enhanced_verifier` | **Not required** for bus/walker (no QR/driver ID). 403 if used as substitute vehicle proof. |
| `guardian` | Request plan change to/from bus/walker (existing plan-change rules); no dismiss write. |
| Display / device_adapter | No dismiss write. |

#### Workflow rules (fail closed)

1. **Method source of truth:** live `pickup_plan.method` for `(school, student, school_date)` must be `bus` or `walker` at confirm time. Stale car plan → refuse.
2. **No vehicle evidence:** refuse if the request carries or implies `visitId`, RFID/LPR observation ids, batch id, or QR opaque token as release proof (PRD-009.3). Bus/walker dismissal rows must keep `student_dismissal.visit_id` **NULL** (or clear any accidental bind) and must not create `vehicle_visit` / `batch_visit` membership for that release.
3. **Disposition:** success writes `student_dismissal.state = dismissed_other_method` with method-tagged audit (`bus_dismiss` / `walker_dismiss`), **or** a dedicated terminal if Chandra prefers a new state (see Q-BW1). Under decision 15, this is **not** a vehicle release count, but **blocks car pickup** for the rest of the school date.
4. **Duplicate protection:** same per-student-per-school-date guard as P2-115b / decision 15: after bus/walker dismiss, car commit/handoff/confirm → 409 with the approved "already has a release / not available for car pickup" accounting (exact code via P2-120a).
5. **Session:** only against the single active session for that school date (decision 15). Closed-session bus/walker already recorded still blocks car.
6. **Holds / restrictions / exceptions:** same eligibility refusals as car paths where applicable (active hold, custody restriction, unresolved blocking exception) — method-specific confirmation never bypasses a hold.

#### Sketched API / events (NOT contract)

```
POST /v1/dismissals/{dismissalId}/dismiss-other-method
  roles: rcc_operator | pickup_staff
  body: {
    expectedVersion,
    method: "bus" | "walker",          // must match live plan
    reason: string,                    // required
    receivingStaffId?: uuid,           // optional named bus aide / walker lead
    // FORBIDDEN: visitId, batchId, opaqueToken, observationId, vehicleId
  }
  success: 200 DismissalDto (state dismissed_other_method, visitId null)
  errors (sketch): 409 METHOD_MISMATCH | 409 NOT_AVAILABLE_FOR_METHOD |
                   409 ALREADY_DISPOSED | 422 VALIDATION | 403 ROLE_DENIED

Event (sketch): dismissal.dismissed_other_method
  payload: { dismissalId, studentId, sessionId, method, actorId, requestId }
```

Alternative sketch if Chandra wants separate resources: `POST /v1/bus-runs/{id}/confirm-board` / `POST /v1/walker-groups/{id}/confirm-release` — still no vehicle ids.

#### Acceptance criteria (matrix-tied)

- **PRD-009.1 / T41:** With live plan `bus` (and separately `walker`), an authorized staff caller can move the student to a terminal non-car disposition without creating or requiring a `vehicle_visit`. Acceptance test named/covering T41 on sql.js + PGlite (+ pg when harness allows).
- **PRD-009.3:** Negative tests: request with `visitId` / batch id / QR token → 422/409; RFID/LPR observation cannot alone transition the dismissal; car handoff after bus/walker dismiss is refused.
- **Decision 15:** After bus/walker dismiss, car reserve/commit/handoff/confirm on same school date refused; disposition is visible on remaining-student / close accounting as non-vehicle.
- Close still accepts the student as terminal (`dismissed_other_method` or approved new state).

#### Estimates (rough, after approval + P2-120a codes fixed)

| Owner | Effort |
|---|---|
| Backend | 2–3 d (route, plan match, date guard, audit/outbox, tests ×3 drivers) |
| RCC | 1.5–2 d (cohort list + confirm UX; no vehicle panel reuse) |
| Teacher | 0.5 d (ready/ack copy for bus/walker plans) |
| Display/Design | 0.5 d (method chips; no vehicle plate on bus/walker cards) |
| QA | 1.5 d (T41 + PRD-009.3 negatives + close matrix) |
| Security | 1 d (vehicle-borrow probe, cross-school, replay) |
| Architect contracts | 1 d (OpenAPI + fixtures after approval) |

---

### 2.2 Absent disposition

#### Proposed permissions

| Role | May |
|---|---|
| `school_admin` | Mark absent (Admin or Exception workspace). |
| `rcc_operator` | Mark absent for students still non-terminal in the active session (operational "not here"). |
| `classroom_staff` | Mark absent **only** for assigned classroom (optional; see Q-AB1). |
| `pickup_staff` / verifier / guardian | No. |

#### Workflow rules

1. From non-terminal dismissal states only (`expected` … `ready_for_pickup`; **not** from `release_authorized` / `handed_over` without return-to-class first — return-to-class is decision 15 / P2-120a).
2. Writes `state = absent`, clears any `visit_id` bind for future car attempts or leaves bind but hard-blocks car paths (recommend: clear visit bind + audit).
3. Per decision 15: **does not** count as vehicle release; **does** block car pickup for the school date; still satisfies session-close disposition.
4. Reason required; actor + time audited; optional named confirming staff.
5. Reversal: only via audited correction / return-to-class style flow if later found present — never silent delete of history (decision 15 / item 3 preserving history).

#### Sketched API / events (NOT contract)

```
POST /v1/dismissals/{dismissalId}/mark-absent
  roles: school_admin | rcc_operator [| classroom_staff if Q-AB1]
  body: { expectedVersion, reason, confirmedByStaffId? }
  success: 200 DismissalDto (state absent)
Event: dismissal.marked_absent
```

#### Acceptance criteria

- Matrix **RG-016** achievability: product API alone can produce a closeable session that includes `absent` without SQL edits.
- Decision 15 negatives: student marked absent cannot complete car commit/handoff/confirm same date; absent ≠ `handed_over` in closure counts.
- Retain path unchanged (`dismissed_other_method`); absent is distinct.

#### Estimates

| Owner | Effort |
|---|---|
| Backend | 1–1.5 d |
| RCC | 0.5–1 d |
| Teacher | 0.5 d if classroom mark allowed |
| QA | 1 d (close matrix + car-block) |
| Security | 0.5 d |
| Architect contracts | 0.5 d |

---

### 2.3 Visit exit

#### Proposed permissions

| Role | May |
|---|---|
| `rcc_operator` | Confirm visit exit after batch exit authorization / physical departure (sensor optional later). |
| `pickup_staff` | Confirm exit when acting at curb (same school). |
| Others | No write. |

#### Workflow rules

1. Domain path only: `pickup_resolved --exit--> exited` (`vehicleVisit.ts`).
2. Preconditions: all students on the visit are terminal for **vehicle** purposes (`handed_over`) **or** explicitly non-vehicle terminal that left the visit (`absent` / `dismissed_other_method` with visit unbound) — align with INV-07 spirit; refuse if any student still `release_authorized` without physical handoff (commit ≠ handoff; decision 15).
3. Does not invent handoff; does not clear holds; does not reopen consumed grants.
4. Idempotent re-exit on already `exited` → 200.
5. Required so session close reconciliation can pass without DB surgery (matrix / A2 gap).

#### Sketched API / events (NOT contract)

```
POST /v1/visits/{visitId}/exit
  roles: rcc_operator | pickup_staff
  body: { expectedVersion, physicalExitConfirmed: true }
  success: 200 VisitDto (state exited)
Event: visit.exited
```

#### Acceptance criteria

- After legitimate car handoffs, visit can reach `exited` through API; session close no longer depends on unreachable state.
- Negative: exit while a student on the visit is non-terminal → 409; exit does not mark students handed_over.

#### Estimates

| Owner | Effort |
|---|---|
| Backend | 1 d |
| RCC | 0.5 d |
| QA | 0.5–1 d |
| Security | 0.5 d |
| Architect contracts | 0.5 d |

---

### 2.4 Batch closure

#### Proposed permissions

| Role | May |
|---|---|
| `rcc_operator` | Advance `exit_authorized → clearing → closed` with physical exit confirmation. |
| `school_admin` | Read; optional force-hold only via existing hold route — **not** a silent close. |
| Others | No. |

#### Workflow rules

1. Honor domain: `authorize_exit` already exists; add `begin_clearing` then `close` with `physicalExitConfirmed: true` (`batch.ts`).
2. Close batch only when every member visit is `exited` or `cancelled` (session close already requires batch `closed` + visits reconciled).
3. Closing a batch does not mark students collected; student dispositions remain authoritative.
4. Disassociated visit already blocked at authorize-exit (P2-048a); keep that on close.
5. Unblocks session close reconciliation (matrix RG-016 caveat / A2).

#### Sketched API / events (NOT contract)

```
POST /v1/batches/{batchId}/begin-clearing
  body: { expectedVersion }
POST /v1/batches/{batchId}/close
  body: { expectedVersion, physicalExitConfirmed: true }
Events: batch.clearing_started, batch.closed
```

#### Acceptance criteria

- Product API can take a staged→exit-authorized batch to `closed` with visits `exited`, enabling session close without manual SQL.
- Timeout alone cannot close (`EXIT_NOT_CONFIRMED` preserved).

#### Estimates

| Owner | Effort |
|---|---|
| Backend | 1–1.5 d |
| RCC | 0.5–1 d |
| QA | 1 d (with visit exit) |
| Security | 0.5 d |
| Architect contracts | 0.5 d |

---

### 2.5 Indoor displays (PRD-006.4 / P2-098 BLOCKED)

#### Proposed permissions

| Role | May |
|---|---|
| **New** `display_account` | Read-only staging projection for its assigned school + location/class; SSE subscribe; **all mutations 403**. |
| Staff roles | Must not be required to run a kiosk (P2-098 gap 2). |
| Guardian / delegate | Never. |

#### Workflow rules (from spec 08 + P2-098 unblock list)

1. Seeded synthetic display user bound to school + location/class.
2. Allowlisted projection only: safe student label (policy), state, classroomId, freshness — **no** familyId, vehicleId, plate, photo grid, custody, guardian contact (P2-098 gaps 3–5; spec 08).
3. Freshness banner; clear-after-dismissal; authenticated reconnect; kiosk nav lock where supported.
4. Transport-level delivery ack only; never teacher physical-prep ack (spec 08).
5. Scope: one school + one session (+ classroom assignment when mode is classroom-scoped). Cross-school → 404/403 same as staff stand-in evidence in P2-098.

#### Sketched API / events (NOT contract)

```
GET /v1/displays/{displayId}/staging?sessionId=
GET /v1/displays/{displayId}/events  (SSE)
Response allowlist sketch: {
  displayId, schoolId, sessionId, classroomScope,
  generatedAt, serverTime, recommendedStaleAfterMs,
  students: [{ studentLabel, studentId?, state, classroomId }]
}
```

No mutation routes for this role.

#### Acceptance criteria

- Flip P2-098 gap pins; PRD-006.4 moves from **Blocked** toward evidenced Met after live scoped run on display credentials (not staff stand-in).
- T16 stale display becomes testable end-to-end once UI exists.
- Mutations with display token → 403; guardian token → 403; cross-school → no leak.

#### Estimates

| Owner | Effort |
|---|---|
| Backend | 2 d (role, seed, projection, SSE, OpenAPI, access matrix) |
| Display/Design (M3 app) | 3–4 d (kiosk UI + freshness + clear) |
| QA | 1.5 d (scope/PII/freshness/T16) |
| Security | 1 d (credential, scope, PII) |
| Architect contracts | 1 d |
| RCC/Teacher | 0 (consumers only) |

---

## 3. Cross-cutting dependencies

1. **P2-120a (required first for codes/rules):** one active session/date; absent & dismissed_other_method block car pickup; closed-session releases count; commit vs physical handoff wording; return-to-class invalidation. Bus/walker/absent implementations must call the same date-availability guard, not invent a parallel one.
2. **P2-115b** already enforces one vehicle release/date for commit/handoff/confirm — extend (do not replace) so non-vehicle terminals also block car.
3. **Contracts after approval:** OpenAPI, fixtures, access-matrix rows, event schemas — Architect follow-on (not this proposal commit).
4. **RG-016 / SEC-004 remain open** until matrix Not met / Blocked / Unverified rows are re-evidenced on main.
5. **No G1 expansion; synthetic only** (decision batch header).

---

## 4. Suggested delivery order (after Chandra approval)

1. P2-120a merged (session/accounting contracts + Backend enforcement for decision 15 guards).
2. Absent mark + car-block extension (unblocks close achievability quickly).
3. Visit exit + batch close (unblocks reconciliation).
4. Bus/walker dismiss-other-method (PRD-009.1 / T41 / PRD-009.3).
5. Display account + projection, then display app (PRD-006.4).

---

## 5. Policy decisions still needed from Chandra

Do not invent policy. Each item: options + **recommendation**. Clarifications that block only their slice; unaffected work continues (*process note in decision batch*).

### Q-BW1 — Terminal state for bus/walker
- **A:** Reuse `dismissed_other_method` with audited method tag (`bus`/`walker`).
- **B:** Add new terminal states `dismissed_bus` / `dismissed_walker`.
- **Recommendation: A.** Matches today's retain path and close terminal set; smaller schema/contract change; decision 15 already names `dismissed_other_method` as non-vehicle blocking disposition.
- **Blocks:** final OpenAPI enum and closure-report counters.

### Q-BW2 — Who confirms bus/walker physical release
- **A:** `rcc_operator` or `pickup_staff` (table in §2.1).
- **B:** `rcc_operator` only (remote OK without curb presence).
- **C:** new `bus_aide` role.
- **Recommendation: A.** Reuses existing curb/ops roles; avoid role sprawl in synthetic pilot.
- **Blocks:** role gates and RCC vs Teacher UX.

### Q-BW3 — Receiving staff required?
- **A:** Optional `receivingStaffId`.
- **B:** Required named staff (like hold/retain).
- **Recommendation: A for walker; B for bus** if school practice names a bus aide — default **A** for both in synthetic until school policy exists (D06 still school-owned).
- **Blocks:** 422 vs optional body field.

### Q-AB1 — May classroom_staff mark absent?
- **A:** Yes, assigned classroom only.
- **B:** No — only `school_admin` / `rcc_operator`.
- **Recommendation: B for first slice** (clearer audit; teachers already ack staging). Add A later if Ops wants it.
- **Blocks:** Teacher absent control.

### Q-AB2 — Absent after `release_authorized` but before physical handoff
- **A:** Refuse; require decision-15 return-to-class first (invalidate release permission, then mark absent).
- **B:** Allow absent to supersede `release_authorized` in one step.
- **Recommendation: A.** Preserves commit-vs-handoff documentation and invalidation audit (decision 15).
- **Blocks:** absent transition table.

### Q-VX1 — Auto-exit visits when batch closes?
- **A:** Explicit `POST /visits/{id}/exit` per visit (or bulk by batch with listed ids).
- **B:** Batch close implies visit exit.
- **Recommendation: A** (explicit physical confirmation, matches domain `exit` command and sensor-optional future). Batch close then checks all visits already exited.
- **Blocks:** whether batch close is one or two staff actions.

### Q-ID1 — Display student label
- **A:** First name + classroom only.
- **B:** Initials only.
- **C:** School-configured label template.
- **Recommendation: A for synthetic Oak/Pine; C as config knob later.** Spec 08 forbids full-school photo grids; P2-098 noted missing label policy.
- **Blocks:** projection schema and Privacy review.

### Q-ID2 — Display assignment granularity
- **A:** Per classroom.
- **B:** Per staging zone / lane area (no bay_id — PRD-004).
- **C:** Whole school (discouraged).
- **Recommendation: A** (matches classroom_staff scope evidence and P2-098 classroomScope).
- **Blocks:** seed + assignment admin UX.

---

## 6. Conflicts with 2026-11-07 decisions?

| Check | Result |
|---|---|
| Item 9 proposal-only / RG-016 OPEN | **Aligned** — this doc implements no code. |
| Item 15 one active session/date | **Aligned** — depends on P2-120a; does not propose multiple active sessions. |
| Item 15 absent / dismissed_other non-vehicle but block car | **Aligned** — explicit in §2.1–2.2; notes P2-115b gap to extend. |
| Item 15 closed-session releases count | **Aligned**. |
| Item 15 reopen existing dated session | **Aligned** — bus/walker/absent operate on the one dated session; no replacement session. |
| PRD-009.3 no vehicle borrow | **Aligned** — forbidden fields listed. |
| Item 3 AUD-R retention | **Out of scope here** — see P2-122a. No purge proposed. |
| Item 10 Hold/Retain not broadened | **Aligned** — retain unchanged; bus/walker is separate confirm, not a silent retain broaden. |

**No conflict found** that would require stalling this proposal. Open questions above are clarifications, not contradictions.

---

## 7. Explicit non-goals

- No implementation, migrations, OpenAPI edits, or demo refresh in P2-121a.
- No custody narrative / evidence registry / live hardware / real messaging / G1.
- No claim that RG-016 or SEC-004 closes when this proposal is accepted.
- No auto-deletion of history (item 3).

---

## 8. Sign-off ask

Please approve or adjust: Q-BW1..3, Q-AB1..2, Q-VX1, Q-ID1..2, the role tables, the delivery order, and the dependency on P2-120a. Until then **RG-016 remains OPEN** and **nothing is implemented**.
