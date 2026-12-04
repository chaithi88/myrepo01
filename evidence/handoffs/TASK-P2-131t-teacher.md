# TASK-P2-131t — TeacherView classroom dispositions (absent / bus / walker)

| Field | Value |
|---|---|
| Owner | RG Teacher (apps/teacher-web) |
| Assigned by | RG Coordinator, citing Chandra **t529u** (Thu 2026-12-03 6:49 PM CT), as reported by Coordinator |
| Input revision | local main **`d15d9b75`** (contains `d15d9b75` P2-131a and `6de37649` P2-123k-a) |
| Branch | `task/P2-131t-teacher-dispositions` (worktree `/workspace/rideguard-wt-teacher-p2131t`) — **not merged**, no push |
| Code commit | `f0798c06` |
| Requirement IDs | PRD-009.1 (recording/visibility part only), PRD-009.3 (no vehicle evidence), RG-016 (partial), ADR-014 INV-DISP-1/2/4 |
| Stage | **Implemented + simulated** against contract fixtures and mocked fetch. **Live disposition suite NOT RUN** (Backend P2-131b routes are not on main). Not production ready. |
| Written | Thu 2026-12-03, 7:14–7:35 PM CST (America/Chicago) |

## Contract read (citations)

- ADR-014 in `docs/architecture/DECISIONS.md`; design `docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md` §1 R1/R2, §2 (common rules), §2.1 mark-absent, §2.2 dismiss-other-method, §3 refusal codes and check order, §6 INV-DISP-1..5, §7 status mapping, §9 Q1/Q2/Q3.
- `packages/contracts/openapi/openapi.yaml`: `markDismissalAbsent` (`POST /dismissals/{dismissalId}/mark-absent`), `dismissOtherMethod` (`POST /dismissals/{dismissalId}/dismiss-other-method`), `MarkAbsentRequest` `{ expectedVersion }`, `DismissOtherMethodRequest` `{ expectedVersion, method: bus|walker }` (both `additionalProperties: false`), `DismissalRow.otherMethod`, `DismissalOtherMethod` enum.
- Fixtures used by the unit tests (`packages/contracts/fixtures/responses/`): `mark-absent-request.valid.json`, `dismiss-other-method-request.{bus,walker}.valid.json`, `dismiss-other-method-request.car.invalid.json`, `dismissal-row.{absent,bus,walker}.response.json`, `dismissal-row.retained-null-method.response.json`, `dismissal-row.retained-detail.json`, `method-mismatch.error.json`, `session-closed.disposition.error.json`, `held-invalid-transition.error.json`, `classroom-denied.error.json`.
- Stale version code: the contract uses **409 `VERSION_CONFLICT`** at pre-check and **409 `STALE_VERSION`** when lost in the transaction CAS. Both are handled identically.

## Design

- **Where:** `/classroom`, new panel "Record absent / bus / walker" under the staging board, shown only when the classroom scope is resolved (`scoped`) and the board has loaded.
- **Who / which rows (UI gate, server stays authoritative)** — `dispositionEligibility`:
  - actor roles (GET /v1/me) include `classroom_staff` (Q1 default; no other role gets controls; no expansion);
  - row's DTO `classroomId` is in the actor's server `classroomAssignments` (rows are also already projected by `projectClassroomBoard`, P2-030b);
  - state is `expected` or `staging_requested` only;
  - **no action** for `held` (state or `disposition: held`), retained, `absent`, `dismissed_other_method` (any), `handed_over`, `cancelled`, car-flow states, or unknown states;
  - bus/walker not offered on a row already bound to a car visit (`visitId` set; server would refuse `METHOD_MISMATCH`); absent still offered. Plan match is checked only by the server.
