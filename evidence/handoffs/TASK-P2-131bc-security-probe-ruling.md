# TASK P2-131bc security probe ruling (BOTH tips): 211b90bc and the c2 merge candidate 3f1c8781

RG Security. Thu 2026-12-03, written 21:15 CT (America/Chicago). Local, synthetic only. No production claim. No G1.
**SEC-004 and RG-016 stay OPEN. Production stays NO-GO. This is not a demo GO.**
Branch `task/P2-131bc-security-probe-ruling` (based on 211b90bc). Nothing pushed, nothing merged, Backend branches and worktrees untouched. No product code changed.

## 0. Rulings

| Tip | Ruling | Conditions (none blocks merge; all required before demo GO unless stated) |
|---|---|---|
| **211b90bc** (Backend P2-131b/c, `task/P2-131bc-dispositions-exit-close`) | **ACCEPT for merge** | NF-30, NF-31 |
| **3f1c8781** (c2: cancel/discard/revert/Q1/Q-A3, `task/P2-131c2-cancel-discard`; includes 7c1920f9 + Architect a5 + merge of main 323c3fd6) | **ACCEPT for merge** with the NF-33 condition below (Medium, Enhanced-mode, found by this review; fix is small and local) | NF-30 (extended to the 3 new events), NF-31, **NF-33 (new)** |

None of the three probe failures was a product defect on either tip. Each was a fixture or oracle that predates ADR-014 roster provisioning.

### Scope check Coordinator asked for (3f1c8781 vs 7c1920f9)
`git diff 7c1920f9 3f1c8781 -- services packages/domain packages/device-adapters database` = **0 files**. The whole non-doc, non-evidence delta is 3 files: `packages/contracts/scripts/validate-schemas.mjs` (+8/-1: now allows domain `discard` and asserts it maps to `closed` only from forming|locked|staging|loading|release_ready, never from held|exit_authorized|clearing|closed), `tests/acceptance/p2-131q/README.md`, `tests/acceptance/p2-131q/cases.ts`. So the 7c1920f9 analysis carries over; everything below was **re-run on 3f1c8781** anyway.

## 1. Per-probe verdicts (same on both tips)

| Probe | Failure on the tip | Verdict | Why |
|---|---|---|---|
| **s5-au3** (4/0/4) | the fixture INSERTs a student_dismissal row after `session start` and hits `UNIQUE(session_id, student_id)` | **(a) legitimate ADR-014 fixture change** | `startSession` now provisions one `expected` row per active student (`rosterProvisioning.ts`, inside the start transaction, before `session.started`). `session.started.after_state` also gained the contracted key `rosterRowsProvisioned` (p2-131a `amendedEvents`). Probe now reuses the provisioned row via UPDATE (INSERT fallback), loads the amended key set (exact set kept), unions the 26 forbidden keys. All security properties still checked on real writes: forced-failure atomicity (insert + commit time), K, R, C, X on 3 drivers. |
| **s6-nf24** (5/4/1) | total-row oracle sees 4 = the provisioned roster | **(a) legitimate oracle change** | The 4 extra rows are exactly the active Oak students (no duplicate, none out of scope; new test P asserts that). Contested-student rows == 1, total == baseline, visits == 1, J bound. The race still yields exactly one winner, 0 5xx, 0 masking on pg (N=24 and N=100). |
| **s6-rraw** (6/5/1) | frozen `17 + 3` writer count sees 22 + 8 (tip 1) / 25 + 11 (tip 2) | **(a) legitimate growth, count replaced by a reviewed key set** | See section 2. Pin is now a key set `kind|file|function|literal` with a per-tip list; a re-pointed, removed or extra writer fails by NAME. |
| s7-nf24c (7/6/1, BAD3) | same oracle class as nf24 | (a) | `dRows/jRows/norm1` applied to B, C, D. |

**Negative control and mutants** prove the updated probes still catch regressions (section 5).

## 2. Raw audit/outbox writer review (R-RAW-1 / R-RAW-2)

Every `INSERT INTO audit_event|outbox_event` in src lives only in `util/rawAudit.ts` and `util/auditEvent.ts` (0 unguarded; 0 UPDATE/DELETE/REPLACE/TRUNCATE anywhere else; every `insertRaw*Event(` call passes `db` first, so none escapes the pin). 23-key core denylist + 26-key AU guard unchanged and re-run (115 dynamic cases, 0 bad).

