# TASK-P2-056: Security P2-055s fixes (RG Backend)

- Branch: `task/P2-056-security-fixes`, worktree `/workspace/rideguard-wt-backend-p2056`. Local only: not pushed, not merged, no PR.
- Parent: main `e4a0513cb65cebd12b71398302d9523b98a627ff`. It contains P2-050d (`5b8eba5`), RCC P2-048h (`20d3d87`) and Architect's P2-048g contract (`62f7fde`). The branch was first cut from `0fbfd3a` and rebased here.
- Impl commits:
  - `814ff061dda8b4988a92e01fe1e4c85e208dcada`: NEW-3, 4a, NEW-2, 413 (originally `6e1b4af` on 0fbfd3a; the rebase applied cleanly)
  - `20e2dc604b1f832e2912973964745764eb23c66d`: malformed/empty JSON → 400 VALIDATION, plus contract-alignment tests
- This handoff is the next commit.
- Source: `evidence/handoffs/TASK-P2-055s-security-recheck.md` (NEW-3, 4a, NEW-2, 4d 413 note).
- Defect fixes only. No new policy, no contract edits, no migration, no seed or role change, and userOakRcc is untouched. No reason length cap was added (pending Chandra). The shared demo and ports 4000/4100/3002/5173 were not touched.
- **RG-016 open. SEC-004 open.**

## Rebase onto e4a0513 / P2-050d overlap

- There were **no conflicts**. P2-050d changed only `services/cloud-api/src/services/dismissalService.ts` (`assertResponsibleStaff`, hold/retain audit inside the transaction, retain staff error 422 RESPONSIBLE_STAFF_INVALID). P2-056 touches no part of dismissalService.
- Both behaviors are kept. In the hold and retain routes (register.ts) the order is now `resolveActor` → `requireRole` → `assertNoBayFields` → **`assertNoCustodyText`** → `requireIdempotencyKey` → `beginIdempotent` → service. So custody keys are refused before idempotency and before any write. P2-050d's staff check and in-transaction audit run inside the service, after that.
- The P2-050d tests (`retain-staff-audit-txn-p2-050d.test.ts`) are in the 430/430 on both drivers.

## Changes

| File | Change |
|------|--------|
| `src/routes/register.ts` | `GET /v1/dismissals` → `requireRole(actor, LIVE_SESSION_READ_ROLES)`. Hold/retain → `assertNoCustodyText`. Error handler: `FST_ERR_CTP_BODY_TOO_LARGE` → 413 `PAYLOAD_TOO_LARGE`; `FST_ERR_CTP_INVALID_JSON_BODY` / `FST_ERR_CTP_EMPTY_JSON_BODY` → 400 `VALIDATION` |
| `src/auth/actor.ts` | new exported `assertNoCustodyText` (same 5 keys and same 422 code/message as the existing module-private copies in exceptionsService/sessionService, which are left alone) |
| `src/services/exceptionsService.ts` | in-transaction re-read and `ALREADY_RESOLVED` / `STALE_VERSION` check in `proposeExceptionResolution` and `approveExceptionSecondary` |
| `test/security-fixes-p2-056.test.ts` | 10 tests × 2 drivers, plus 3 contract-alignment tests |

## Per item

1. **NEW-3 (done).** `GET /v1/dismissals` is gated with `LIVE_SESSION_READ_ROLES`. Guardian and device_adapter get 403 ROLE_DENIED, and the role check runs before the `sessionId` param check. Snapshot and SSE were **already** gated with the same set, at the route and in the services (`snapshotService.ts:70`, `sessionEventsService.ts:53`), so they were not changed.
   - App callers: only `apps/rcc/src/api/client.ts:338` and `apps/teacher-web/src/lib/api.ts:150` (both staff). There is **no caller** in parent-web, delegate-web, parent-mobile, display, teacher-mobile or website.