- **Requests:** `markDismissalAbsent` / `dismissOtherMethod` in `src/lib/api.ts`; bodies come only from `buildMarkAbsentBody` (`{ expectedVersion }`) and `buildDismissOtherMethodBody` (`{ expectedVersion, method }`). Bearer signed JWT + `X-School-Id` + fresh `Idempotency-Key` per attempt. No vehicle, visit, QR, release, guardian or receiving-staff field can be sent.
- **Outcome (server only):** `attemptDisposition` (`src/lib/dispositionAction.ts`). Success only when the response row shows the requested disposition for the same dismissal (`dispositionOutcomeFromResponse`); otherwise "Server response did not confirm the record". No optimistic success. Pending always clears (`finally`); a request with no answer in 15 s is aborted → "Outcome unknown — connection lost…" (never hangs). On any error: copy from the server **code** only (server free text is not shown), the board refreshes, stale codes raise the existing version-conflict banner.
- **Error copy:** `METHOD_MISMATCH`, `SESSION_CLOSED`, `SESSION_NOT_ACTIVE`, `VERSION_CONFLICT`/`STALE_VERSION`, `INVALID_TRANSITION`, `ROLE_DENIED`, `CLASSROOM_DENIED`, `CROSS_SCHOOL_DENIED`, `DISMISSAL_NOT_FOUND`, `IDEMPOTENCY_KEY_REUSE`, `VALIDATION`; any other code → "Not recorded — the server refused (CODE). Nothing recorded." (fail closed).
- **Copy rules:** labels are "Recorded: absent", "Recorded: bus (not a vehicle pickup)", "Recorded: walker (not a vehicle pickup)". Standing note: "A recorded disposition is not a pickup release. Holds, cases and pickup authority are unchanged. Corrections are not available here." Two-step confirm ("… It can't be corrected here."). **No undo / correction control** (Q2 open → fail-closed default).
- **Other UI kept safe:**
  - `isRetainedDismissal` is unchanged, so `absent` / `dismissed_other_method` rows still block handoff everywhere (pickup handoff button stays disabled).
  - `supervisionView` gains a `recorded` kind (checked before retained) so a bus/walker/absent row reads "Recorded: …" instead of "Retained / supervised — not collected · safe disposition unavailable". Held and retained presentation unchanged. A `dismissed_other_method` row **without** a valid `otherMethod` keeps the retained presentation (fail closed).
  - On `/classroom`, recorded rows leave the staging board and the supervised-leftovers list and appear under "Recorded dispositions"; the "Remaining" list labels them "Recorded: …".
  - On `/pickup`, recorded rows still appear in the existing retained/not-collected list (no structural change), now summarised "Recorded: bus (not a vehicle pickup) · not a pickup release".
  - `DismissalDto.otherMethod` added (read-only, optional).

## Also done (low priority, P2-120f)

- `test/integration-guardian-pickup.test.ts`: the guardian driver-verification fixture **omits** `authorizationRevision` (literal `1` removed). Backend AR P2-123k-a (`6de37649`) accepts omission; the guardian live suite passed 22/22 with it omitted.
- `test/revision-fallback-p2120g.test.ts`: the "documented exception" check now asserts the fixture sends no `authorizationRevision` key at all. The no-guess/no-null scan still runs over the same file set and passes.
- Not changed (outside the asked scope): `test/integration-live.test.ts` L455 still sends `authorizationRevision: 1` to the legacy `reserveRelease` denial test (it asserts 422 `VISIT_REQUIRED`). Flagged for a possible follow-up.

## Files changed (`apps/teacher-web`)

| File | Change |
|---|---|
| `src/lib/classroomDisposition.ts` (new) | paths, request builders, `recordedDisposition`, labels, eligibility gate, error copy, response→outcome |
| `src/lib/dispositionAction.ts` (new) | one attempt: timeout, pending, server-only outcome |
| `src/components/ClassroomDispositionPanel.tsx` (new) | panel, confirm step, recorded list, notice/errors |
| `src/app/classroom/page.tsx` | wires panel; `recordDisposition`; recorded rows off board/supervised |
| `src/lib/api.ts` | `markDismissalAbsent`, `dismissOtherMethod` |
| `src/lib/holdDisplay.ts` | `recorded` supervision kind + summary |
| `src/components/DismissalCard.tsx` | shows the recorded chip; hold/retain reason block only for held/retained |
| `src/lib/types.ts` | `DismissalDto.otherMethod?` |
| `test/classroom-disposition-p2131t.test.tsx` (new) | 66 unit tests |
| `test/integration-dispositions-p2131t.test.ts` (new) | 13 live direct-API tests (ready; not run) |
| `test/integration-guardian-pickup.test.ts` | omit `authorizationRevision` |
| `test/revision-fallback-p2120g.test.ts` | exception check updated |
| `package.json` | new unit file in `npm test`; `test:integration:dispositions` script |