Pins (kept separately; the probe picks by the presence of the `/v1/dismissals/:dismissalId/revert` route, or `RAW_PIN=211b90bc|7c1920f9`; the route-keyed auto-select means deleting a c2 writer while keeping its route fails as `removed`, never falls back to the smaller pin):
* **211b90bc: 30 sites = 22 audit + 8 outbox** (the 17 + 3 of c5874ffa plus 5 pairs).
* **3f1c8781 (= 7c1920f9): 36 sites = 25 audit + 11 outbox** (the 30 plus 3 pairs: cancel, discard, revert).

### 2a. New writers on 211b90bc (5 audit + 5 outbox pairs; line numbers at 211b90bc)
| Action | File:line audit / outbox | Idempotency target | entityId / aggregateId |
|---|---|---|---|
| dismissal.marked_absent | dismissalService.ts:1183 / :1204 | :1126 path id | `row.id` (DB) |
| dismissal.dismissed_other_method | dismissalService.ts:1319 / :1340 | :1253 path id | `row.id` |
| visit.exited | visitService.ts:970 / :991 | :882 path id | :977 `visitId` (path) / :996 |
| batch.clearing_started | batchService.ts:812 / :827 | :751 path id | :819 `batchId` (path) |
| batch.closed | batchService.ts:991 / :1012 | :910 path id | `batchId` (path) |

### 2b. New writers added by c2 (3f1c8781 = 7c1920f9; line numbers at 3f1c8781)
| Action | Function | audit / outbox | reason (closed enum) | afterState keys (== catalog p2-131a3/a4) | CAS `changes===1` | locks / in-tx re-check |
|---|---|---|---|---|---|---|
| visit.cancelled | visitService.cancelVisit :1187 | :1327 / :1350 | `all_students_non_car` \| `false_detection` (body enum validated :1217, 422 otherwise) | state, version, batchId, reasonCode, studentCount, unboundDismissalCount, actorRole | visit CAS :1299; each unbind CAS :1315 (409 + rollback if not 1) | `lockStudentRelease` per bound student, sorted ids :1259; blockers re-evaluated in tx (`evaluateVisitCancelBlockers` :1111) |
| batch.discarded | batchService.discardBatch :1096 | :1193 / :1213 | `all_member_visits_cancelled` (constant) | state, version, visitCount, actorRole | batch CAS :1173 | `lockBatchAndMembersForUpdate` :1072 (batch row, then member visits ORDER BY id, pg), then `preflight(true)` :1167 re-reads membership (C-VC3); `held` refused first :1135 |
| dismissal.disposition_reverted | dismissalService.revertDismissalDisposition :1496 | :1576 / :1598 | `recorded_in_error` \| `plan_changed` (`readRevertReasonCode`, policy :136) | state, version, reasonCode, visitId(null), visitBindingKept(false), actorRole(school_admin) | CAS :1562 | `lockStudentRelease` :1554 then blockers re-evaluated (`evaluateRevertBlockers` :1423) |

**Q1 school_admin record is NOT a new writer.** It reuses markAbsent (audit :1193 / outbox :1215) and dismissOtherMethod (audit :1335 / outbox :1357); actorRole = `recordRole` and `staffReasonCode` are the only new payload content. Both are in the a4 catalog `amendedEvents` and in the emitter pin (`rawAudit.ts`), and the live probe checks the exact key sets for the admin path too.

R-RAW-1 results for every new site, 3 drivers (sqljs, PGlite, throwaway pg 55933): exactly 1 audit + 1 outbox row per success; payload.auditId == audit id; five effect flags false; same transaction (forced audit-insert failure and forced COMMIT-time failure -> 5xx, **every table unchanged**, clean retry writes exactly one row); refusals (stale version, wrong role, unknown/free-text field, bad enum, blockers, missing reason, wrong state) write **no** audit/outbox/other row and echo no marker; same-key replay writes no second row; no forbidden key, no free text, no PII-shaped value; outbox payloads validate against `packages/contracts/events/*.payload.schema.json` (7/7); audit reason == catalog reason (0 drift). The R-RAW-2 pin == the Architect catalogs: K2 now merges p2-131a + p2-131a3 + p2-131a4 (incl. the `staffReasonCode` amendment) on the c2 tip and requires every pinned dismissal/visit/batch action to be in a catalog.

