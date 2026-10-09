# TASK-P2-054 — QA API verification of P2-048b on `a505fec` (sql.js, PGlite, TCP Postgres)

Status: **passed, with no failures and no skips in the requested scope.** A few items are not-run or informational; see the tables below.
RG-016 and SEC-004 stay **open**. Simulated G1 is **not** expanded. `userOakRcc` is **not** elevated (it is only used as a caller that must be denied). No product code was changed. No browser run (that comes later, after P2-048c and P2-050b).

## Commit proof
- Product commit under test: **`a505fece8634a7dff10830d40f7bece8bb8f161c`**, the main merge of `task/P2-048b-disassoc-owner` (`e8d52cf` impl, `39b4bab` handoff). Resolved locally; no fetch needed.
- Worktree `/workspace/rideguard-wt-qa-p2054`, branch `task/P2-054-qa-p2048b-api`, created at exactly that SHA. Other QA worktrees were not touched.
- `b147876` (P2-049 merge) **is an ancestor** of `a505fec` (`git merge-base --is-ancestor` exit 0).
- `logs/rev-parse.txt`: 66 timestamped lines. One line before every suite, from 14:47:15 CT to 14:52:21 CT. Every line reads `HEAD=a505fece…` and `productDiffVsA505fec=none` (no diff under services/packages/apps/database/infra). The run never moved off a505fec.
- Main has since moved to `8bbcf59` (P2-051b, CI only). It was **not** tested.

## QA assets reused (all present on a505fec; nothing copied from f10190a/86ce360)
`tests/acceptance/p2-045/{harness,closure-matrix,disassociation-bypass,pg-path-cases}`, `tests/acceptance/{tcp-pg-harness,helpers,tcp-pg-guard-selftest}.ts`.

Test-only changes on this branch:
- `p2-045/harness.ts`: `CLOUD_DB_DRIVER=pg` now goes through the P2-049 guarded `openTcpPgStore()`, with a fresh database per file, dropped on close. Other values are refused as before.
- `tcp-pg-harness.ts`: optional `RG_QA_PG_DB_PREFIX` and `RG_QA_TASK` (defaults unchanged), and `applyProductSchema` is exported.
- New: `p2-054/p2048b-api.test.ts`, `p2-054/harness-pg-guard-selftest.ts`, `p2-054/pg-file-db.ts` (one guarded fresh database per product test file).

## Disposable Postgres
- Embedded-postgres 18.4 binaries were copied from `rideguard-wt-devops-p2032`.
- `initdb` + `pg_ctl` at `/tmp/p2054-pg`, listening on **127.0.0.1:55449**, scram auth, random throwaway password (never logged; logs were scrubbed and grep-verified clean).
- 44 guard rows in `logs/pg-guard.jsonl` show `PostgreSQL 18.4`, `inet_server_addr 127.0.0.1/32`, `inet_server_port 55449`, and a `current_database` that matches the fresh `rg_qa_p2054_*` / `rg_qa_p2054f_*` database.
- Every database was dropped; 0 `rg_qa_%` databases remained before shutdown. The cluster was then stopped and deleted. Logs are kept in `logs/postgres-55449.txt` and `logs/initdb-55449.txt`.
- **Demo untouched:** 5432 / `rideguard_cloud` was never connected (the guard refuses it before any socket opens). Ports 4000/4100/3002/5173 kept the same PIDs before and after. No seed `--force`/`--reset`. QA ports used: 4181–4184 and 4097–4107.

