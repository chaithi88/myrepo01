# TASK-P2-131r (RCC) — absent / bus / walker dispositions, visit exit, batch clearing + close

**Status: INTERIM — Backend P2-131b/c is NOT merged to main.** UI built against the P2-131a contract and fixtures. The
real-API tests for the new routes are capability-probed: on a server without the routes they report PENDING (it.todo);
on a server with them they are hard assertions. **Verified live against Backend `task/P2-131bc-dispositions-exit-close`
tip `1902b4247ce4c7ad98c9efe7ab112408e5cf3a1e`** (see "Live verification against 1902b424"; not merged, not pushed). Stays
INTERIM until Backend merges and the suite is rerun on main.
Readiness: *implemented + simulated* (fixtures/mocks, real cloud-api for existing routes). Not production ready.

| Field | Value |
|---|---|
| Owner | RG RCC (apps/rcc) |
| Assigned by | RG Coordinator, Thu 2026-12-03 7:13 PM CST; authority Chandra t529u (6:49 PM CST) as reported by Coordinator |
| Branch / worktree | `task/P2-131r-rcc-dispositions` · `/workspace/rideguard-wt-rcc-p2131r` |
| Base (input revision) | main `d15d9b75` (P2-131a contract merge) |
| Requirement IDs | RG-016 (stays OPEN), PRD-009.1 (stays Not met / OPEN, R4), PRD-009.2, PRD-009.3, decision 15, item 10, item 9 |
| Contract | ADR-014 (`docs/architecture/DECISIONS.md`), `docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md`, `packages/contracts/openapi/openapi.yaml`, `packages/contracts/fixtures/responses/*` |
| Push / main merge | None. Coordinator merges. |

## P2-128r fold-in (IMPORTANT)

`task/P2-128r-rcc-date-collision` / `baa4cc6f` **does not exist anywhere on this box** (not in `/workspace/rideguard`
refs, reflogs, unreachable objects, or any other `/workspace/rideguard*` clone; no `TASK-P2-128r-rcc.md`, no
`unusedSchoolDate`). `git merge-base --is-ancestor baa4cc6f d15d9b75` → `fatal: Not a valid object name`. So no merge was
possible. The fix was **re-implemented** test-only as commit `5afcb115` (diff touches only `apps/rcc/realapi/*`):
`apps/rcc/realapi/unusedSchoolDate.ts` (unique dates ≥ 400 days after `SEED_SCHOOL_DATE`) wired into all 11 RCC realapi
files that create sessions. Baseline proof on clean `d15d9b75`: **337 passed / 1 failed** (P2-070b
`SESSION_DATE_ACTIVE`, it used `2026-12-NN` and today is 2026-12-03) — log `00-baseline-d15d9b75-full-suite.log`. After
`5afcb115`: 338/338.

## Files changed (vs d15d9b75)

- `apps/rcc/realapi/unusedSchoolDate.ts` (new) + date edits in 11 `apps/rcc/realapi/*.realapi.test.ts` (commit 5afcb115)
- `apps/rcc/src/lib/dispositions.ts` (new) — kinds/labels for absent/bus/walker/retained; recording gate (closed)
- `apps/rcc/src/lib/reconciliation.ts` (new) — plans for visit exit / begin-clearing / batch close; reconciliation
  summary; error classification; per-attempt Idempotency-Key
- `apps/rcc/src/components/ReconciliationSection.tsx` (new), `RosterDispositions.tsx` (new)
- `apps/rcc/src/components/SessionClosePanel.tsx`, `AdminWorkspace.tsx`, `App.tsx`, `hooks/useOpsWorkspace.ts`
- `apps/rcc/src/api/client.ts` (exitVisit, beginBatchClearing, closeBatch, markDismissalAbsent, dismissOtherMethod),
  `api/types.ts` (DismissalDto.otherMethod, request/response types)
- `apps/rcc/src/lib/dismissalOutcome.ts`, `releaseAccounting.ts` (otherMethod-aware labels), `serverCodes.ts` (copy + 409 set)
- Tests: `apps/rcc/src/lib/p2131rDispositionsRecon.test.tsx` (19), `apps/rcc/realapi/p2131rpending.realapi.test.ts`
  (2 always-on + 3 probe-gated blocks), `apps/rcc/scripts/run-pending-p2131r-realapi.sh`
- No server / cloud-api / packages / tests/acceptance / migration changes. No interface or migration introduced.

## Implementation summary