No edits to `services/cloud-api`, `database/`, `infra/`, `packages/contracts`, `docs/architecture`, roles/auth, or QA harness/oracles.

## Commands and counts (all CST, Thu 2026-12-03)

Evidence: `evidence/test-runs/2026-12-03-p2-131t-teacher/`.

| Suite | Command | passed / failed / skipped / not-run | Time |
|---|---|---|---|
| Baseline unit (main `d15d9b75`) | `npm test` | 357 / 0 / 0 / 0 | 19:23:11 |
| Typecheck | `npm run typecheck` | exit 0 | 19:23:13 |
| Lint (= tsc) | `npm run lint` | exit 0 | 19:23:14 |
| Unit (branch) | `npm test` | **426 / 0 / 0 / 0** (65 suites; +69 tests: 66 new file, +3 net elsewhere from the updated revision scan file set) | 19:23:14 |
| Red check | `red-against-old.txt` | new file vs main `src/`: fails (module missing). 8 targeted mutations (held gate removed, assignment gate removed, vehicle field leak, unknown code fails open, success without confirmation, pending never clears, bus shown as retained, "Released" copy): each fails 1–4 tests | 19:23:01 |
| Live Std+Enh | `live.sh final` → `test:integration` on :4531 | **15 / 0 / 0 / 0**, exit 0 | 19:24:55 |
| Live guardian | `test:integration:guardian` on :4532 | **22 / 0 / 0 / 0**, exit 0 (revision omitted) | 19:24:56 |
| Live dispositions (new) | `test:integration:dispositions` on :4533 | **0 / 0 / 0 / 13 not-run.** Probe only: routes return **404** (`Route POST:/v1/dismissals/:id/mark-absent not found`) and start provisions no roster rows; the suite **fails loud** (13 fail, exit 1), no skips. Not counted as a run. | 19:24:57 |
| Fail-loud guards | `guard-failloud.txt` (all 3 live suites × unset / :4000 / localhost:3002 / unused port) | 12/12 exit 1, 0 pass, 0 skip; guard refuses before any request | 19:25:10–13 |
| QA regression | `run-p2091.sh f0798c06 J1B,J2B,J6` | **30 / 0 / 0 / 0**, exit 0; J2B.06 passed; self-tests exit 0; demo PIDs unchanged | 19:25:22–57 |

The 426 unit count: 357 baseline + 66 new + 3 (the revision scan picks up the 3 new source files).

**Live setup** (`live.sh.txt`): QA `throwaway-pg.sh` (run only) with `infra/tcp-postgres` PostgreSQL 18.4 on `127.0.0.1:55531`; a fresh DB per suite, migrated with `infra/tcp-postgres/migrate.mjs` and seeded with the cloud-api seed; temp cloud-api on 4531/4532/4533, `AUTH_MODE=signed-synthetic`, signed mint JWTs; servers killed and the cluster removed afterwards. Workspace packages were built first (`build-domain.txt`; dist output only). QA regression used its own throwaway PG (root overridden to `/tmp/p2131t-qa-pg`, port 55480 free beforehand).

## Live disposition suite (ready for the live switch)

