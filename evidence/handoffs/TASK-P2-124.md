# TASK-P2-124: RCC reopen Other, competing-session refusal, return-to-class scaffold, dispositions, Retain collection

- Owner: RG RCC (web). Base: local `main` 501fe3e2 (Merge P2-109f). Branch: `task/P2-124-rcc-reopen-return-dispositions` (local only, **not pushed**). Worktree `/workspace/rideguard-wt-rcc-p2124`.
- Scope: `apps/rcc` only. No server code change, no role widening, no invented endpoint paths, no binding to message strings. Ports 4000/5173/5432 and the demo untouched (`demo-ports-after.log`: PIDs 440128 / 440227 / 38233). Synthetic data only. QA `tests/acceptance` not edited (pg runner executed as-is). RG-016 and SEC-004 stay open. Chandra decisions 2026-11-07 items 10, 11, 15.

## Done (available on main 501fe3e2)

### 1. Reopen dialog — existing list + Other (item 11)
- `REOPEN_REASONS` unchanged; added `REOPEN_REASON_OTHER = 'Other'`.
- Other requires a meaningful explanation (trim non-empty, ≥ 10 Unicode code points, ≤ 500). Blocks submit with `OTHER_EXPLANATION_REQUIRED: …`.
- Audit `reason` body is the explanation (not the word "Other"). Fixed choices still sent as-is.
- `expectedVersion` + Idempotency-Key unchanged (client). `REOPEN_DOES_NOT` copy unchanged (no command replay / no handoff change).
- UI: `SessionClosePanel` shows explanation field when Other is selected.

### 2. Competing same-date session start refusal (item 15) — UI ready; server not on main
- `explainCompetingSessionRefusal` / `isSessionStartRefusal`: `CODE: plain words (server detail)` + pointer to audited reopen; never offers a replacement session.
- `openAndStartSession` catches non-version 409 and surfaces the refusal (not a stale conflict banner).
- `SESSION_DATE_ACTIVE` / `ALREADY_ACTIVE` copy added (P2-114a preferred name); `INVALID_STATE` listed in `NON_CONFLICT_409` so start/close state refusals classify as refusals.
- On this base a second same-date start still **succeeds** (documented gap / pending Backend P2-123d). Probe reports PENDING.

### 3. Return-to-class (item 15) — scaffolded, control disabled
- Candidate: `release_authorized` only (committed, not handed over). Never shown enabled for `handed_over`.
- Collects reason + named responsible staff (same-school synthetic staff options) in a form, but **submit stays disabled**.
- `RETURN_TO_CLASS_ROUTE_IN_CONTRACT = false` — no OpenAPI route on this base; no client POST invented. Gap note names Backend P2-123d.
- After-note: prior release permission invalid; fresh authorization required.

### 4. Absent / dismissed-another-way as dispositions, not releases (item 15)
- `releaseAccounting.ts`: `countsAsVehiclePickupRelease` only `handed_over`; `isNonReleaseDisposition` for absent / dismissed_other_method; `isAvailableForCarPickup` false for those (and held / handed_over).
- Labels updated; BatchCard separate disposition tags; Advance not offered for non-release dispositions.
- Actual `handed_over` releases still count.

### 5. Hold / Retain (item 10) — no permission changes
- Hold unchanged (optional staff; not collected).
- Retain now **collects** reason + responsible staff + safe disposition via `buildRetainDismissalBody` + BatchCard form before POST (was hardcoded). Roles unchanged (`rcc_operator` / `pickup_staff`). Neither reads as collected.
- Staff picker uses seeded same-school synthetic ids (`SAME_SCHOOL_STAFF_OPTIONS`); server still validates. No staff-list route in OpenAPI (gap noted).

### 6. Security N-1 unchanged
- `explainServerCode` still appends raw server message in parentheses. Competing-session helper uses it.

## Scaffolded / PENDING on Backend P2-123d (ETA Sun Nov 8 evening CT)

| Capability | Status on 501fe3e2 | RCC handling |
|---|---|---|
| Competing same-date session start 409 | Not enforced (second start succeeds) | UI + copy ready; `p2124pending` probe → PENDING / it.todo |
| Return-to-class route | Not in OpenAPI | Control disabled "not yet available"; plan never sends |
| Domain `return_to_classroom` from `release_authorized` | Domain today: only ready_for_pickup / held / staging_acknowledged | Flagged conflict — see below |