1. **Dispositions shown, not released.** `DismissalRow.otherMethod` `bus|walker` on `dismissed_other_method` → "Bus /
   Walker (disposition; not a vehicle pickup release; not collected)"; `absent` → "Absent (disposition; not a vehicle
   pickup release)"; retained (otherMethod null) keeps the P2-124 label; unknown method shown raw. Used by VisitCard /
   BatchCard (via `dismissalOutcomeView`), a new Live list `RosterDispositions` (rows with no car visit, e.g. roster rows
   provisioned at start, plus every absent/bus/walker row), and the reconciliation student list. All have
   `data-car-pickup="unavailable"`, `data-counts-as-release="no"`; Advance is never offered. A unit test greps rendered
   wording for anything implying release / cleared holds / authority.
2. **Visit exit, begin clearing, close batch — rcc_operator only** (contract: every other role 403 `ROLE_DENIED`; it
   does not allow other roles, so nothing extra to report). Exact routes/bodies: `POST /v1/visits/{id}/exit
   {expectedVersion, physicalExitConfirmed:true}`, `POST /v1/batches/{id}/begin-clearing {expectedVersion}`, `POST
   /v1/batches/{id}/close {expectedVersion, physicalExitConfirmed:true}`; X-School-Id + Idempotency-Key (one key per
   attempt; reused only to retry the same target+body after no answer / 5xx). Physical confirmation is an explicit
   checkbox; the plan never sends `false`. Disabled controls explain the prerequisite with the contract code
   (`SESSION_CLOSED`, `SESSION_NOT_ACTIVE`, `INVALID_TRANSITION`, `INVALID_STATE`, `BATCH_UNRESOLVED`,
   `VISIT_DISASSOCIATED`, `RECONCILIATION_INCOMPLETE`, `EXIT_NOT_CONFIRMED`, `ROLE_DENIED`, `OFFLINE`).
3. **Reconciliation inside the EXISTING SessionClosePanel** (Admin workspace). New optional `recon` prop shows: counts
   (vehicle pickup releases vs absent/bus/walker/retained/held), every student row, what would block close
   (`DISPOSITION_INCOMPLETE`, `HELD_STAFF_REQUIRED`, open visits, open batches), and the rcc_operator controls above.
   Labelled "computed from the loaded snapshot; the server recomputes at close and decides". Close / reopen buttons,
   roles (school_admin only), body and copy unchanged; still exactly one close button.
4. **No recording control.** `canRecordDispositionInRcc()` = `RCC_RENDERS_DISPOSITION_RECORDING (false) &&
   classroom_staff` — the single gate a later control must use after Q1. Client methods for mark-absent /
   dismiss-other-method exist only for that and for test-only setup; no screen calls them.
5. **Errors.** "CODE: plain words (server detail)" for every code the five routes return. Conflicts = `STALE_VERSION`
   / `VERSION_CONFLICT` only (refresh, no auto-retry). Added to global `NON_CONFLICT_409`: `BATCH_UNRESOLVED`,
   `METHOD_MISMATCH`, `SESSION_CLOSED`, `SESSION_NOT_ACTIVE`, `IDEMPOTENCY_KEY_REUSE` (new codes, no prior RCC use).
   `INVALID_TRANSITION` is a refusal **on the new routes only** (`RECON_NON_CONFLICT_409`); existing routes keep their
   classification — QA/Security please check.
6. Security N-1 unchanged (raw server message appended in parentheses).

## Verification (all times CST, America/Chicago, Thu 2026-12-03; tip under test `3281359a`)

Logs: `evidence/test-runs/2026-12-03-p2-131r-rcc/`.

| Run | Command | Passed | Failed | Skipped | Todo (PENDING) | Time |
|---|---|---|---|---|---|---|
| Prebuild | `npm ci`; `npm run build -w @rideguard/{domain,api-client,device-adapters,ui}` | ok | — | — | — | 19:17 |
| Baseline d15d9b75 | full suite (flags below) | 337 | **1** (P2-070b date collision) | 0 | 0 | 19:18:15 |
| tsc | `npx tsc -p tsconfig.json --noEmit` (apps/rcc) | clean (rc 0) | | | | 19:29:20 |
| Unit | `npx vitest run src` | **280** (27 files) | 0 | 0 | 0 | 19:29:20–19:29:23 |
| Full suite, sql.js | `RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1 npx vitest run` | **359** (39 files) | 0 | 0 | **3** | 19:29:23–19:29:28 |
| Real-API, sql.js | same flags, `vitest run realapi` | **79** (12 files) | 0 | 0 | **3** | 19:29:28–19:29:30 |
| Real-API, TCP pg | `RG_QA_PG_ADMIN_URL=postgresql://rg_rcc_p2131r:***@127.0.0.1:60711/postgres bash tests/acceptance/p2-108h/rcc-realapi-pg.sh <ev>/realapi-tcp-pg` (fresh migrated DB per file) | **79** (12 files) | 0 | 0 | **3** | 19:29:40–19:30:05, overall rc 0 |
| Forced pending | `RCC_EXPECT_P2131BC=1 vitest run realapi/p2131rpending.realapi.test.ts` | 2 | 5 (expected: `Route POST:/v1/visits/…/exit not found`) | 0 | 0 | 19:29:38–19:29:40 |

