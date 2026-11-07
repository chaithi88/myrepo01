# TASK-P2-124: RCC reopen Other, competing-session refusal, return-to-class, dispositions, Retain collection

**Status: FINAL** (Backend P2-123d + P2-116b merged). Local only; **not pushed**.

- Owner: RG RCC (web). Worktree `/workspace/rideguard-wt-rcc-p2124`. Branch `task/P2-124-rcc-reopen-return-dispositions`.
- Base: **585d3e16** (Merge P2-123d; also contains P2-116b / P2-120a / P2-120b).
- Scope: `apps/rcc` only. No server code change, no role widening, no invented endpoints. Ports 4000/5173/5432 untouched. Synthetic only. `tests/acceptance` not edited (pg runner executed as-is). RG-016 and SEC-004 stay open. Chandra decisions 2026-11-07 items **10, 11, 15**.

---

## 0. Unit-test count gap (257 vs 305) — no tests lost

Clean throwaways of `7ba4bf7d` / `501fe3e2` / `b0c8bcd9`: `vitest run src` = **238**/25 identical per-file; `vitest run` = **305**/34. The early 257 vs 305 mixed commands. Evidence: `evidence/test-runs/2026-11-07-p2-124-rcc/count-gap/`.

This tip: `vitest run src` → **261**; full → **338**.

---

## 1. Decision items covered

| Item | What RCC does |
|---|---|
| **10** Retain | Collects reason + responsible staff + safe disposition before POST. Hold unchanged. Permissions unchanged (`rcc_operator` / `pickup_staff`). |
| **11** Reopen Other | Enum + `Other`; field **`reasonExplanation`**; client trim ≥ 10, input ≤ 500; 422 `REASON_EXPLANATION_REQUIRED` mapping. |
| **15** Sessions / return / dispositions | Competing start → 409 `SESSION_DATE_ACTIVE` plain-words refusal. Return-to-class wired to OpenAPI. Absent / dismissed_other_method are non-release dispositions. |

---

## 2. Code mapping (plain words)

| Code | HTTP | Plain words | Use |
|---|---|---|---|
| SESSION_DATE_ACTIVE | 409 | An active session already exists for this school date. | Competing same-date start |
| REASON_EXPLANATION_REQUIRED | 422 | Other requires a meaningful explanation. | Reopen Other too short / missing |
| STUDENT_UNAVAILABLE | 409 | Student is not available for car pickup (absent or dismissed another way). | Disposition routes |
| HANDOFF_ALREADY_CONFIRMED | 409 | Physical handoff already recorded. | Return-to-class on handed_over |
| TAKEOVER_NOT_ELIGIBLE | 409 | Delegate pass or release can still complete. | NON_CONFLICT_409 (takeover) |

**`INVALID_STATE` is classed as `NON_CONFLICT_409`** so QA and Security can check it (refusal banner, not stale-conflict).

---

## 3. Hard real-API probes (no longer PENDING)

| Probe | Result on 585d3e16 |
|---|---|
| **(A)** Second same-date start | **PASS** — 409 `SESSION_DATE_ACTIVE`; plain-words UI helper includes audited-reopen pointer |
| **(B)** Return-to-class | **PASS** — `release_authorized` → 200, `state=expected`, `releasePermissionInvalidated=true`, `release_commit_id` cleared. `handed_over` → 409 `HANDOFF_ALREADY_CONFIRMED` ("Physical handoff already recorded"), nothing written. |
| **(C)** Reopen Other | **PASS** — trim≥10 accepted; 9-char / padded-short / missing → 422 `REASON_EXPLANATION_REQUIRED` |

### Server / contract notes (no UI inventing)

1. **Mismatched `expectedVersion` on return-to-class** returns **409 `VERSION_CONFLICT`** (domain guard). OpenAPI also lists `STALE_VERSION` for the concurrent row-count race; that race was not forced in single-threaded real-API. Both codes are in contract; RCC did not retarget UI to invent STALE_VERSION for the client-mismatch path.
2. **Sibling suites P2-118r / P2-118r2**: second same-date *active* session is impossible under P2-123d. Adapted to Backend’s pattern: secondary session inserted as a **closed fixture** so ALREADY_CONSUMED coverage still runs. Not a contract mismatch.

Contract match confirmed: `reasonExplanation`, ReturnToClassRequest `{ expectedVersion, reason, responsibleStaffId }` + Idempotency-Key, codes above.

---

## 4. Open items

- RG-016 / SEC-004 remain open.
- No staff-list OpenAPI route (Retain/return staff pickers use seeded same-school synthetic ids).
- Domain rebuild on shared `node_modules` host (`/workspace/rideguard`) was required so `@rideguard/domain` dist includes `return_to_classroom` from `release_authorized` (source already had it on 585d3e16; dist was stale).

---

## 5. Verification (America/Chicago) — final on 585d3e16

| step | result | CT |
|---|---|---|
| unit `vitest run src` | **261**/26 | 15:30:56 CST |
| tsc / build | exit 0 | 15:31:00 / 15:31:03 CST |
| full vitest + RUN_ALL | **338**/37 | 15:31:57 CST |
| real-API sql.js | **77**/11 | 15:33:44 CST |
| throwaway pg | 127.0.0.1:**42695** | 15:33:09 CST |
| real-API TCP pg | **77**/11, overall rc=0 | 15:33:10–15:33:43 CST |
| demo ports | 4000/5173/5432 still up | after teardown |

Per real-API file (both drivers): p2044 12, p2048c 10, p2048h 11, p2070b 7, p2096 10, p2096f 6, p2096pending 2, p2118r 5, p2118r2 4, p2124 4, **p2124pending 6** = **77** (no todos/skips for P2-123d).

---

## 6. Rollback
`git -C /workspace/rideguard-wt-rcc-p2124 checkout main -- apps/rcc` or remove worktree. No push performed.
