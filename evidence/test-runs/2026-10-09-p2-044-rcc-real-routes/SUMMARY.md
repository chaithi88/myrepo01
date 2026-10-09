# TASK-P2-044 RCC real routes — test run

Run time: 2026-10-09 12:28 CDT (box clock). Worktree `/workspace/rideguard-wt-rcc-p2044`, branch `task/P2-044-rcc-real-routes`, base `2933d6045751cfd65c15953a53d61bafd03f2881`, implementation `cd498a0eb06bc6437a302aab08b2436a372c658c`.
Local synthetic only. RG-016 stays open. Ports 4000 and 5173 not used; the real-API suite listens on `127.0.0.1:0` (ephemeral).

| Command | Result | Log |
| --- | --- | --- |
| `npm run build -w @rideguard/rcc` | pass (tsc --noEmit + vite build) | `build.txt` |
| `npm test -w @rideguard/rcc -- --reporter=verbose` | 16 files, 112 tests passed (was 14 / 86) | `test.txt` |
| `npx vitest run realapi --root apps/rcc --reporter=verbose` | 1 file, 6 tests passed | `realapi.txt` |

## Real-API (in-process cloud-api, RCC CloudApiClient, signed synthetic Bearer + X-School-Id)

`apps/rcc/realapi/p2044.realapi.test.ts`:

1. Harness: ephemeral port ∉ {4000, 5173}; userOakRcc roles unchanged (no school_admin, no exception_operator).
2. Close/reopen:
   - Role gating: the planner refuses rcc_operator and exception_operator, and the server returns 403 `ROLE_DENIED`.
   - 409 `DISPOSITION_INCOMPLETE`, `HELD_STAFF_REQUIRED`, `ACKNOWLEDGEMENT_INCOMPLETE`.
   - Hold with optional `responsibleStaffId`.
   - Close succeeds; the case stays unresolved.
   - Reopen: `STALE_VERSION`, `REASON_REQUIRED` (local), success `reopened`, then `NOT_CLOSED`.
3. Secondary approval:
   - `SELF_APPROVAL_FORBIDDEN` (403).
   - A different reviewer gets 201 with `authorizesResolution: false`; the case stays unresolved.
   - A changed proposal invalidates the prior approval (client ledger and DB row).
   - `STALE_VERSION`; Oak rcc_operator is refused locally.
4. `NO_ELIGIBLE_REVIEWER` (409).
5. `mismatched_tag_plate`: visit disassociation as rcc_operator. `visitDisassociation.resolvesException === false`, and the exception is not resolved.
6. 422 `WORKFLOW_TARGET_MISSING` is mapped to a visible reason. It comes from a test-only exception-resolve call by a test-local exception_operator; the UI never sends it.

## Mocked (jsdom, fetch stubbed / pure planners)

`apps/rcc/src/lib/p2044Routes.test.tsx` has 20 tests:
- Close/reopen planners and panel.
- Client headers and paths.
- Secondary-approval planner, ledger, and panel.
- Disassociation wording.
- Blocked/unsupported codes.
- No guardian-only route.
- Hold body.

The existing suites were kept and their assertions updated to the server C3 codes.