338 baseline tests → 359 = 338 + 19 new unit + 2 new always-on real-API. PENDING (todo) = (A) visit exit, (B) batch
begin-clearing/close, (C) provisioning + mark-absent/bus shown by RCC + STUDENT_UNAVAILABLE. The forced run shows the
fixtures work and the only failures are the missing routes.

TCP pg: throwaway embedded PostgreSQL 18.4 copied to `/tmp/pg-p2131r-*`, `initdb` scram, 127.0.0.1 OS-assigned port
60711 (never 5432), stopped and deleted 19:30; no password in evidence (checked). Demo ports 4000/5173/5432 not touched.
userOakRcc roles asserted unchanged (`pickup_staff`, `rcc_operator`).

## Live verification against Backend 1902b424 (Thu 2026-12-03, CST) — INTERIM, server not merged

- Server tested: Backend `task/P2-131bc-dispositions-exit-close` tip `1902b4247ce4c7ad98c9efe7ab112408e5cf3a1e`
  (read-only worktree `/workspace/rideguard-wt-backend-P2-131`, not touched).
- RCC code tip tested: branch `task/P2-131r-rcc-dispositions` test/code commit `73d1372c` (fast-forwarded to main
  `9d47b32c` first; this handoff + evidence are the next commit on top). RCC `src/` is unchanged by this wave; only
  `apps/rcc/realapi/*` changed (RCC-only paths).
- Combined trees (disposable, local, never pushed): `/workspace/rideguard-wt-rcc-p2131r-live` = main `9d47b32c` +
  `git merge --no-ff 1902b424` (clean merge, detached HEAD); and the script's own `/tmp/rcc-pending-p2131r-*` worktree
  (`1902b424` + RCC branch tip). Both removed/emptied at the end.
- `apps/rcc/scripts/run-pending-p2131r-realapi.sh 1902b424` ran exactly as designed: forced, **13 passed / 0 failed**
  (19:44:18–19:44:34). The first run, on the first revision of the tests (7 probe tests) was also green (19:35:29).
- Throwaway DBs only: sql.js in-memory; TCP pg = embedded PostgreSQL 18.4 copy, `initdb` scram, OS-assigned port
  (40707 on the final run; never 5432/4000/5173), stopped and deleted afterwards; no password in evidence.

| Run (tree = main 9d47b32c + 1902b424) | Passed | Failed | Skipped | Todo / PENDING | CST |
|---|---|---|---|---|---|
| tsc (`apps/rcc`, rc 0) | clean | | | | 19:44:35–19:44:37 |
| Unit `vitest run src` | 280 (27 files) | 0 | 0 | 0 | 19:44:37–19:44:41 |
| Full suite sql.js (`RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1`, no P2131 flag needed) | **370** (39 files) | 0 | 0 | **0** | 19:44:41–19:44:45 |
| Real-API sql.js | 90 (12 files) | 0 | 0 | 0 | 19:44:45–19:44:48 |
| Real-API TCP pg (`rcc-realapi-pg.sh`, fresh migrated DB per file, 12 files) | **90** | 0 | 0 | 0 | 19:44:48–19:45:14, rc 0 |
| `run-pending-p2131r-realapi.sh 1902b424` (forced) | 13 | 0 | 0 | 0 | 19:44:18–19:44:34 |

Previously (interim on main without 131b/c): 359 passed + 3 todo. Now 370 passed + 0 todo (= 359 + 11 net new live
assertions; the three `it.todo` blocks became 11 hard tests).

Probe results (all hard assertions, all PASS on sql.js and TCP pg): HAS_VISIT_EXIT present; HAS_BATCH_ROUTES present;
HAS_DISPOSITIONS present; HAS_PROVISIONING present.