Races (pg, 12 rounds): same-key x2 and different-key x2 on all 7 scenarios -> one winner, 1 audit + 1 outbox row, 0 5xx; cancel(false_detection) vs mark-absent on the same student -> exactly one winner and a consistent end state (never half-unbound); revert vs revert (different keys) -> one winner. No 40P01 (teardown checks the pg log).

## 3. Findings

* **NF-30 (Medium; extended)** non-canonical ids on pg and PGlite. An UPPER-case uuid in the path is accepted (200) and stored as given. 211b90bc: `visit.exited`, `batch.clearing_started`, `batch.closed` (audit.entity_id, outbox.aggregate_id, idempotency.target). **c2 adds** `visit.cancelled` and `batch.discarded` (audit.entity_id + outbox.aggregate_id + idempotency.target; use the path id, `visitService.ts:1327/1350`, `batchService.ts:1193/1213`) and idempotency.target only for revert/mark-absent/dismiss-other (those use `row.id` for audit/outbox). sql.js refuses it. Fix: use the DB row id (`fresh.id` / `row.id`) for entityId/aggregateId, and lower-case the idempotency `target`, or validate the path param as canonical lower-case uuid at the route. Regression: NW-CANON / C2W NW-CANON (validated clear on 211b90bc with the route-level lower-casing fix, `mutants/` FIX row).
* **NF-31 (Low-Medium)** `batch.closed` drift against the Architect contract: audit reason `batch_closed` (`batchService.ts:1010` at 3f1c8781; :999 at 211b90bc) vs catalog `batch_closed_exit_confirmed`; outbox payload has `visitCount` and lacks `visitIds`, and `reasonCode` const mismatch (schema `batch-closed.payload.schema.json`). Unchanged on 3f1c8781. Fix: Backend aligns code to the schema (or Architect amends the schema). Regression: NW-REASON / NW-SCHEMA.
* **NF-33 (Medium, NEW, c2 only, Enhanced mode)** a CANCELLED visit can still reserve and commit a release after cancel(`all_students_non_car`) + Q2 revert. Reproduced on sqljs and pg: ENHANCED session; visit [J]; guardian-arrival (records a `visit_party`, `source=checkpoint_confirm`); mark-absent 200; cancel non_car 200; revert 200 (student `expected`, `visit_id` NULL, stale `visit_student` + `visit_party` remain); then `POST /v1/visits/{cancelled}/students/{J}/reserve-release` = **200** (writes a `release_reservation`), `commit-consumption` = 200, `driver-verifications` on the cancelled visit = 201. The handoff then stops at 403 `NOT_READY` (the dismissal is unbound and never staged), so I found no path to a physical release; the damage is a committed release authorization against a visit that no longer exists, which then trips the student's own blockers (`release_committed`) for cancel/revert and pollutes custody evidence. Root cause: the Enhanced authorization path never checks the visit state: `authorizationProtocolService.assertVisitScope` (:244-257) only checks existence and session; `assertVisitStudentLink` (:134) accepts a stale `visit_student` row when the dismissal is unbound; `resolveRecordedParty` (:186) accepts the stale party; `verificationService.ts:69-73`. guardianArrivalService already guards terminal states (`:30,:265`), so the guard exists in one path only. The `evaluateRevertBlockers` qr blocker (`dismissalService.ts:1457-1466`) excludes `checkpoint_confirm` parties, so a guardian-arrival party does not block the revert. Fix (small): in `assertVisitScope` and verificationService reject visit states cancelled|exited|pickup_resolved with 409 INVALID_TRANSITION (reuse `TERMINAL_VISIT_STATES`); optionally also add a revert blocker for any visit_party on a cancelled visit. Regression: probe `C2W-STALE-PARTY` (test V in `tests/security/p2-131bc/p2-131bc-c2-writers.test.mts`) must flip to PASS; keep C-VC1 dynamic checks. The two independent guards that DO hold: false_detection needs a `visit_disassociation` (which makes reserve/commit refuse `VISIT_DISASSOCIATED`), and an absent student is `STUDENT_UNAVAILABLE` until reverted. Q2 revert is what re-opens the window, so NF-33 belongs to the c2 review of C-VC1 x Q2.