## Matrix (suite × driver), all on a505fec
| Suite | sql.js | PGlite | TCP pg (55449) |
|---|---|---|---|
| Guard self-test, P2-045 harness pg mode (new) | — | — | **11/11** |
| Guard self-test, P2-049 helpers | — | — | **10/10** |
| **P2-054 `p2048b-api.test.ts` (new)** | **24/24** | **24/24** | **24/24** |
| closure-matrix (P2-045) | 31/31 | 31/31 | 31/31 |
| disassociation-bypass (P2-045) | 7/7 | 7/7 | 7/7 |
| pg-path-cases (P2-045) | 3/3 | 3/3 | 3/3 |
| parent-enhanced incl. T24–T29 (helpers.ts) | 24/24 | not-run (harness refuses PGlite by design, P2-049) | 24/24 |
| cancel `pickup-plan-cancel-p2-029a` | 8/8 | 8/8 | 8/8 (per-file DB, used=yes) |
| classroom `classroom-assignment-p2-030a` | 5/5 | 5/5 | 5/5 (used=yes) |
| classroom `apps/teacher-web/test/classroom-filter.test.ts` | 16/16 (no DB) | n/a | n/a |
| membership `exceptions-api-p2-031b` | 8/8 | 8/8 | 8/8 (used=yes) |
| membership `exceptions-api-p2-036` | 3/3 | 3/3 | 3/3 (used=yes) |
| Backend `disassoc-owner-p2-048b` | 40/40 | 40/40 | n/a: file hard-codes sqljs+pglite (40/40, but not on pg) |
| **cloud-api full suite** (`npm test -w @rideguard/cloud-api`) | **334/334** | **334/334** | no native pg mode; see the exploratory row |
| cloud-api, exploratory per-file on TCP pg (30 files, fresh DB each) | — | — | 21 files actually used pg: **171/171**; 9 files hard-code sqljs/pglite: 163/163, but **not** counted as pg |
| contracts `npm test -w @rideguard/contracts` | 90/90 (no DB) | | |

Fail 0, cancelled 0, skipped 0 in every row. Per-row logs are `logs/<suite>-<driver>.txt`, indexed in `logs/results.tsv`.

"used=yes" means `pg-file-db.ts verify` found the tenant seeded by the test file itself in the fresh database (create does not seed). That proves the file ran on that TCP database, not on sql.js. The 9 files that do not use pg are `b1-a2-fixes-p2-042d`, `disassoc-owner-p2-048b`, `event-payloads-p2-042b`, `p2-039-pg-schema-backfill`, `p2-042-pg-cancel-and-migration`, `pg-path-fixes-p2-042g`, `pglite-store-w1-022`, `sqlite-additive-columns-p2-042e`, and `visit-resolve-atomicity-p2-042f`. Each pins its own driver(s).

## A. VISIT_DISASSOCIATED (RG016 §P2-048a.1; OpenAPI authorizeHandoff / reserveRelease / commitDelegationConsumption): passed on all 3 drivers
| Check | Expected (spec) | Actual (sqljs / pglite / pg) |
|---|---|---|
| A1 `POST /dismissals/{id}/handoff`, disassociated visit | 409 VISIT_DISASSOCIATED | 409 VISIT_DISASSOCIATED ×3 (same key, same key retry, new key) |
| A1 control: same fixture technique, visit never disassociated | 200 release_authorized | 200 + releaseCommitId |
| A2 `reserve-release`, disassociated visit | 409 VISIT_DISASSOCIATED, no reservation | 409 ×2; reservations count unchanged |
| A3 reserve (200), then disassociate, then `commit-consumption` | 409 VISIT_DISASSOCIATED | 409 ×3 (same key / retry / new key); delegation `active`, no `consumption_release_commit_id`; reservation row byte-identical, `release_commit_id` null |
| A3 control: reserve, then commit on a clean visit | 200 consumed | 200 consumed + releaseCommitId |
| A5 no re-link | vehicle/family stay null | every disassociated visit: `vehicle_id`/`family_id` null; a re-associate `visits/{id}/resolve` is 409 and the row is unchanged; 1 disassociation record each |
| A6 no signal command | 0 for the sessions | 0 |

