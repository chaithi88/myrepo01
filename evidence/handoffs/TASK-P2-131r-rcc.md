# TASK-P2-131r (RCC) — absent / bus / walker dispositions, visit exit, batch clearing + close

**Status: INTERIM — live wiring pending Backend P2-131b/c.** UI built against the P2-131a contract and fixtures; the
real-API tests for the five new routes are capability-probed and report PENDING (it.todo) on this base.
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

## Done vs pending on P2-131b/c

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