Pre-existing stale oracles, identical on the control 12fe2808, unrelated to either tip: lazy-expiry A1/A3/B3/B5 (BAD 4) and elines E6 (BAD 1); known open FINDINGS in s4-audit, s5-c10, s5-rawrow, s6-c11 (unchanged).

## 4. Before / after counts (tests / pass / fail; every number from the logs under `evidence/test-runs/2026-12-03-p2-131bc-security-probe-ruling/`)

| Probe | 211b90bc before | 211b90bc after | 3f1c8781 before (originals, `tip3f-before/`) | 3f1c8781 after (`tip3f-after/`) |
|---|---|---|---|---|
| s5-au3 | 4/0/4 | 4/4/0 sqljs, pglite, pg | 4/0/4 x3 drivers | 4/4/0 x3 |
| s6-nf24 | 5/4/1 | 5/5/0 x3 (+pg N=100) | 5/4/1 x3 | 5/5/0 x3 |
| s6-rraw | 6/5/1 | 6/6 x3 | 6/5/1 x3 | 6/6 x3 (36-site pin) |
| s7-nf24c | 7/6/1 (BAD3) | 6/6 x3 (+pg N=100) | 7/6/1 x3 | 6/6 x3 |
| new-writers (tip 1, 5 events) | n/a | 6 tests, 5 pass + known findings | n/a | known findings NF-31 (+ NF-30 on pg/PGlite) |
| **c2-writers (new, 7 scenarios + S + V)** | n/a | n/a | n/a | 8 tests; pass 7; the 1 non-pass is the finding exit (NF-30 pg/PGlite; **NF-33 all drivers**); BAD(0)=[] on all 3 drivers |
| regression batch sqljs, 36 probes | 36 probes, same set as control | | | 36 probes: only the control's pre-existing failures + known findings (`regr-c2/BATCH-SUMMARY.txt`) |

Suites on 3f1c8781 (sequential; `suites-c2/SUITES-LOG.txt`): see section 7.

## 5. Mutants and negative controls (`mutants/` for 211b90bc, `mutants-c2/` for 3f1c8781)

Negative controls (unmutated, updated probes) CLEAN on both tips.
* 211b90bc (16 rows): 14 DETECTED; 1 MISSED = **equivalent mutant** (mark-absent `changes===1` guard alone; the advisory lock + in-tx re-check serialise it; the combined mutant IS detected); fix-validation row proves the NF-30 route-level fix clears the finding.
* 3f1c8781 (13 rows): lost cancel audit, re-pointed discard outbox (pin by name), discard forbidden key `note`, revert extra key `studentName`, cancel false_detection w/o `student_not_expected`, revert w/o `visit_binding_live`, admin reason optional, discard w/o in-tx membership re-check, discard outbox via raw INSERT (bypass): **all DETECTED**. Comment-only control CLEAN. `MUT-revert-no-lock-pg` CLEAN = **equivalent** (single CAS UPDATE + in-tx re-check protect it; the lock only reduces conflict noise). Two mutants were first MISSED because of probe flaws (false_detection fixture lacked the disassociation row so a different blocker fired; classifier ignored thrown test errors); both fixed in the probe and re-run DETECTED.

## 6. Migration 0020 (`database/migrations/0020_p2_131_dismissal_other_method.sql`)

