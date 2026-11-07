# TASK-P2-124: RCC reopen Other, competing-session refusal, return-to-class, dispositions, Retain collection

**Status: INTERIM** — waits for Backend **P2-123d** (session uniqueness / reopen Other / return-to-class enforcement). Local only; **not pushed**.

- Owner: RG RCC (web). Worktree `/workspace/rideguard-wt-rcc-p2124`. Branch `task/P2-124-rcc-reopen-return-dispositions`.
- Base (rebased): **e6f0e722** (Merge P2-120b: reopen Other explanation ≥10 trimmed chars). Prior bases: b0c8bcd9 (P2-120a), 501fe3e2.
- Scope: `apps/rcc` only. No server code change, no role widening, no invented endpoints, no binding to message strings. Ports 4000/5173/5432 and the demo untouched. Synthetic data only. QA `tests/acceptance` not edited (pg runner executed as-is). RG-016 and SEC-004 stay open. Chandra decisions 2026-11-07 items 10, 11, 15.

---

## 0. Unit-test count gap (257 vs 305) — no tests lost

P2-118r2 tip `7ba4bf7d` and clean bases `501fe3e2` / `b0c8bcd9` all give **238** on `vitest run src` and **305** on `vitest run` (full). The early 257 vs 305 comparison mixed commands. Per-file evidence: `evidence/test-runs/2026-11-07-p2-124-rcc/count-gap/`. Nothing restored.

This tip: `vitest run src` → **261**; full with `RUN_ALL_REALAPI=1` → **333** passed | 3 skipped | 3 todo.

---

## 1. P2-120b reopen Other validation (this follow-up)

OpenAPI on e6f0e722: `reasonExplanation` minLength 10, maxLength 500, pattern non-whitespace; **server authoritative** after trim ≥ 10 → 422 `REASON_EXPLANATION_REQUIRED`.

RCC client (`resolveReopenReason` / `planSessionReopen`):
- Exact field name: **`reasonExplanation`**
- Input (raw) ≤ 500 Unicode code points → else block
- Trim; empty / whitespace-only → block
- Trimmed length ≥ **10** → else block
- Body sends trimmed `reasonExplanation` with `reason: 'Other'` + `expectedVersion` + Idempotency-Key
- Plain-words messages; code `REASON_EXPLANATION_REQUIRED` (maps to 422 when server enforces)

Unit boundaries: 9 blocked, 10 accepted; padded 9 blocked / padded 10 accepted; 500 accepted / 501 blocked; empty & whitespace-only blocked.

Live server on e6f0e722: `reasonExplanation` still **Unexpected field** (422 VALIDATION) — P2-120b is contract-only. Real-API probes 9-char for `REASON_EXPLANATION_REQUIRED`; falls back to VALIDATION assertion; pending probe C until P2-123d.

---

## 2. P2-120a / ADR-013 code mapping (plain words)

| Code | HTTP | Plain words | Wired |
|---|---|---|---|
| **SESSION_DATE_ACTIVE** | 409 | An active session already exists for this school date. | Competing same-date start refusal |
| **REASON_EXPLANATION_REQUIRED** | 422 | Other requires a meaningful explanation. | Reopen Other (client trim≥10 / max 500) |
| **STUDENT_UNAVAILABLE** | 409 | Student is not available for car pickup (absent or dismissed another way). | Copy + NON_CONFLICT_409 |
| **HANDOFF_ALREADY_CONFIRMED** | 409 | Physical handoff already recorded. | Return-to-class / never for handed_over |
| **TAKEOVER_NOT_ELIGIBLE** | 409 | Delegate pass or release can still complete. | Copy + NON_CONFLICT_409 |

**`INVALID_STATE` is `NON_CONFLICT_409`** (QA/Security callout). Retain collection confirmed OK under item 10; permissions unchanged.

---

## 3. Return-to-class — wired to OpenAPI; pending live

- `POST /dismissals/{id}/return-to-class`; body `{ expectedVersion, reason, responsibleStaffId }` + Idempotency-Key
- `RETURN_TO_CLASS_ROUTE_IN_CONTRACT = true`; UI enables when plan OK
- Live route absent → pending probe B

## 4. PENDING Backend P2-123d

| Probe | Expectation | Status |
|---|---|---|
| A | 409 `SESSION_DATE_ACTIVE` | absent → it.todo |
| B | POST return-to-class | absent → it.todo |
| C | reopen Other / 422 `REASON_EXPLANATION_REQUIRED` (incl. trim&lt;10) | absent → it.todo |

Force: `apps/rcc/scripts/run-pending-p2124-realapi.sh <backend-tip>`.

Domain flag: `return_to_classroom` from `release_authorized` still not in domain; RCC scaffolds that candidate only.

---

## 5. Verification (America/Chicago) — follow-up on e6f0e722 / P2-120b

| step | command | start (CT) | result |
|---|---|---|---|
| unit (`src`) | `npx vitest run src` | 15:06:01 CST | 26 files / **261** passed |
| tsc | `npx tsc -p tsconfig.json --noEmit` | 15:05:54 CST | exit 0 |
| build | `npm run build` | 15:05:57 CST | exit 0 |
| vitest full | `RUN_ALL_REALAPI=1 … npx vitest run` | 15:05:44 CST | 37 files / **333** passed \| 3 skipped \| 3 todo |
| real-API sql.js | `npx vitest run realapi` | 15:06:07 CST | 11 files / **72** passed \| 3 skipped \| 3 todo |
| throwaway pg | initdb + pg_ctl 127.0.0.1:**34381** | 15:06:15 CST | up |
| real-API TCP pg | `rcc-realapi-pg.sh …/realapi-tcp-pg-p2120b` | 15:06:17–15:06:54 CST | **72** passed, overall rc=0 |
| teardown | pg_ctl stop; rm data | — | demo 4000/5173/5432 still up |

Per real-API file (both drivers): p2044 12, p2048c 10, p2048h 11, p2070b 7, p2096 10, p2096f 6, p2096pending 2, p2118r 5, p2118r2 4, p2124 4, p2124pending 1+3skip+3todo = **72** passed.

---

## 6. Rollback
`git -C /workspace/rideguard-wt-rcc-p2124 checkout main -- apps/rcc` or remove worktree. No push performed.

## 7. Interim note
Final handoff waits for Backend **P2-123d**. Client validation matches P2-120b; live enforcement still pending.
