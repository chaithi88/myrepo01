# TASK-P2-118r: RCC mapping for 409 ALREADY_CONSUMED (per-date release guard)

- Owner: RG RCC (web). Base: local `main` 98b0ff6b. Branch: `task/P2-118r-rcc-already-consumed` (local only, not pushed).
- Source: contract P2-097s (d1e97e8c), server P2-115b (`services/cloud-api/src/services/studentDateRelease.ts`), Security P2-115s finding (RCC had no mapping).
- Scope: RCC web only. No server change, no role change, no new action / override / retry, no guardian-only route, no exception resolve, ports 4000/5173 and the running demo untouched. Synthetic data only. RG-016 and SEC-004 stay open.

## 1. Was ALREADY_CONSUMED already mapped or used in RCC?
No. `rg ALREADY_CONSUMED apps/rcc` on 98b0ff6b had no hits. Near names (ALREADY_CLOSED, ALREADY_RESOLVED, ALREADY_OWNER, ALREADY_DISASSOCIATED, "restoresConsumedAuthorizations" copy) are unrelated and unchanged.
Before this task an ALREADY_CONSUMED 409 fell through `classifyLiveError` to `conflict` (any unlisted 409), i.e. the wrong "Conflict ... Refresh before retrying" stale banner.

Caveat: in the contract ALREADY_CONSUMED also has other meanings on the commit-consumption routes (reservation already committed; "Grant already consumed"; "A release is already committed for this visit and student"). The RCC never calls those routes (it does not reserve or commit a release; a unit test checks the client has no such path). If a commit call site is ever added to RCC, the generic copy below must be revisited.

## 2. Message (exact)
`SERVER_CODE_COPY.ALREADY_CONSUMED` = `Already released today. This student already has a release on this school date.`

Rendered via `explainServerCode` / `explainAlreadyConsumed`:
- with server detail (what 98b0ff6b sends):
  `ALREADY_CONSUMED: Already released today. This student already has a release on this school date. (This student already has a release on this school date)`
- without server detail:
  `ALREADY_CONSUMED: Already released today. This student already has a release on this school date.`

## 3. Classification
`ALREADY_CONSUMED` added to `NON_CONFLICT_409` → `classifyLiveError` = `refusal`:
error banner with the message, `Last action: ALREADY_CONSUMED → failed`; never `stale` (no "View may be out of date" / "Refresh before retrying"), never `denied`. STALE_VERSION / VERSION_CONFLICT stay `conflict`, ROLE_DENIED stays `denied` (tested).

## 4. Call sites covered (all RCC calls that can return it)
Both are in `useLiveWorkspace.advanceDismissalToHandover` ("Advance handoff (sim)"):
1. `POST /v1/dismissals/{id}/handoff` — `CloudApiClient.handoff` (client.ts:362-370, path :366), called through `handoffOrBlock` (useLiveWorkspace.ts:616).
2. `POST /v1/dismissals/{id}/confirm-physical-handoff` — `CloudApiClient.confirmPhysicalHandoff` (client.ts:372-380, path :376), useLiveWorkspace.ts:625.
3. Commit: no RCC call site (RCC does not reserve or commit).

On either 409 the hook (useLiveWorkspace.ts:633) also sets the per-student `handoffBlocks` text (shown by BatchCard as `handoff-blocked-<id>`); for a `ready_for_pickup` row that disables "Advance handoff (sim)" because a retry gets the same 409 per contract. Hold student stays enabled. The error is rethrown, so `runAction` → `applyError` shows the refusal banner. No automatic retry, exactly one POST.

## 5. Files
- `apps/rcc/src/lib/serverCodes.ts`: copy, NON_CONFLICT_409 entry, `isAlreadyConsumed`, `explainAlreadyConsumed`.
- `apps/rcc/src/hooks/useLiveWorkspace.ts`: catch around the ack/ready/handoff/confirm sequence setting the block, then rethrow.
- `apps/rcc/src/lib/p2118rAlreadyConsumed.test.tsx` (new, 14 tests): mapping, classification, call-site/source checks, BatchCard rendering, full App jsdom flow for call site 1 and call site 2, STALE_VERSION control, no 4000/5173/guardian route. Mutation check: removing `ALREADY_CONSUMED` from NON_CONFLICT_409 makes 4 of them fail.
- `apps/rcc/realapi/p2118r.realapi.test.ts` (new, 5 tests): in-process cloud-api 98b0ff6b, sql.js, OS-assigned port.

## 6. Real-API: can 98b0ff6b produce it? Yes.
- Handoff: session A (STANDARD, date D) real RCC handoff + confirm → handed_over; session B, same school + same date, same student `ready_for_pickup` → RCC handoff = 409 ALREADY_CONSUMED "This student already has a release on this school date"; session-B row state/version/releaseCommitId unchanged; a second try gets the same 409; RCC text and disabled Advance rendered.
- Confirm-physical: the server returns it, but real routes cannot reach it in sequence (session A's release makes session B's handoff refuse first). The guard exists for legacy/pre-fix rows, so the session-B `release_authorized` row with its commit id is inserted test-locally; confirm → 409 ALREADY_CONSUMED, nothing changes, RCC text rendered.
- Control: a different school date is not blocked.
- Multiple active sessions on one date are allowed by startSession (server comment: "unchanged pending Chandra").
- Captured: `p2118r-realapi-messages.log`.

## 7. Runs (apps/rcc; CT from `date`; logs in evidence/test-runs/2026-10-30-p2-118r-rcc-already-consumed/)
| step | command | start | end | result |
|---|---|---|---|---|
| setup | `npm ci` (repo root) | 2026-10-30 17:22:43 CDT | 17:22:56 CDT | exit 0 |
| setup | `npm run build -w @rideguard/domain -w @rideguard/api-client -w @rideguard/device-adapters -w @rideguard/ui` | 17:22:56 CDT | 17:23:01 CDT | exit 0 |
| tsc | `npx tsc -p tsconfig.json --noEmit` | 17:26:51 CDT | 17:26:53 CDT | exit 0 |
| build | `npm run build` | 17:26:53 CDT | 17:26:57 CDT | exit 0 |
| vitest full | `npx vitest run` | 17:26:57 CDT | 17:27:03 CDT | 32 files / 285 tests passed |
| real-API all | `RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1 npx vitest run realapi --reporter=verbose` | 17:27:03 CDT | 17:27:06 CDT | 8 files / 63 tests passed |

Real-API per file: p2044 12, p2048c 10, p2048h 11, p2070b 7, p2096 10, p2096f 6, p2096pending 2, p2118r 5. Probe: P2-094b present, P2-094 present (both FORCED).
Baseline (P2-096v): 30/266 and 7/58; delta = +14 unit, +5 real-API.

## 8. Notes / not changed
- The error-banner state has a generic Refresh button and "Retry uses a fresh idempotency key" copy, same as every refusal today; unchanged.
- The banner text uses `err.message`, which falls back to HTTP statusText ("Conflict") if a server ever sends no message; the per-row block uses `serverMessage` only (falls back to the copy without detail). Not an issue on 98b0ff6b, which always sends the message.
- RCC real-API runs on sql.js only (pg/PGlite advisory lock path not exercised from RCC).
- RG-016 and SEC-004 stay open.