* sha256 at **3f1c8781 and 7c1920f9**: `59941e041a0ef3388d3461f2d26e10d7edba5201c4365d7460236c661ab08556` (46 lines).
* sha256 at **211b90bc**: `0d72b25d22a867277d7eabff13d445103472cff656990ec373b4f656ad1e98c6` (28 lines). **The file CHANGED between the tips**: the c2 revision adds `CHECK student_dismissal_other_method_unbound (other_method IS NULL OR visit_id IS NULL)` (Q-A5). Any DB that already ran the 211b90bc revision needs the re-run to get that constraint. `infra/tcp-postgres/migrate.mjs` re-applies every migration file on every run (no tracking table, one multi-statement query per file = implicit single transaction, any error aborts loud and names the file), so the re-run happens naturally.
* **Additive: yes.** One nullable column + 3 named CHECKs; no DROP, no UPDATE/DELETE, no backfill.
* **Idempotent: yes** (verified on a throwaway pg): `ADD COLUMN IF NOT EXISTS` + `pg_constraint` guards; catalog identical after the second apply. Also verified the upgrade path 211b90bc revision -> final revision adds exactly the third CHECK.
* **Fails loud: yes** (verified): a DB that holds `other_method='bus'` with a `visit_id` makes the final revision fail with `check constraint "student_dismissal_other_method_unbound" ... is violated by some row`, and the whole file rolled back (constraints stay at the 2 of the 211 revision). The final pre-apply query's P3 returns that row first.
* **Reversible: manually, not shipped.** No down migration. Inverse (DROP the 3 constraints, DROP COLUMN other_method) restores a catalog identical to pre-0020 (tested); data in `other_method` is lost on the column drop, rows are otherwise untouched. A pre-apply backup is the real rollback.
* Lock: ADD CONSTRAINT CHECK = ACCESS EXCLUSIVE + a scan, three times; apply with no live traffic.
* Constraint semantics verified (rolled-back inserts): van rejected; other_method on `expected` rejected; other_method with `visit_id` rejected; `absent` keeping `visit_id` allowed.
* Final READ-ONLY pre-apply query: `tests/security/p2-131s/preapply-0020.final.sql` (supersedes the provisional file). Changes vs provisional: P0 verdict column and extra dependency checks (c2 tables, `visit_party.source`, `visit_id` nullable); **P1 now lists all 3 constraint names** and classifies clean / 211-revision / final; **P3 is always runnable** (`to_jsonb(d)->>'other_method'`; the provisional version errors before the column exists) and also catches `visit_id` set; P7 ordered; P8 row counts to prove 0020 changes no row; `SET LOCAL statement_timeout`/`lock_timeout`. Run on the throwaway pg only: clean DB (all P0 OK, P1 empty, P3 empty), 211-revision DB (P1 shows exactly 2 constraints) and a violating DB (P3 returns the row), plus a write attempt inside the transaction fails (`cannot execute CREATE TABLE in a read-only transaction`). Log: `mig0020/mig0020-check.log`. **Not executed against the demo database.** GO rule: all P0 OK, P2 succeeds, P3 empty.

## 7. Product suites on 3f1c8781 (sequential)
| Suite (`suites-c2/`) | Result |
|---|---|
| `tsc -p services/cloud-api --noEmit` | exit 0 |
| cloud-api tests, sql.js, `--test-concurrency=1` | **1632 tests, 1631 pass, 0 fail, 1 skip** (211b90bc: 1606/1605/0/1) |
| cloud-api tests, PGlite | **1632 / 1631 / 0 / 1 skip**, exit 0 |
| Backend c2 + 131bc + au3 + p2-123m files on the throwaway TCP pg | **121 / 121 / 0** (the c2 file `p2-131c2-cancel-discard-revert.test.ts` included) |
| `packages/contracts` `npm run test` (includes the new domain-discard assertion) | **passed=303 failed=0** (211b90bc: 285) |

Backend claims 1578 passed / 0 failed / 1 skipped with 43 files not run on the full TCP pg. I did not run the full TCP-pg suite; my numbers above are sql.js + PGlite (full) and a 4-file TCP-pg subset, all green, so I neither confirm nor dispute the 1578 figure. The 43 not-run files were not the subject of this review.

## 8. Spot-check of the c2 claims (code read plus the dynamic probe above; 3f1c8781 line numbers)

