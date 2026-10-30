# TASK-P2-118r2: RCC ALREADY_CONSUMED follow-up (QA P2-108h F1–F4)

- Owner: RG RCC (web). Base: local `main` 48adb790 (Merge P2-108h). Branch: `task/P2-118r2-rcc-already-consumed-followup` (local only, not pushed). Worktree `/workspace/rideguard-wt-rcc-p2118r2`.
- Scope: apps/rcc only. No server change, no role change, no new action / override / retry, no guardian-only route, no exception resolve. Ports 4000/5173/5432 and the demo untouched (PIDs 376548 / 376690 / 38233 same as QA P2-108h, `demo-ports-after.log`). Synthetic data only. QA's `tests/acceptance/p2-108h/*` not edited (the pg runner was executed as-is). RG-016 and SEC-004 stay open.

## F1 (medium): Advance stays enabled on a release_authorized row after confirm-physical ALREADY_CONSUMED — FIXED
Repro: QA `tests/acceptance/p2-108h/rcc-already-consumed.browser.ts` phase P4 (`P4-adv-disabled`): the P2-118r disable applied only to `ready_for_pickup`, so the `release_authorized` row kept Advance enabled and each click sent another 409 confirm.
Fix (Coordinator ruling): `BatchCard` disables Advance on ANY row whose block came from an ALREADY_CONSUMED refusal (`isAlreadyConsumedBlock(text)` = text starts `ALREADY_CONSUMED:`), in addition to the existing ready_for_pickup rule. The row shows the same message as before (`handoff-blocked-<id>`, role=status). The VISIT_DISASSOCIATED block keeps its old rule (ready_for_pickup only). Hold / Retain unchanged. Block is in-memory (cleared on reload) as in P2-118r.
Message (unchanged): `ALREADY_CONSUMED: Already released today. This student already has a release on this school date. (This student already has a release on this school date)`.

## F2 (low, pre-existing): "Last action" stuck on pending after a network abort — FIXED
Cause: `applyError`'s offline branch (status 0 / OFFLINE, which is how `CloudApiClient.request` wraps every rejected or aborted fetch) set the offline banner but never closed the action.
Live paths that set `pending` (`useLiveWorkspace.ts`; checked by a source test, exactly two):
1. `runAction` — used by open session, queue visit, create+lock batch, hold batch, hold student, retain student, student handoff path (handoff + confirm-physical), authorize exit, stale-conflict demo, denied demo.
2. `stageBatch` (own pending path).
Both now call `applyError(err)` then `closeActionOnNetworkFailure(label, err)`, which for an offline-class error sets `failed` with `explainNetworkFailure(msg)`:
`Network error (Failed to fetch): no answer from the server, so this action was not confirmed. Refresh when the connection is back to see the current state.` (an AbortError reaches the client as plain "Network error", so the parenthesis is omitted). Every other thrown error already ended `failed` via applyError. Offline banner, high-impact disable and no-auto-replay behaviour unchanged. Snapshot polling/refresh errors do not touch "Last action" (unchanged).
Not in scope: `useOpsWorkspace` (Admin/Exceptions) has its own pending states; not changed.

## F3 (tooltip on disabled Advance) — DONE (trivial, apps/rcc)
When Advance is disabled by a block, its `title` is the block text (the refusal message); otherwise the existing title.

## F4 (Riley display name) — DONE (trivial, apps/rcc)
`STUDENT_LABELS` gains `44444444-4444-4444-8444-444444444405` → `Riley Synthetic` (same "<name> Synthetic" convention as Alice/Bob/Jordan; seed name is "Riley Quinn"). OAKRIDGE has no `studentRiley` constant, so the id is a literal. Carol has no label either (not requested; left).

## Files
- `apps/rcc/src/components/BatchCard.tsx` (F1, F3), `apps/rcc/src/lib/serverCodes.ts` (`isAlreadyConsumedBlock`, `explainNetworkFailure`), `apps/rcc/src/hooks/useLiveWorkspace.ts` (F2), `apps/rcc/src/api/oakridge.ts` (F4).
- New `apps/rcc/src/lib/p2118r2Followup.test.tsx` (16): F1 both rows (exactly one POST; message on row; Advance disabled; tooltip; Hold unchanged; clicking the disabled button sends nothing more), control (normal title before refusal), F2 × {rejected fetch TypeError, AbortError} × {handoff, confirm-physical, hold student, hold batch, stage batch} → `failed` + "Network error", one POST, pending-site source check, F4, guardrails.
- New `apps/rcc/realapi/p2118r2.realapi.test.ts` (4): real cloud-api 409 on confirm-physical (release_authorized row, QA P4 fixture style) and on handoff (ready_for_pickup), nothing written, one POST, rendered Advance `disabled` with the refusal `title`; records the driver.