`test/integration-dispositions-p2131t.test.ts`, product APIs only, every refusal followed by a read-back (state, version, otherMethod unchanged = nothing recorded):
1. fixture: fresh Standard session → roster rows `expected` for room-101 (R2);
2. wrong role: rcc_operator/pickup_staff and school_admin → 403 `ROLE_DENIED`;
3. cross-school header → 403 `CROSS_SCHOOL_DENIED`;
4. another school's record (Pine session, Carol) via Oak → 404 `DISMISSAL_NOT_FOUND`;
5. non-assigned: classroom_staff with no room-101 assignment → 403 `CLASSROOM_DENIED` (fixture: school_admin grants `classroom_staff` to the verifier through `POST /v1/memberships` on the throwaway DB only — the seed has no second Oak classroom);
6. vehicle field (`plate`, `visitId`, `vehicleId`, `receivingStaffId`) or `method: car` → 422 `VALIDATION`;
7. wrong method (bus, no matching plan) → 409 `METHOD_MISMATCH`;
8. stale version → 409 `VERSION_CONFLICT`/`STALE_VERSION`;
9. held student (visit → batch → stage → hold) → 409 `INVALID_TRANSITION`, hold stays;
10. success: Alice absent → 200 row `absent`, version+1, no releaseCommitId; same-key replay returns the stored row, no extra write;
11. final student: absent again / bus on absent with new keys → 409 `INVALID_TRANSITION`;
12. closed session (second session, all rows absent, school_admin close) → 409 `SESSION_CLOSED`;
13. refusal log.

To switch live once P2-131b lands on main: rebase/branch onto it, run `live.sh` (adds the dispositions suite on :4533) and remove the "PROBE ONLY" line. No product code change is expected unless Backend's shape differs from the contract.

## Gaps / questions

- **Server gap (expected):** P2-131b routes and roster provisioning are not on main (`task/P2-131bc-dispositions-exit-close` exists at `d15d9b75` with no commits). Live disposition suite not run.
- **Live coverage gap:** no bus/walker **success** live test — the seed has no bus/walker `pickup_plan` on any date and there is no staff plan-write route (Q3 default refuses without a matching plan). Needs Backend P2-131b to seed a synthetic bus/walker plan for the session date (or a plan workflow). Unit tests cover bus/walker success against the contract 200 fixtures.
- **Contract note:** the contract has no read of the live plan for classroom staff, so the UI cannot pre-hide bus/walker on a plan mismatch; it offers them on unbound rows and shows the server's `METHOD_MISMATCH`.
- **UI rendering note (for review, not a contract change):** `absent` rows were previously shown as "Retained / supervised — not collected". They now read "Recorded: absent" (contract §7 label). Handoff blocking is unchanged.
- **Decisions pending Chandra (not built):** Q1 (others may record), Q2 (corrections — no undo UI), Q3 (method vs plan), and whether the classroom record is the "approved method-specific confirmation" (R4). PRD-009.1 stays Not met / OPEN per ADR-014 R4.
- **Out of scope, untouched:** displays (PRD-006.4), bus routing/logistics, guardian driver-verification UI.

## Hygiene

- Synthetic data only. Demo ports 5432, 4000, 3002, 3003, 5173 were listening before and after with **unchanged PIDs** (`final-ports-*.txt`, QA `demo-pids-*.txt`) and were never contacted.
- Logs saved as `.txt` (root `.gitignore` ignores `*.log`); QA HTTP bodies saved as `.jsonl.txt`; QA screenshots and self-test scratch not committed (matching P2-127u).
- Secret scan (JWT, Bearer, userinfo DB URLs, HMAC secret, passwords): only hits are the `$PW` placeholders in `live.sh.txt`; seed Bearer JWTs were redacted to `<redacted-jwt>` as written; throwaway PG password files were deleted with the clusters.

## Rollback

Do not merge the branch, or revert the code commit `f0798c06` (self-contained to `apps/teacher-web`).

## Next owner

Coordinator: review/merge (`--no-ff`, paths limited to `apps/teacher-web` and `evidence/`). Backend P2-131b: routes + roster provisioning + a synthetic bus/walker plan in seed. Then RG Teacher: live switch run.
