# TASK-P2-124: RCC reopen Other, competing-session refusal, return-to-class, dispositions, Retain collection

**Status: INTERIM** — waits for Backend **P2-123d** (session uniqueness / reopen Other / return-to-class enforcement). Local only; **not pushed**.

- Owner: RG RCC (web). Worktree `/workspace/rideguard-wt-rcc-p2124`. Branch `task/P2-124-rcc-reopen-return-dispositions`.
- Base (rebased): **b0c8bcd9** (Merge P2-120a: ADR-013 + OpenAPI). Prior base 501fe3e2 remains reachable in history for count-gap comparison.
- Scope: `apps/rcc` only. No server code change, no role widening, no invented endpoints, no binding to message strings. Ports 4000/5173/5432 and the demo untouched. Synthetic data only. QA `tests/acceptance` not edited (pg runner executed as-is). RG-016 and SEC-004 stay open. Chandra decisions 2026-11-07 items 10, 11, 15.

---

## 0. Unit-test count gap (257 vs 305) — BEFORE any other handoff note

**Conclusion: no tests were lost from main.** The apparent gap is different vitest commands / include globs, not a merge drop.

P2-118r2 was merged at 25eea934 and is in base 501fe3e2. Its handoff claimed **305** from `npx vitest run` (full discovery). Early P2-124 reported **257** from `npx vitest run src` (src only, plus P2-124 additions). Those are not comparable.

### Clean throwaway worktrees (same command)

| tip | meaning | `vitest run src` | `vitest run` (full) |
|---|---|---:|---:|
| **7ba4bf7d** | P2-118r2 branch tip | **238** / 25 files | **305** / 34 files |
| **501fe3e2** | main with P2-118r2 merged | **238** / 25 files | **305** / 34 files |
| **b0c8bcd9** | Merge P2-120a (this rebase base) | **238** / 25 files | **305** / 34 files |

Per-file `src/` counts are **byte-identical** across all three tips (25 files, 238 tests). Evidence: `evidence/test-runs/2026-11-07-p2-124-rcc/count-gap/per-file-src-comparison.md` plus raw logs `src-*.txt` / `full-*.txt`.

| count | file |
|---:|---|
| 12 | `src/api/client.test.ts` |
| 5 | `src/api/sse.test.ts` |
| 5 | `src/api/syntheticAuth.test.ts` |
| 2 | `src/lib/adminSections.test.ts` |
| 6 | `src/lib/auditTrail.test.ts` |
| 8 | `src/lib/c3Actions.test.tsx` |
| 10 | `src/lib/dismissalOutcome.test.ts` |
| 5 | `src/lib/eligibility.test.ts` |
| 7 | `src/lib/exceptionAssign.test.tsx` |
| 5 | `src/lib/exceptionBind.test.ts` |
| 9 | `src/lib/exceptions.test.ts` |
| 8 | `src/lib/freshness.test.ts` |
| 14 | `src/lib/p2044Routes.test.tsx` |
| 33 | `src/lib/p2044bProposals.test.tsx` |
| 24 | `src/lib/p2048cOwnerHandoff.test.tsx` |
| 11 | `src/lib/p2048hEligibleOwners.test.tsx` |
| 9 | `src/lib/p2070AckMaxLen.test.tsx` |
| 2 | `src/lib/p2085rNotAssociated.test.ts` |
| 11 | `src/lib/p2096CompletionVerify.test.tsx` |
| 5 | `src/lib/p2096RemainingStudents.test.tsx` |
| 13 | `src/lib/p2096fStageValidation.test.tsx` |
| 16 | `src/lib/p2118r2Followup.test.tsx` |
| 14 | `src/lib/p2118rAlreadyConsumed.test.tsx` |
| 3 | `src/lib/screenState.test.ts` |
| 1 | `src/lib/workspace.test.ts` |

Math: 305 full = 238 `src/` + ~67 realapi tests that `vitest run` also discovers. Nothing present on 7ba4bf7d is missing from 501fe3e2 or b0c8bcd9 under `src/`. **Nothing restored** — loss was never caused by this branch or by main.

This tip after P2-124: `vitest run src` → **258** / 26 files (+20 vs clean base); full `vitest run` with `RUN_ALL_REALAPI=1` → **330** passed | 3 skipped | 3 todo.

---

## 1. P2-120a / ADR-013 code mapping (plain words)

| Code | HTTP | Plain words (RCC copy) | Wired where |
|---|---|---|---|
| **SESSION_DATE_ACTIVE** | 409 | An active session already exists for this school date. | Competing same-date **start** refusal (`sessionStartRefusal.ts` + `NON_CONFLICT_409`). |
| **REASON_EXPLANATION_REQUIRED** | 422 | Other requires a meaningful explanation. | Reopen **Other** path (`sessionClose.ts`; client minLength **3** matches OpenAPI). |
| **STUDENT_UNAVAILABLE** | 409 | Student is not available for car pickup (absent or dismissed another way). | Copy + `NON_CONFLICT_409` (car-pickup routes; dispositions already exclude from release counts). |
| **HANDOFF_ALREADY_CONFIRMED** | 409 | Physical handoff already recorded. | Return-to-class precondition / never offered for `handed_over`. |
| **TAKEOVER_NOT_ELIGIBLE** | 409 | Delegate pass or release can still complete. | Copy + `NON_CONFLICT_409` (guardian-takeover; not RCC-initiated). |

Security N-1 unchanged: `explainServerCode` still appends raw server message in parentheses.

**`INVALID_STATE` is now classed as `NON_CONFLICT_409`** so QA and Security can check it (surfaces as a state refusal, not a stale-conflict banner).