**Before/after snapshot proof.** Before and after every rejection, the test captures counts plus full rows of `audit_event`, `outbox_event`, `release_reservation`, `batch`, and `signal_command`, plus delegation (state/version/commit/revision), dismissal (state/version/visit/releaseCommitId), and visit (state/version/vehicle/family) rows. The idempotency_record count is included too. All were **identical** after every rejection on all three drivers. Rows are in `logs/p2048b-api-results-<driver>.jsonl` (`"identical":true,"changed":[]`).

**Fixture used (A1 only, documented).** A dismissal on a disassociated visit cannot reach `ready_for_pickup` through the API, because batch stage is itself 409 VISIT_DISASSOCIATED. The test moves only `student_dismissal.state` to `ready_for_pickup`. Everything else is real API: Enhanced/Standard sessions, visits (not queued), disassociation via `visits/{id}/resolve unknown:true`, delegations via guardian `POST /delegations`, and reserve/commit as pickup_staff.

## B. `POST /exceptions/{id}/owner` (RG016 §P2-048a.2; OpenAPI assignExceptionOwner): passed on all 3 drivers
| Check | Expected (spec) | Actual |
|---|---|---|
| rcc_operator, pickup_staff, guardian, userOakRcc (rcc+pickup) | 403 ROLE_DENIED | 403 ROLE_DENIED |
| Pine-only exception_operator / deactivated exception_operator, X-School-Id Oak | 403 | 403 **CROSS_SCHOOL_DENIED** (global actor guard: no current membership). See observations. |
| Pine operator / Pine admin with X-School-Id Pine on an Oak case; unknown id | 404 NOT_FOUND | 404 NOT_FOUND |
| Owner = guardian-only, deactivated staff, Pine-only staff, no-membership user, unknown uuid, seeded guardian | 422 OWNER_NOT_ELIGIBLE | 422 OWNER_NOT_ELIGIBLE (all 6) |
| expectedVersion omitted / null | 409 VERSION_REQUIRED | 409 VERSION_REQUIRED |
| expectedVersion ahead / behind | 409 STALE_VERSION | 409 STALE_VERSION |
| expectedVersion 0 / "2" | 422 VALIDATION | 422 VALIDATION |
| reason missing / "" / "   " / 42 | 422 REASON_REQUIRED | 422 REASON_REQUIRED |
| ownerUserId non-uuid / missing; unknown key | 422 VALIDATION | 422 VALIDATION |
| bayId | 400 BAY_FORBIDDEN | 400 BAY_FORBIDDEN |
| no Idempotency-Key | 400 IDEMPOTENCY_KEY_MISSING | 400 IDEMPOTENCY_KEY_MISSING |
| Every rejection above | no write | case row, owner-assign audit count, and owner_assigned outbox count all unchanged |
| school_admin first assignment | 200; schema-valid `AssignExceptionOwnerResponse` | 200, ajv-valid; `previousOwnerUserId` null, newOwner A, `actorId`, `reason`, `assignedAt`, three const-false flags; audit `exception_owner_assign`/`exception_case`/success, before null, after A; version +1; status unchanged; no signal write |
| Audit row in DB | actor, previous, new, reason, time, version | `actor_id`, `before_state` NULL, `after_state` A, `reason`, `recorded_at`, `state_version` = v+1 |
| Event | `exception.owner_assigned` per payload schema | 1 outbox row, ajv-valid, `actorRole` school_admin, `sessionId` = session |
| Idempotency replay (same key + same body) | same response, no second write | 200, byte-identical body; audit/outbox/version unchanged |
| Same key + different body (reason or owner) | 409 IDEMPOTENCY_CONFLICT | 409 IDEMPOTENCY_CONFLICT ×2, no write |
| exception_operator reassigns A→B | 200, audited | 200; previous A; audit before A / after B; event `actorRole` exception_operator; old version then 409 STALE_VERSION |
| pickup_staff as owner (active staff) | 200 | 200; that owner then tries to assign: 403 ROLE_DENIED (grants no roles) |