2. **4a (done).** Hold and retain reject `restrictionDetail`, `custodyNarrative`, `custodyText`, `custodyDetail` and `narrative` with 422 RESTRICTION_DETAIL_FORBIDDEN, before idempotency and before any write. The rejected key's Idempotency-Key is not stored.
3. **NEW-2 (done).** The proposal transaction opens with a case re-read and a state/version check before anything is read or written. Approval checks state and version after its existing in-transaction separation re-check, so a caller who became owner in the window still gets 403 SELF_APPROVAL_FORBIDDEN. The pre-checks are kept; the in-transaction check is authoritative.
   - Race tests use Security's harness. An owner change committed right before the write transaction gives 409 STALE_VERSION, with no row, no audit and no state_version tie. A superseding proposal racing an approval no longer invalidates that approval.
4. **413 (done).** A body over 1 MiB (Fastify default `bodyLimit`, unchanged) gets 413 `{code:'PAYLOAD_TOO_LARGE', message, requestId}` with nothing written.
5. **Malformed JSON (done, added on rebase).** An unparseable JSON body (including `__proto__` poisoning, which Fastify's secure parser rejects) or an empty body sent as `application/json` gets **400 `VALIDATION`** (`ErrorBody`), not 500. Nothing is written, because parsing runs before the handler. This was tested on hold, retain, session create, proposal, approval and owner-assign, with row, case, audit, outbox, idempotency, signal, approval and proposal counts unchanged.
   - Code choice: the e4a0513 contract defines **no** status or code for a malformed body, and the codebase has no existing 400 code for bad bodies. `VALIDATION` is used elsewhere at **422** for field-level errors. Coordinator directed 400 `VALIDATION`, so it is HTTP 400 and code `VALIDATION`. Architect may want to record this in the contract.
   - Other Fastify client errors (e.g. 415 unsupported media type, invalid content-length) are unchanged.

## Contract alignment (OpenAPI on e4a0513, P2-048g)

| Contract point | Server now | Status |
|---|---|---|
| `GET /dismissals` gated to `LIVE_SESSION_READ_ROLES`; guardian and device_adapter 403 `ROLE_DENIED` | same | **aligned** (asserted in the test) |
| 413 `PayloadTooLarge` (ErrorBody, 1048576 bytes) on every body route; "no error code frozen, key on status" | 413 + ErrorBody, code `PAYLOAD_TOO_LARGE` | **aligned**. The code is extra; the contract does not freeze one |
| Hold 422 `RESTRICTION_DETAIL_FORBIDDEN` for custody keys | same | **aligned**. Retain is still not in OpenAPI ("retain stays out"), but the server also refuses custody keys there, as requested |
| 403 `CROSS_SCHOOL_DENIED` before `ROLE_DENIED` | unchanged (`resolveActor` runs first) | aligned, not modified |
| Malformed JSON | 400 `VALIDATION` | **not in the contract** (gap for Architect) |

- The contract text still carries "Server drift ... ahead of the server until Backend P2-056" notes for NEW-3, 413 and hold custody keys. These become stale once P2-056 merges, and Architect can drop them.
- packages/contracts `npm test` passes **102/102** on this branch.

## Tests (on `20e2dc6`)

| Run | sql.js | PGlite |
|-----|--------|--------|
| cloud-api `npm test` (full) | **430/430** | **430/430** |
| `security-fixes-p2-056.test.ts` | 10/10 | 10/10 (+3 contract checks) |
| Same file with `src/` reset to e4a0513 | 2/10 (controls only) | 2/10 |
| cloud-api `tsc --noEmit` | exit 0 | |
| packages/contracts `npm test` | 102/102 | |
| RCC `vitest run realapi` | 32/32 | |
| teacher-web unit | 62/62 | |
| teacher-web integration (temp server 127.0.0.1:4561, throwaway SQLite, stopped afterwards) | 6/6 | |
| parent-web unit | 23/23 | |
| delegate-web unit | 25/25 | |

Outputs: `evidence/test-runs/2026-10-09-p2-056/` (see README).

RG-016 open. SEC-004 open.