---

## 2. Done on this tip (contract-aligned; server still pending P2-123d)

### Reopen Other (item 11)
- Enum list unchanged + `Other`; Other requires `reasonExplanation` (trim, Unicode length ≥ 3, ≤ 500).
- Client body: `{ expectedVersion, reason: 'Other', reasonExplanation }` + Idempotency-Key.
- Live server on this tip still 422 `VALIDATION` / Unexpected field for `reasonExplanation` → non-pending realapi asserts planner body + that 422; live Other success stays **pending probe C**.

### Competing same-date start (item 15)
- UI refusal copy ready; never offers a replacement session.
- Live server still allows a second same-date start → **pending probe A** (`SESSION_DATE_ACTIVE`).

### Return-to-class (item 15) — **wired to OpenAPI; pending real-API probe**
- P2-120a defines `POST /dismissals/{dismissalId}/return-to-class`.
- Body (exact): `{ expectedVersion, reason, responsibleStaffId }` (`ReturnToClassRequest`).
- Header: **Idempotency-Key** required (OpenAPI `$ref IdempotencyKey`).
- `RETURN_TO_CLASS_ROUTE_IN_CONTRACT = true`; client `returnToClass()` sends expectedVersion + Idempotency-Key.
- UI enables submit when `planReturnToClass` says send (candidate `release_authorized`, roles, reason, staff).
- Live server: route **not implemented** → **pending probe B**. Force: `RCC_EXPECT_P2123D_RETURN=1`.

### Absent / dismissed-another-way as dispositions (item 15)
- Not vehicle releases; block car availability; Advance not offered.

### Hold / Retain (item 10) — **confirmed fine under item 10; permissions unchanged**
- Hold unchanged (optional staff).
- Retain collects reason + responsible staff + safe disposition before POST.
- Roles stay `rcc_operator` / `pickup_staff` only (`userOakRcc`). Neither Hold nor Retain reads as "collected".

---

## 3. PENDING Backend P2-123d

| Probe | Expectation | Status on this tip |
|---|---|---|
| A | 409 `SESSION_DATE_ACTIVE` on competing same-date start | absent → it.todo |
| B | POST return-to-class implements contract | absent → it.todo |
| C | reopen Other + `reasonExplanation` / 422 `REASON_EXPLANATION_REQUIRED` | absent → it.todo |

Force runner: `apps/rcc/scripts/run-pending-p2124-realapi.sh <backend-tip>`.

**Domain flag (unchanged):** domain today does not allow `return_to_classroom` from `release_authorized`. Chandra approved return for committed-not-handed-over. RCC scaffolds that candidate only; Backend/domain must align in P2-123d. Not changed here.

---

## 4. Files
- New: `src/lib/releaseAccounting.ts`, `sessionStartRefusal.ts`, `retainBody.ts`, `returnToClass.ts`, `p2124ReopenReturnDispositions.test.tsx`, `realapi/p2124.realapi.test.ts`, `realapi/p2124pending.realapi.test.ts`, `scripts/run-pending-p2124-realapi.sh`
- Updated: `sessionClose.ts`, `SessionClosePanel.tsx`, `BatchCard.tsx`, `useLiveWorkspace.ts`, `App.tsx`, `serverCodes.ts`, `api/client.ts`, `dismissalOutcome.ts` (+test), `api/oakridge.ts`
- Evidence: this handoff; `evidence/test-runs/2026-11-07-p2-124-rcc/` (incl. `count-gap/`)

---

## 5. Verification (America/Chicago) — follow-up after rebase onto b0c8bcd9

| step | command | start (CT) | result |
|---|---|---|---|
| unit (`src`) | `npx vitest run src` | 15:00:54 CST | 26 files / **258** passed |
| tsc | `npx tsc -p tsconfig.json --noEmit` | 15:00:59 CST | exit 0 |
| build | `npm run build` | 15:01:03 CST | exit 0 |
| vitest full | `RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1 npx vitest run` | 15:01:09 CST | 37 files / **330** passed \| 3 skipped \| 3 todo |
| real-API sql.js | same env, `npx vitest run realapi` | 14:59:16 CST | 11 files / **72** passed \| 3 skipped \| 3 todo (2.56s) |
| throwaway pg | initdb + pg_ctl 127.0.0.1:**45515** | 14:59:25 CST | PostgreSQL up |
| real-API TCP pg | `bash tests/acceptance/p2-108h/rcc-realapi-pg.sh …/realapi-tcp-pg-followup` | 14:59:26–14:59:59 CST | 11 files / **72** passed, overall rc=0 |
| teardown | pg_ctl stop -m fast; rm data | — | port 45515 free; demo 4000/5173/5432 still up (PIDs 440128 / 440227 / 38233) |

### Per real-API file (both drivers)

| file | passed |
|---|---:|
| p2044 | 12 |
| p2048c | 10 |
| p2048h | 11 |
| p2070b | 7 |
| p2096 | 10 |
| p2096f | 6 |
| p2096pending | 2 |
| p2118r | 5 |
| p2118r2 | 4 |
| **p2124** | **4** |
| **p2124pending** | **1** (+ 3 skipped + 3 todo) |
| **total** | **72** passed |

---

## 6. Rollback
`git -C /workspace/rideguard-wt-rcc-p2124 checkout main -- apps/rcc` or remove worktree after confirming no needed commits. No push performed.

## 7. Interim note for Coordinator
Final handoff waits for Backend **P2-123d**. RCC contract wiring + UI + pending probes are ready on this tip; force flags flip todos to assertions once Backend lands.