| Claim | Evidence | Result |
|---|---|---|
| **C-VC1** roster/close/unresolved driven by `student_dismissal`, stale `visit_student` never hides/reconciles an expected student, never blocks a later bind | `reconciliationDetails.ts:3-4`; `visitService.ts:1321` leaves `visit_student` in place; bind path accepts `expected` + `visit_id IS NULL` (`visitService.ts:578-590`); dynamic: after false_detection the student stays `expected`, a later `POST /v1/visits` re-binds it 201, and mark-absent works | PASS for roster/close/unresolved/rebind. **But see NF-33**: the stale links still authorize the Enhanced release path after Q2 revert. |
| **C-VC2** false_detection with any non-expected bound student is refused whole | `visitService.ts:1173-1175` `student_not_expected` blocker; expected rows collected before the CAS; each unbind CAS `visitService.ts:1315` throws 409 (rolls the tx back) if not 1; `not_disassociated` :1136; dynamic: absent student -> 409 `INVALID_STATE student_not_expected`, zero table change, row still absent+bound; race vs mark-absent -> one winner, never half-unbound (12 pg rounds) | PASS. Mutant removing the blocker DETECTED. |
| **C-VC3 / Q-A11** discard re-reads membership in the write tx; `held` never discards | `batchService.ts:1072-1089` locks batch then members; `preflight(true)` :1167 re-reads `memberVisitsCancelled` :1058; `held` -> 409 INVALID_TRANSITION :1135 (checked before RECONCILIATION_INCOMPLETE); domain matrix allows discard only from forming/locked/staging/loading/release_ready (contracts validator now asserts it); dynamic: live member -> 409 `RECONCILIATION_INCOMPLETE`, zero change | PASS. Mutant that skips the re-check DETECTED. |
| **Q2 revert** `POST /v1/dismissals/{id}/revert` | route `routes/register.ts:1622` `requireRole(DISPOSITION_REVERT_ROLES = [school_admin])` -> teacher and rcc 403 (R test); session must accept live writes `dismissalService.ts:1521`; `reasonCode` required, closed enum (`policy:136`), free text 422; source states absent/dismissed_other_method only (state machine; `expected` revert = 409 INVALID_TRANSITION); blockers `student_held`, `physical_handoff_recorded`, `release_committed`, `release_reservation_exists`, `qr_presentation_validated`, `already_released_on_date`, `visit_binding_live` (:1423-1490), evaluated across ALL sessions of the school date for the student; the audit trail of the original disposition is kept (history test: original `marked_absent` audit row unchanged); success clears `visit_id` and `other_method` in one UPDATE (:1554-1562) so the new CHECKs hold | PASS as claimed, with the NF-33 interaction. Not driven dynamically: the release-based blockers (held, handed_over, reservation, commit) are code-read only here; the full P2-131s run covers them. |
| **Q1** school_admin record | `policy:22-24` roles; `readRecordReasonCode` required for school_admin (mutant DETECTED); assigned-classroom check skipped only for school_admin `dismissalService.ts:1090-1092`; audit/outbox carry actorRole + staffReasonCode | PASS. A user holding both roles gets school scope (`dispositionRecordRole` prefers school_admin); intended. |
| **Q-A3** STUDENT_UNAVAILABLE | `visitService.ts:578-581` (create visit), `releaseAvailability.ts:7-10` used by arrival, reserve, commit, verification, claim; dynamic: absent student cannot enter a visit, 409 STUDENT_UNAVAILABLE, no write | PASS. |