## Fail-first evidence (unfixed code = 48adb790 + new test files only)
- `fail-first-unit.log` (17:50:05–17:50:08 CDT, exit 1): 13 failed / 3 passed (16). F1 release_authorized: `expected false to be true` (Advance enabled); F1 ready_for_pickup: tooltip missing; all 10 F2 cases: `Last action: <label> → pending`; F4: undefined label.
- `fail-first-realapi-sqljs.log` (17:50:37–17:50:39 CDT, exit 1): 2 failed / 2 passed (4): confirm row Advance not `disabled`; handoff row title missing.
- After fix: `pass-after-fix-unit.log` 16/16, `pass-after-fix-realapi-sqljs.log` 4/4.

## Runs (CT from `date`; `commands-timestamps.log`)
| step | command (cwd apps/rcc unless noted) | start | end | result |
|---|---|---|---|---|
| setup | `npm ci` (root) | 17:47:50 | 17:48:01 | exit 0 |
| setup | `npm run build -w @rideguard/domain -w @rideguard/api-client -w @rideguard/device-adapters -w @rideguard/ui` | 17:48:01 | 17:48:05 | exit 0 |
| setup | `npm ci` (infra/tcp-postgres; embedded-postgres binaries) | 17:48:20 | 17:48:21 | exit 0 |
| setup | throwaway pg: `initdb` + `pg_ctl start` on 127.0.0.1:40377 (OS-assigned), data /tmp/rg-rcc-p2118r2-pg | 17:51:31 | 17:51:32 | exit 0 (PostgreSQL 18.4) |
| attempt1 | tsc / build / vitest-full / realapi sql.js | 17:51:41 | 17:52:02 | vitest-full 1 failed (p2096fStageValidation source check wanted `applyError(err)` in stageBatch); fixed by keeping that call; logs `*-attempt1.log` |
| tsc | `npx tsc -p tsconfig.json --noEmit` | 17:52:33 | 17:52:37 | exit 0 |
| build | `npm run build` | 17:52:37 | 17:52:40 | exit 0 |
| vitest full | `npx vitest run` | 17:52:40 | 17:52:46 | 34 files / 305 tests passed |
| real-API default (sql.js) | `RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1 npx vitest run realapi --reporter=verbose` | 17:52:46 | 17:52:48 | 9 files / 67 tests passed |
| real-API TCP pg | `RG_QA_PG_ADMIN_URL=postgresql://rg_rcc_p2118r2:***@127.0.0.1:40377/postgres bash tests/acceptance/p2-108h/rcc-realapi-pg.sh <ev>/realapi-tcp-pg` (root; per file: fresh DB migrated by infra/tcp-postgres/migrate.mjs, `CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=… RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1 npx vitest run realapi/<f> --reporter=verbose`) | 17:52:56 | 17:53:23 | 9 files / 67 tests passed, overall rc=0 |
| teardown | `pg_ctl stop -m fast` + rm data dir | 17:53:29 | 17:53:29 | exit 0, port 40377 free |

Per real-API file (both drivers): p2044 12, p2048c 10, p2048h 11, p2070b 7, p2096 10, p2096f 6, p2096pending 2, p2118r 5, p2118r2 4 = 67. P2-094/P2-094b probe present (FORCED) on both.
pg proof: each file's DB on port 40377 had seed + writes (`realapi-tcp-pg/realapi-pg-summary.txt`); p2118r2 logs `driver=pg`. Each DB dropped. Password random, never written (scan clean); URLs redacted.
Baseline (P2-108h QA): unit 285, real-API 63 per driver; delta +20 unit-run tests (16 + 4 realapi in default run), +4 real-API.

## Notes
- The confirm-physical 409 cannot be reached by real routes in sequence (the earlier session's release refuses the handoff first); the release_authorized row is inserted test-locally as in P2-118r / QA P4.
- Error banner keeps the generic Refresh button for all refusals (unchanged).