## B-close. Earlier P2-045 "unfinished" row is now reachable: passed on all 3 drivers
An unowned open case plus an acknowledgement gives close 409 ACKNOWLEDGEMENT_INCOMPLETE. The case is then assigned through the new route, and close returns **200**. The case stays unresolved and keeps its owner (RG016 A2: "named owner and one acknowledgement"). closure-matrix 1c (the unowned case still blocks close) is unchanged and still passes, because the spec did not change that rule. **No P2-045 oracle was modified.**

## C. Ownership does not allow self-approval (RG016 B1 separation + P2-048a.2): passed on all 3 drivers
| Check | Expected | Actual |
|---|---|---|
| Owner assigned via the route approves own case | 403 SELF_APPROVAL_FORBIDDEN | 403; approval rows unchanged |
| Owner reassigned to the proposer (owner + proposer) approves | 403 SELF_APPROVAL_FORBIDDEN | 403 (creator also 403) |
| Owner B proposes, then approves own proposal | 403 SELF_APPROVAL_FORBIDDEN | 403 |
| Former owner/proposer of a superseded proposal, now independent, approves | 201 (separation applies to the current owner only) | 201 |
| Approver then becomes owner | approval stops counting; `reviewerStillEligible` false | `reviewerStillEligible` true → **false**; `approvedForCurrentRevision` true → false; `authorizesResolution` false |
| pickup_staff owner approves / proposes / resolves | 403 | approve 403 ROLE_DENIED; propose 403 ROLE_DENIED; resolve 403 ROLE_DENIED |

## Failures
**None.** No spec vs implementation disagreement was found in the scope above.

## Observations (informational; spec silent or open question; not counted as pass or fail)
| # | Observation | Spec status | Suggested owner |
|---|---|---|---|
| O1 | Enhanced `reserve-release` with **`visitId: null`** for a student whose session visit is disassociated returns 200, and `commit-consumption` then returns 200 consumed (all 3 drivers). Handoff stays blocked because it requires the visit. The rule is keyed on the visit, and OpenAPI allows a null `visitId`. | Not covered by P2-048a ("a release for a visit that has a recorded disassociation") | RG Architect / RG Security to decide whether Enhanced reserve must require `visitId` or check the student's session visit |
| O2 | A caller with **no current membership** at X-School-Id (Pine-only, or deactivated) gets 403 `CROSS_SCHOOL_DENIED`, not `ROLE_DENIED`. The status matches. | OpenAPI 403 for this route names only ROLE_DENIED (written for "other roles") | RG Architect: list the global actor code in the 403 description, or confirm |
| O3 | Reassigning to the **current owner** returns 200 and bumps the version (new audit + event) | P2-048a open question 2, not encoded | RG Architect |
| O4 | Replaying the original **pre-disassociation reserve** Idempotency-Key returns the stored 200 (same `reservationId`, no new reservation); commit stays 409 | Idempotent replay; no new state | none (recorded) |
| O5 | `confirm-physical-handoff` on a disassociated visit was not asserted. It is explicitly **not** in the P2-048a list (open question 6) and cannot be reached through the API: a disassociated visit can't reach release_authorized. | Not contracted | RG Architect (open question 6) |
| O6 | `POST /batches/{id}/lock` has no VISIT_DISASSOCIATED, by Coordinator ruling (P2-048a) | Contracted as excluded | none |

## Skips / not-run
| Item | Status | Why |
|---|---|---|
| parent-enhanced on PGlite | not-run | `helpers.ts` refuses PGlite by design (P2-049). Covered on sql.js and real TCP pg instead. |
| cloud-api full suite as one `npm test` on TCP pg | not-run | The suite has no pg harness: `openCloudDb()` in pg mode would share one `CLOUD_DATABASE_URL` database (`migrate:false`) across parallel files. Replaced by the exploratory per-file run (21 files on pg, 171/171). |
| 9 cloud-api files on pg | n/a | They pin sqljs/pglite in code |
| P2-035 delegate journey, RCC Playwright, RCC realapi | not-run | No browser in this task (later, after P2-048c + P2-050b) |
| Concurrent multi-connection races on pg | not-run | Out of scope; single-process harness |