## 9. Teardown and hygiene
* Throwaway pg: private `/tmp` copy of the binaries, port 55933 (>= 55000), source manifest `sha256` before == after (UNCHANGED), unique DB per leg/phase, password never logged (masked, `pw` deleted). The demo Postgres on 5432 and `rideguard_cloud` were never touched.
* Teardown (`pg-teardown.log`): port 55933 closed, **0 `rg_` databases** (counted on a short restart because `pg-throwaway.sh down` exited early on `grep -ci` returning 1 under `pipefail`; fixed with `|| true` in the script and the remaining steps finished by hand, both logged), **40P01 count 0 / deadlock lines 0** in the full server log, `/tmp/pg-*` removed.
* Probe edits (tests/security only): `p2-125s6-rraw` (per-tip pins, K2 over p2-131a + a3 + a4), `p2-125s5-au3`, `p2-125s6-nf24`, `p2-125s7-nf24c` (carried from the first tip). New: `p2-131bc-c2-writers.test.mts`, `tools/{mutants-c2,run-batch-c2,run-suites-c2,mig0020-check,link-node-modules}.sh`, `tests/security/p2-131s/preapply-0020.final.sql`. Every probe edit is commented in-file (`P2-131bc ruling`) and keeps the original assertion strength; no assertion was weakened.
* Logs are root-`.gitignore`d (`*.log`): force-added; tracked count checked against disk before each commit. `node_modules` was symlinked from `rideguard-wt-architect-p131a4` (Backend c2's own `node_modules` disappeared mid-task); symlinks, built `dist` and the temporary mutant worktree removed at the end. Tests were run strictly sequentially.

## 10. Drafts for Coordinator and routing
**To Coordinator (draft, for the parent to send):**

> RG Security, P2-131bc ruling, Thu 2026-12-03 9:30 PM CT. Local synthetic only; SEC-004 and RG-016 stay OPEN; production NO-GO; not a demo GO.
> 1. **211b90bc: ACCEPT for merge.** s5-au3, s6-nf24, s6-rraw (and s7-nf24c) failed because fixtures/oracles predate ADR-014 roster provisioning, not because of a defect. Probes updated minimally, assertion strength kept, negative control + mutants prove they still catch regressions. rraw is now a reviewed key-set pin (30 sites). Conditions NF-30, NF-31 (below).
> 2. **3f1c8781 (c2 merge candidate): ACCEPT for merge, with NF-33.** I verified `git diff 7c1920f9 3f1c8781` over services, domain, device-adapters and database is empty; only the contracts validator and p2-131q acceptance cases changed. Everything re-run on 3f1c8781: au3 4/4, nf24 5/5, rraw 6/6 (36-site pin: 25 audit + 11 outbox; the c2 additions are cancel, discard, revert; Q1 admin record reuses markAbsent/dismissOtherMethod), nf24c 6/6 on sqljs/PGlite/pg; cloud-api sql.js and PGlite 1632 tests / 0 fail / 1 skip; Backend c2 + 131bc files on throwaway pg 121/121; contracts 303/0; tsc 0. All new writers: same tx, changes===1, closed-enum reasons, no refusal audit, no PII, schema-valid, forced-failure atomic, 12-round pg races clean.
> 3. **Migration 0020 changed after 211b90bc**: sha256 at 3f1c8781 = 59941e04...ab08556 (46 lines; adds CHECK `other_method_unbound`; 211b90bc was 0d72b25d...e98c6, 28 lines). Additive, idempotent (applied twice, catalog identical), fails loud and rolls back (tested with a violating row), reversible only by manual inverse (tested; column data lost). migrate.mjs re-applies every file, so a DB that ran the 211 revision picks up the third CHECK on the next run. Final read-only pre-apply query: `tests/security/p2-131s/preapply-0020.final.sql` (supersedes the provisional one; run it before the demo migrate; P3 must be empty).
> 4. **New finding NF-33 (Medium, c2, Enhanced mode):** after cancel(all_students_non_car) + Q2 revert, the cancelled visit can still reserve/commit a release and take a driver verification (stale visit_student + visit_party; Enhanced authorization never checks visit state; revert's QR blocker excludes checkpoint_confirm parties). Handoff stops at NOT_READY, so no physical release path found, but it writes a committed release against a dead visit. Fix: reject cancelled/exited/pickup_resolved visits in `assertVisitScope` and verificationService (reuse guardianArrival's `TERMINAL_VISIT_STATES`); optional revert blocker for any visit_party on a cancelled visit. Regression: probe C2W-STALE-PARTY must flip to PASS. Please route to Backend (merge may proceed; must be fixed before demo GO).
> 5. Routing: **NF-30** (Medium; UPPER-case path ids stored non-canonical on pg/PGlite: visit.exited, batch.clearing_started, batch.closed, plus c2 visit.cancelled, batch.discarded; fix with row ids + lower-cased idempotency target or route-level canonical-uuid validation) and **NF-31** (Low-Medium; batch.closed reason/schema drift: code `batch_closed` + visitCount vs contract `batch_closed_exit_confirmed` + visitIds) to Backend; NF-31 also to Architect to decide which side moves. Q-C refusal-audit policy untouched.
> Branch task/P2-131bc-security-probe-ruling, tip = the commit that contains this handoff (see `git log`; also in the agent report). No push, no merge. I did not touch task/P2-131-security-matrix-q1q2-a5-review (7f66f0c4).

**Asks for the parent:** send/route the draft above (I sent nothing); get Backend to take NF-30 / NF-33 and NF-31 (with Architect). No NEEDS_BROWSER items.