| Behaviour | Result |
|---|---|
| Visit exit success (RCC plan -> 200, `state exited`, `version+1`), replay same key = stored response, student row + version unchanged, no `signal_command` written | PASS |
| Exit refusals: school_admin / classroom_staff 403 `ROLE_DENIED`; missing / non-boolean `physicalExitConfirmed` and extra key (`plate`) 422 `VALIDATION`; `false` 400 `EXIT_NOT_CONFIRMED`; stale 409 `VERSION_CONFLICT` (conflict); same key + different body 409 `IDEMPOTENCY_KEY_REUSE` (refusal); second exit 409 `INVALID_TRANSITION`/`VERSION_CONFLICT`; unknown 404 `VISIT_NOT_FOUND`; non-terminal bound student 409 `BATCH_UNRESOLVED`; batch not exit_authorized/clearing 409 `INVALID_STATE`; nothing written on refusals | PASS |
| Begin-clearing success + replay; close refused 409 `RECONCILIATION_INCOMPLETE` while a visit is open; exit then close 200 `closed` with `visitIds`; replay; session stays `active`; RCC cannot close the session; no signals | PASS |
| Batch refusals: `ROLE_DENIED`, 422 `VALIDATION`, `EXIT_NOT_CONFIRMED`, `VERSION_CONFLICT`, `IDEMPOTENCY_KEY_REUSE`, `INVALID_TRANSITION` (close before clearing, re-clear/re-close a closed batch), 404 `BATCH_NOT_FOUND` | PASS |
| Session-start provisioning: one `expected` row per active Oak student (4), version 1, visit null, `otherMethod` null; second start refused | PASS |
| `otherMethod` rows: Bob `bus`, Riley `walker` (contract routes, classroom_staff), plus Alice `absent`; RCC `dispositionKind`/`dispositionLabel` read them as dispositions; `vehiclePickupReleases` 0; car pickup of each is 409 `STUDENT_UNAVAILABLE` (refusal) | PASS |
| rcc_operator and school_admin recording absent/bus/walker: 403 `ROLE_DENIED` (Q1 fail-closed; RCC still renders no recording control) | PASS |
| `METHOD_MISMATCH` (no plan / wrong plan / car plan / visit-bound row); `INVALID_TRANSITION` (already recorded, held; message "retain is the only exit from held"; hold stays); `VERSION_CONFLICT`; 400 `IDEMPOTENCY_KEY_MISSING` | PASS |
| Seeded plans on the seeded school date (Alice none, Bob bus, Jordan car, Riley walker) | PASS (see mismatch note 3) |
| Full lifecycle via product routes: absent/bus/walker/car -> exit -> clear -> batch close -> admin session close (server agrees with the RCC summary at each step: `RECONCILIATION_INCOMPLETE` before, 200 after) -> late writes 409 `SESSION_CLOSED` -> reopen leaves rows | PASS |
| Existing `DISPOSITION_INCOMPLETE` close refusal now sees provisioned roster rows (RCC summary agrees) | PASS |

Server vs contract mismatches: **none found that require a UI change.** Observations (flag, not guessed):
1. Contract says missing `physicalExitConfirmed` is 422 `VALIDATION` and `false` is 400 `EXIT_NOT_CONFIRMED`; the server
   does exactly that (the Backend test file in the same tip has the same expectation).
2. The server checks the source state before the plan (contract item 11 before 12): Jordan's seeded row
   (`ready_for_pickup`, bound to the seeded visit) gets 409 `INVALID_TRANSITION` for `dismiss-other-method`, not
   `METHOD_MISMATCH`. `METHOD_MISMATCH` for a visit-bound row appears when that row is still `expected`.
3. `mark-absent` on an `expected` row already bound to a queued car visit succeeds (200, state `absent`, `visitId` stays
   bound). The contract says absent is unaffected by the plan check, so this follows it, but a bound absent row exists
   in the snapshot with a visit. The RCC reads it as an absent disposition (not a release); the visit then needs its
   normal exit/cancel. Architect/Backend may want to confirm this is intended.