## Table 1: intentionally blocked actions (the product correctly refuses; passed)
| Action | Code |
|---|---|
| Handoff / reserve-release / commit-consumption on a disassociated visit (incl. reserve, then disassociate, then commit) | 409 VISIT_DISASSOCIATED |
| Re-associate a disassociated visit (`visits/{id}/resolve` with a vehicle) | 409 (no re-link workflow, known limitation) |
| Batch / stage / authorize-exit of a disassociated visit (incl. after a rejected resolve) | 409 VISIT_DISASSOCIATED (bypass 7/7 ×3) |
| Owner assign by rcc_operator / pickup_staff / guardian / userOakRcc | 403 ROLE_DENIED |
| Owner assign on another school's or an unknown case | 404 NOT_FOUND |
| Ineligible owner | 422 OWNER_NOT_ELIGIBLE |
| Owner assign without/stale version | 409 VERSION_REQUIRED / STALE_VERSION |
| Owner assign without a reason | 422 REASON_REQUIRED |
| Same Idempotency-Key with a different body | 409 IDEMPOTENCY_CONFLICT |
| Owner (incl. owner + proposer) approving own case | 403 SELF_APPROVAL_FORBIDDEN |
| Owner without a review role proposing/approving/resolving/assigning | 403 ROLE_DENIED |
| Close with an unowned unresolved case | 409 ACKNOWLEDGEMENT_INCOMPLETE |
| All P2-045 A2/B1/C3/D1/E1 denials | unchanged; closure-matrix 31/31 ×3 |

## Table 2: unfinished work / not-run (NOT a pass), re-classified on a505fec
| Item (from P2-045) | Status now | Why | Owner |
|---|---|---|---|
| ~~Owner assignment on an existing case~~ | **resolved: passed** (B, B-close, C ×3 drivers) | P2-048a contract + P2-048b route | — |
| ~~VISIT_DISASSOCIATED on handoff / Enhanced reserve-commit~~ | **resolved: passed** (A ×3 drivers) | Contracted in P2-048a | — |
| Staff picker for owner / responsible staff in RCC | unfinished | RCC owner UI is P2-048c (not merged at a505fec); API only here | RG RCC |
| SECONDARY_APPROVAL_STALE, RESOLVER_IS_APPROVER, SECONDARY_APPROVAL_REQUIRED/INVALID (resolve gate) | not-run | Gate is still unreachable: B1 types have no executable resolution (RG016 B1/C3). Owner assignment does not change that. | RG Backend / RG Architect |
| NO_ELIGIBLE_REVIEWER | not-run | Practically unreachable (RG016 B1) | RG Backend / RG Architect |
| Visit exit / batch close through the API before close | not-run (fixture in closure-matrix) | Still no cloud-api route | RG Backend (edge exit path) |
| `confirm-physical-handoff` vs disassociated visit | not-run | Open question 6; unreachable through the API | RG Architect |
| Enhanced reserve with `visitId: null` (O1) | open question | Not contracted | RG Architect / RG Security |
| parent-enhanced / browser journeys on PGlite | not-run | Harness design (helpers.ts) / no browser in this task | RG QA |

## Evidence
- `logs/results.tsv` (index), `logs/rev-parse.txt`, and `logs/<suite>-<driver>.txt` (node:test spec output, password scrubbed).
- `logs/p2048b-api-results-{sqljs,pglite,pg}.jsonl` (expected vs actual and snapshot proof), `logs/{closure-matrix,bypass,pg-path}-results-*.jsonl`.
- `logs/pg-guard.jsonl` (per-harness and per-file guard rows, `usedByTestFile`, drops), `logs/postgres-55449.txt`, `logs/initdb-55449.txt`.
- `scripts/run-all.sh` (the exact runner), `COMMANDS.md`. Handoff: `evidence/handoffs/TASK-P2-054.md`.