Force runner: `apps/rcc/scripts/run-pending-p2124-realapi.sh <backend-tip>` (`RCC_EXPECT_P2123D_SESSION=1` / `RCC_EXPECT_P2123D_RETURN=1`).

## Flags / conflicts with earlier approvals (behavior not changed beyond P2-124 scope)

1. **Domain vs Chandra item 15:** domain `studentDismissal.ts` does **not** allow `return_to_classroom` from `release_authorized`. Chandra approved return for committed-not-handed-over. RCC scaffolds for `release_authorized` only and does not invent a route; Backend/domain must align in P2-123d. Not changed here.
2. **Retain UX:** earlier RCC one-click Retain with hardcoded reason/staff/`office_supervised` is replaced by a collect-fields form. Aligns with Chandra item 10 and RetainDismissalRequest (all required). Permissions unchanged.
3. **`INVALID_STATE` in `NON_CONFLICT_409`:** close/start 409 `INVALID_STATE` now classifies as refusal (not stale conflict). More accurate for state refusals; flag if any screen relied on the conflict banner for that code.

## Files
- New: `src/lib/releaseAccounting.ts`, `sessionStartRefusal.ts`, `retainBody.ts`, `returnToClass.ts`, `p2124ReopenReturnDispositions.test.tsx`, `realapi/p2124.realapi.test.ts`, `realapi/p2124pending.realapi.test.ts`, `scripts/run-pending-p2124-realapi.sh`
- Updated: `sessionClose.ts`, `SessionClosePanel.tsx`, `BatchCard.tsx`, `useLiveWorkspace.ts`, `App.tsx`, `serverCodes.ts`, `dismissalOutcome.ts` (+test), `api/oakridge.ts`
- Evidence: `evidence/handoffs/TASK-P2-124.md`, `evidence/test-runs/2026-11-07-p2-124-rcc/`

## Verification (America/Chicago)

| step | command | start | end | result |
|---|---|---|---|---|
| setup | worktree at 501fe3e2; build domain/api-client/device-adapters/ui | 14:48:57 CST | 14:48:57 CST | exit 0 |
| tsc | `npx tsc -p tsconfig.json --noEmit` | 14:51:40 CST | — | exit 0 |
| unit (src) | `npx vitest run src` | 14:54:28 CST | 14:54:34 CST | 26 files / **257** passed |
| build | `npm run build` | 14:54:34 CST | — | exit 0 |
| real-API sql.js | `RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1 npx vitest run realapi` | 14:53:17 CST | 14:53:21 CST | 11 files / **72** passed \| 2 skipped \| 2 todo |
| throwaway pg | initdb + pg_ctl on 127.0.0.1:**35933** (OS-assigned), data /tmp/rg-rcc-p2124-pg | 14:53:40 CST | 14:53:41 CST | PostgreSQL 18.4 |
| real-API TCP pg | `RG_QA_PG_ADMIN_URL=… bash tests/acceptance/p2-108h/rcc-realapi-pg.sh …/realapi-tcp-pg` | 14:53:45 CST | 14:54:23 CST | 11 files / **72** passed, overall rc=0 |
| teardown | pg_ctl stop -m fast; rm data | 14:54:28 CST | 14:54:28 CST | port 35933 free; demo 4000/5173/5432 still up |

Per real-API file (both drivers): p2044 12, p2048c 10, p2048h 11, p2070b 7, p2096 10, p2096f 6, p2096pending 2, p2118r 5, p2118r2 4, **p2124 4**, **p2124pending 1+2todo+2skipped** = 72 passed. P2-123d probes PENDING on both drivers.

Baseline (P2-118r2): unit 305 (full vitest incl. prior realapi mix) / real-API 67 per driver. This tip: src unit **257** (26 files); real-API **72** per driver (+5 from p2124/p2124pending).

## Rollback
`git -C /workspace/rideguard-wt-rcc-p2124 checkout main -- apps/rcc` or remove worktree after confirming no needed commits. No push performed.