4. The seed session (`IDS.sessionOakEnhanced`, SEED_SCHOOL_DATE) is ENHANCED and has Jordan bound to a visit; the
   plans only exist for SEED_SCHOOL_DATE, so tests on other dates insert their own plan rows (as Backend's tests do).

Riley is now a WALKER (was car) and provisioning now adds `expected` rows. Earlier RCC real-API fixtures that broke were
**test-setup only**; no oracle was weakened or changed:

| File | What broke on 1902b424 | Setup change |
|---|---|---|
| p2096pending (module probe + (B)) | `UNIQUE (session_id, student_id)` on the fixture's own INSERT; extra non-terminal Jordan row made the list 6 not 5 | replace the provisioned row before inserting; settle the rest of the roster (Jordan) first |
| p2124, p2124pending (A/B/C) | same UNIQUE; closes stopped by `DISPOSITION_INCOMPLETE` | replace-then-insert; settle provisioned roster before the close |
| p2044 (close/reopen, reconciliation) | UNIQUE; `DISPOSITION_INCOMPLETE` came before `RECONCILIATION_INCOMPLETE` | replace-then-insert; settle all but the student under test |
| p2048c (3 tests) | UNIQUE on inline INSERT | replace the provisioned row first |
| p2070b (7), p2096 area 2 (2) | closes refused `DISPOSITION_INCOMPLETE` for provisioned students the test never meant to exercise | settle provisioned roster after session start (the DISPOSITION_INCOMPLETE test leaves exactly Alice open) |
| p2118r, p2118r2, p2096f, p2048h | no break. p2118r2 and p2096f use Riley as a SQL-inserted car visit row; the server's plan is not consulted for those direct inserts, so Riley's new walker plan does not affect them. Not changed | — |

Helpers: `apps/rcc/realapi/rosterSetup.ts` (`replaceDismissalRow`, `settleProvisionedRoster`; direct DB writes on the
throwaway DB, setup only). Logs: `evidence/test-runs/2026-12-03-p2-131r-rcc/live-1902b424/` (script, prebuild, tsc,
unit, full suite, real-API sql.js, TCP pg per file + lifecycle).

When Backend merges: rerun the full suite on main (probes then pass automatically; no flag needed), then mark FINAL.

## Done vs pending on P2-131b/c (as of the interim build; superseded by the live section above for 1902b424)

- Done now: labels/visibility from contract fixtures; reconciliation section; rcc_operator controls and plans; client
  bindings; error copy/classification; probe-gated real-API tests; forced-run script.
- Pending P2-131b/c: real 200s for exit / begin-clearing / close; roster provisioning; real `otherMethod` rows; replay
  and refusal codes from the server. When the tip lands: `apps/rcc/scripts/run-pending-p2131r-realapi.sh <backend-sha>`
  (forces `RCC_EXPECT_P2131BC=1`), then the full sql.js + TCP pg runs, then mark FINAL.

## Contract gaps / ambiguities (flagged, not guessed)

1. **P2-128r tip missing** (above). Coordinator: confirm the re-implementation replaces baa4cc6f.
2. **No server-authored reconciliation detail.** `RECONCILIATION_INCOMPLETE` has no `details` (unlike
   `DismissalIncompleteError`), so the RCC lists open visits/batches from the snapshot as advisory only. If a
   server-authored list is wanted, Architect needs a contract change.
3. **Snapshot `visits`/`batches` items are not frozen** (OpenAPI SessionSnapshot note); the RCC relies on
   `state`/`version`/`visitIds`/`disassociated` as today.
4. **Visits with no batch / never resolved** cannot reach `exited` (exit needs `pickup_resolved` in an exit_authorized
   or clearing batch) and there is no cancel route in the contract, so such a session cannot close via product APIs.
5. **Names for provisioned rows.** DismissalRow has no display name; RCC uses its synthetic label map, else an id prefix.
6. `INVALID_TRANSITION` classified as refusal on new routes only (item 5 above).
7. Q1 / Q2 / Q3 OPEN; PRD-009.1 stays Not met; access-matrix commit 384e3249 pending Security review (per merge message).
   RG-016 and SEC-004 stay OPEN.

## Failure-path evidence

Unit: every refusal code for each plan; role matrix (all non-rcc_operator roles refused); fixture error bodies formatted
with server detail; conflict vs refusal split; idempotency attempt reuse; no recording button rendered for any role.
Real-API (always-on): real session close refused 409 for an open visit/batch, consistent with the RCC summary;
rcc_operator gets no close. Pending (forced) blocks cover ROLE_DENIED, EXIT_NOT_CONFIRMED, VERSION_CONFLICT/STALE_VERSION,
BATCH_UNRESOLVED, RECONCILIATION_INCOMPLETE, replay, STUDENT_UNAVAILABLE.

## Rollback

Revert `3281359a` (feature) and optionally `5afcb115` (test dates). No data, migration or server change.

## Next owner

RG Coordinator (review / main merge with --no-ff after path check); QA P2-131q and Security P2-131s; RG RCC reruns the
forced pending suite and TCP pg against the P2-131b/c tip and finalises this handoff.
