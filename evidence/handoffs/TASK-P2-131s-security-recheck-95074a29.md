# TASK-P2-131s — Security recheck (RG Security), FINAL target 95074a29

- Owner: RG Security. Run: Sat 2026-12-12; close-out verified Fri 2026-12-18 ~21:07 CT. America/Chicago (CST). Local synthetic only. **No production claims; production NO-GO.** SEC-004 and RG-016 stay **OPEN**.
- Worktree /workspace/rideguard-wt-security-p131s-d07. Branch **task/P2-131s-security-recheck-7908990b** (created from the d07af09b branch task/P2-131s-security-recheck-d07af09b without rewriting history; local main 7908990b and then 95074a29 merged in with --no-ff; my commits touch only tests/security, docs/security, evidence/). Tip: see final commit. Not pushed, not merged to main.
- Targets, in order: **d07af09b** (baseline 1, pre-c4) → **7908990b** (baseline 2, c4) → **95074a29** (FINAL, c5). Contract reference: **b6749e9c** (Architect P2-131a8, §15) plus a10 §17 (12b0790d) for the c5 confirm-physical guard.
- This file replaces the planned TASK-P2-131s-security-recheck-7908990b.md (no separate 7908990b handoff was written; its results are §3 here). Evidence: evidence/test-runs/2026-12-12-p2-131s-security-recheck-{d07af09b,7908990b,95074a29}/.
- Backend claims (c3/c4/c5 handoffs) were treated as claims and re-tested independently. Policy items (P2-131-Q1..Q3 approved; Q-C10, Q-A1, Q-A15 breadth, Q-VC1, Q-VC2, audit retention, C9/NF-28, PRD-009.1 OPEN) are **reported by Coordinator, not verified by me**.

## 1. Per-finding verdicts (final 95074a29)

| Finding | Sev | d07af09b | 7908990b | **95074a29** | Evidence (final) |
|---|---|---|---|---|---|
| NF-33 INV-TERMINAL-VISIT-NO-AUTH (Enhanced) | High | fixed | fixed | **CLOSED** | nf33 ENH 40 cells (4 terminal contexts x 10 ops) 409 INVALID_TRANSITION "Visit is <state>" + 0 writes (whole-DB hash) on sqljs/PGlite/pg; C2W-STALE-PARTY PASS with PROBE_EXPECT=fixed (c2-writers + nf33 STALE); revert blocker visit_party_on_cancelled_visit (dismissalService.ts evaluateRevertBlockers) 409 + 0 writes; pg races R1-R3 24 rounds x 3 PASS, 0 5xx, 0 40P01; guard mutants detected |
| **NF-33-STD (NEW)** Standard release against a terminal visit | **High** | **REPRODUCED** (3 drivers) | fixed | **CLOSED** | see §2 |
| NF-30 non-canonical ids / idempotency target | Medium | OPEN (pg/PGlite residual on mark-absent, dismiss-other-method, revert) | fixed | **CLOSED on sql.js, PGlite and pg** | all 8 writers UPPER path id = 200 with lower-case audit.entity_id / outbox.aggregate_id / idempotency.target on every driver; case-variant same-key replay 200 (1 audit, 1 outbox), different body 409 IDEMPOTENCY_KEY_REUSE, concurrent UPPER‖lower 200+200 a=1 o=1 (pg 12 rounds); mutants removing each canonicalUuidPathId detected on sqljs, PGlite and pg |
| NF-31 batch close reason / payload | Low | PASS | PASS | **CLOSED** | NW-REASON + NW-SCHEMA PASS 3 drivers (batchService.ts:1024 reason batch_closed_exit_confirmed; sorted visitIds; schema validates); contracts tests pass |
| NW-CANON (probe line) | — | true defect (= NF-30 residual) | PASS | **PASS** | c2-writers 7/7, new-writers 5/5 exit 0 on 3 drivers |
| OBS-NF33-STD-REVERT (NEW, observation) | Low | present | present | **OPEN (defense in depth, not blocking)** | §2.4 |
| QA a8 NF-30 revert cells | — | n/a | QA fixture defect | see §5 | tests/acceptance/p2-131q/a8.ts:216-221 |
| Lazy-expiry A1/A3/B3/B5 BAD(4) | — | test defect | test defect | **test defect (stale oracle)** | §4 |
| Known open, unchanged vs Dec 3 | various | | | **OPEN** | C9 audit-read exposure (s4-audit), NF-28 evidenceReference verbatim (s5-rawrow), E6/OBS-9 UPPER visitId/reservationId folded on pg/PGlite (s4-elines BAD(1) on all 3 drivers, same line as Dec 3 and Nov 23), C10 near-miss keys 26/26 (s5-c10), C11-OBS-1 (s6-c11, raw-cased route target register.ts:1502), ruling1 FINDINGS(5) = AU-1 audit stale oracle, SEC-004, RG-016 |

No high severity was downgraded. NF-33-STD was raised as High on d07af09b and is closed only on code evidence (§2).

## 2. NF-33-STD (NEW, High) — write-up

- **Description.** In Standard mode a student could be physically released (handed_over) against a visit that was already **exited** (or otherwise terminal), using a stale visit_student link plus a checkpoint_confirm visit_party from before the visit ended.
- **Workflow.** Standard visit [Jordan, Riley] → guardian-arrival for both (checkpoint_confirm parties) → Riley marked absent → Jordan staged/ready/handed off/confirmed → batch authorize-exit → visit exit (visit **exited**) → school_admin reverts Riley (200, blockers=[]) → Riley staged through a batch on an unrelated visit (Riley stays unbound) → ack/ready → **handoff citing the exited visitId = 200** → **confirm-physical = 200** → Riley handed_over with visit_id = the exited visit. Audits written: marked_absent, disposition_reverted, release_authorized, physical_handoff_confirmed.
- **Reproduced on d07af09b:** sqljs, PGlite and the throwaway pg (evidence/test-runs/2026-12-12-p2-131s-security-recheck-d07af09b/nf33/ and regr/p2-131s-d07-nf33-*.log).
- **Root cause (d07af09b file:line).** dismissalService.ts:610 and :731/:786 called refuseTerminalVisitInScope with requireEnhanced: true, and :699-701 checked the visit state only inside if (mode === 'ENHANCED_SECURITY'). isAssociatedWithVisit (:430-444) and recordedPickupEligible (rf5Eligibility.ts:13-26) never look at visit state. evaluateRevertBlockers (from :1439) does not cover a checkpoint_confirm party on an exited visit. stageBatch (batchService.ts:339) stages without binding a visit.
- **Coordinator's cancelled path** (arrival → absent → cancel(all_students_non_car) → revert → … → handoff with cancelled visitId) was **blocked at revert** on d07af09b: 409 INVALID_STATE visit_party_on_cancelled_visit (dismissalService.ts:1495), 0 writes. Cancelled with no party: arrival/takeover 409 INVALID_TRANSITION, handoff 403 AUTHORIZATION_INVALID, 0 writes. pickup_resolved: blocked at revert by visit_binding_live.
- **Fix (as landed).** c4 (7908990b, f38eb4e2): terminal guard on authorizeRelease and confirmPhysicalHandoff in every mode (requireEnhanced removed; in-tx check unconditional), per b6749e9c. c5 (95074a29, c046bee9): confirm-physical early guard keys on the bound visit (if (row.visit_id)), per a10 §17.3.
- **Regression evidence (95074a29), 3 drivers:**
  - NF-33-STD-EXITED: same chain now ends handoff(Riley, exited visit) = **409 INVALID_TRANSITION, 0 writes**; NF-33-STD-PICKUP_RESOLVED blocked (revert 409 visit_binding_live).
  - STD-MATRIX 15 cells: Standard handoff/confirm/arrival/takeover/QR on cancelled/exited/pickup_resolved refused with 0 writes; STD-MATRIX-CODE: handoff/confirm answer 409 INVALID_TRANSITION (b6749e9c).
  - **c5 delta probe** (p2-131s-95-confirm-cancelled): confirm-physical on a **cancelled** bound visit, Standard and Enhanced x {absent row no commit, release_authorized no commit, release_authorized + matching commit, + mismatching commit} = **8/8 cells 409 INVALID_TRANSITION "Visit is cancelled"**, zero writes by whole-DB hash and by row count/content of audit_event, outbox_event, student_dismissal, vehicle_visit, idempotency_record, release_reservation, visit_party; on sqljs, PGlite and pg. (Fixture note: commit/state on a cancelled visit are fixtures, as there is no product path to them.)
  - **Mutants** (temp detached worktree, never committed): C4-MT3 (both handoff guards back to Enhanced-only), C4-MT6 (both confirm guards Enhanced-only), C4-MT7 (handoff guards removed) DETECTED sqljs+pg; C4-MT1/MT4 (pre-check only) detected by code order; C4-MT2/MT5 (in-tx only) equivalent — the pre-check holds, the in-tx layer only matters under a race. C5-MT1 (guard back to commit-match) and C5-MT2 (early guard removed) DETECTED sqljs+pg by the delta probe.
- **2.4 OBS-NF33-STD-REVERT (Low, observation, not blocking).** On 95074a29 the revert of a disposition whose checkpoint_confirm party sits on an **exited** visit still returns 200 with blockers=[] (evaluateRevertBlockers: qr_presentation_validated excludes checkpoint_confirm; visit_party_on_cancelled_visit covers cancelled only; visit_binding_live allows exited). After c4/c5 the stale party cannot authorize anything (handoff/confirm refuse), so the effect is nil. Recommendation for later: add a visit_party-on-terminal-visit blocker for defense in depth. b6749e9c does not require it.

## 3. NF-30 ruling (Coordinator 1:26 AM CT: canonical on EVERY driver incl. sql.js)

- d07af09b: residual = same root cause and class (raw path id used as the idempotency target on mark-absent / dismiss-other-method / revert; idempotency.ts keys on (actor, route, target, key), target TEXT case-sensitive). pg/PGlite stored UPPER targets; case-variant same-key retry got 409 VERSION_CONFLICT instead of a replay; KEY_REUSE undetected; no duplicate effect/audit/outbox (domain CAS protected). sql.js answered 404 DISMISSAL_NOT_FOUND. Kept OPEN at Medium.
- 95074a29, per driver:

| Driver | 8 writers UPPER accepted + canonical stored ids | case-variant replay / KEY_REUSE (3 dismissal routes + cancel) | mutants (remove canonicalization) | Verdict |
|---|---|---|---|---|
| sql.js | yes (8/8 200, lower-case) | PASS | 3/3 detected | **CLOSED** |
| PGlite | yes | PASS | 3/3 detected | **CLOSED** |
| pg | yes | PASS (+ 12 concurrent rounds each, 200+200 a=1 o=1) | 3/3 detected | **CLOSED** |

  Eight writers: mark-absent, dismiss-other-method, revert, cancel, discard, exit, begin-clearing, batch close. Mixed case was covered by Backend tests, not by my probes (UPPER only).
- Out of NF-30 scope (Architect §15.3 inventory / P2-113 backlog), still OPEN under their own IDs: C11-OBS-1, E6/OBS-9.

## 4. NW-CANON and lazy-expiry triage

- **NW-CANON** = the NF-30 line in p2-131bc probes (c2-writers:184, new-writers:177). On d07af09b it was a **true defect**, not a stale oracle: exactly the three dismissal routes' idempotency.target. PASS on 95074a29, 3 drivers.
- **p2-125s2-lazy-expiry-claims A1/A3/B3/B5 = TEST defect (stale oracle).** They predate P2-123j (38f8cc1a), which added the AU-1 delegation.expired audit in lazyExpireDelegation (delegationService.ts:123; audit :166-195, insert :177). The oracles allow only the delegation row to change. A3: the refused reserve legitimately commits the lazy-expire flip and its paired audit. Amended probe tests/security/p2-131s-d07/p2-131s-d07-lazy-expiry-amended.test.mts (exactly audit_event+delegation, exactly one delegation.expired audit of the AU-1 shape) = **BAD(0) on 3 drivers** on all three targets. Its remaining FINDINGS(7) are pre-existing, documented findings, not regressions: A1 no expired_at column and no outbox event; B2 claimHits never evicted (3000/3001); B4 no Cache-Control: no-store on token responses; B5 a GET performs 25 unaudited sequential row writes; B7 presentation outlives window_end (~56 s). p2-125s-r2-ruling1 FINDINGS(5) are the same AU-1 stale-oracle class.

## 5. P2-131s plan results (sections, counts; "x3" = sqljs, PGlite, pg)

| § | What ran | Result |
|---|---|---|
| 1 Isolation/roles | sections S1-ROLE 46 denial cells (8 routes x non-allowed roles + cross-school) x3; S1-ALLOW 7 cases x3; S1-ADMIN-REASON | PASS. Classroom-scope (teacher unassigned room) NOT RUN by me (QA C-SCOPE cases) |
| 2 Vehicle as evidence | S2-FIELDS 26 cells x3 (plate, vehicleId, licensePlate, visitId, vehicle{} on record/revert/discard + reason enums); S2-UNAVAILABLE x3 | PASS |
| 3 Races/idempotency/casing/mutants | nf33 RACE R1-R3 (pg 24x3); IDEM; c2/new-writers same-key; regression races (r2-races, p2123e, samekey, strand, lockstress); mutants | PASS; full N=48 per-interleaving disposition race matrix of §3.1 PARTIAL (not every interleaving ran at N=48) |
| 4 Holds | S4-HOLD x3 (held row refuses absent, admin absent, other, revert; 0 writes) | PASS |
| 5 Audit | c2-writers + new-writers audit/outbox shape, NW-REASON, NW-SCHEMA, S7 exactly 1 audit per write | PASS |
| 6 C9/NF-28 | s4-audit, s5-rawrow | **BLOCKED** (policy open); findings still present |
| 7 Never release / write-set | S7 write-set 7 cases x3 within {dismissal, visit, batch, audit, outbox, idempotency}; NF-33/NF-33-STD | PASS on 95074a29 (FAILED on d07af09b via NF-33-STD) |
| 8 Migration 0020 | sha + pre-apply on throwaway pg | §6 |
| 9 Roster | S9-ROSTER x3 (1 row per Oak student, 4/4, none cross-school; teacher start 403; 2nd start refused) | PASS |
| 10 Regression set | 35 probes x3 = 105 legs on 7908990b (same set on d07af09b) | 87 clean, 18 known-open legs = 6 probes x3 (ruling1, s4-audit C9, s4-elines E6/OBS-9, s5-c10, s5-rawrow NF-28, s6-c11 C11-OBS-1); identical to the d07af09b run and to Dec 3 sqljs; **no new regression**. Carried forward to 95074a29 (service delta = one guard line, see §7) |
| 11 GO/NO-GO | §8 | |
| 12 Cancel/discard | c2-writers (cancel non-car / false_detection / discard incl. refusals, replay, canonical) x3; ENH cancelled contexts | PASS; §12.2 N=48 races PARTIAL |
| 13 Revert | S12/S13 x3 (close refused while reverted row expected: 409 DISPOSITION_INCOMPLETE; revert with live reservation 409 release_reservation_exists 0 writes; original marked_absent audit byte-identical); STALE blocker | PASS; Q-C10 safeguards **BLOCKED** (policy); OBS-NF33-STD-REVERT noted |

QA P2-131q (tests/acceptance/p2-131q/run.ts, unmodified, CLOUD_DB_DRIVER=pg on the throwaway pg): d07af09b **82/0/14/19** (= Backend c3 after); 7908990b **99/2/14/22** (= Backend c4 claim). The 2 failures are Q131q-15.5.4-nf30-revert-upper-pg / -mixed-pg: **QA fixture defect**, confirmed by reading a8.ts:216-221 — d is captured before the fixture mark-absent (version 1→2) and the revert body reuses d.version, so 409 VERSION_CONFLICT; product revert canonicalization is proven by my probes on 3 drivers. 95074a29: **103/0/14/23** (passed/failed/skipped/not-run, total 140, unexpected=none, derived_exit=0), run 2026-12-12 01:55:03 CST on the throwaway pg (guard OK, port 55941). The 2 NF-30 revert fixture failures seen on 7908990b no longer occur (QA a9 fixture fix landed in main). The 6 pg NF-30 upper/mixed cells pass; the 6 PGlite and 3 sql.js NF-30 cells are not-run by harness design (pg-only runner; sql.js is a separate explicit pass, tests/acceptance/p2-131q/sqljs-nf30.ts), which I did not re-run. My own NF-30 probes cover sql.js and PGlite directly (§3). Q131q-13.2.1-confirmPhysicalHandoff-cancelled and Q131q-15.5.1-std-confirmPhysicalHandoff-cancelled passed.

Suites (sequential): tsc cloud-api exit 0 (empty log); cloud-api tests sql.js 1692 tests / 1683 pass / 0 fail / 9 skipped; cloud-api tests PGlite 1692 / 1683 / 0 / 9; Backend c5+c4+c3+c2+bc+AU-3+s6 targeted files on TCP pg 212 / 200 / 0 / 12 (guard log: 7 files, all resolvedDriver pg on 127.0.0.1:55941, unique rg_sec_p2131s_d07_* DBs, passwords masked); contracts tests passed=321 failed=0. All exit 0, run 2026-12-12 01:44:08–01:54:39 CST, runtime 8b2ed7c7, product diff vs 95074a29 = 0.

## 6. Migration 0020

- 0020 sha256 at 95074a29: **59941e041a0ef3388d3461f2d26e10d7edba5201c4365d7460236c661ab08556** (same as the Dec 3 reviewed value; re-hashed from the working tree on 2026-12-18). database/ unchanged 7908990b → 95074a29.
- Pre-apply query: tests/security/p2-131s/preapply-0020.final.sql (sha256 955bdf35…950e), run on the throwaway pg 127.0.0.1:55941 only, 2026-12-12 01:55:14 CST (mig0020/mig0020-check.log).
- Phase 1 (clean pre-0020 DB built from control 12fe2808 schema + migrations): **P0 all 5 OK** (0019 index 1/1, 0019 columns 2/2, c2 tables 6/6, visit_party source column 1/1, student_dismissal.visit_id nullable 1/1); **P3 blocker list empty**; P2 rows 0; P5 0; pre-apply transaction is read-only (write attempt refused, 0 zz_x tables). Apply #1 ok, apply #2 idempotent (catalog identical); the 3 other_method CHECKs (state, unbound, values) enforce as intended.
- Phase 2 (upgrade over the 211b90bc revision): final revision adds the *_unbound CHECK.
- Phase 3 (fail loud): a 211-revision DB holding other_method='bus' with visit_id makes P3 return the row, and the final apply fails on student_dismissal_other_method_unbound with the whole file rolled back.
- Phase 4: manual inverse restores the pre-0020 catalog (data in other_method would be lost). rg_mig0020 DBs left: 0.
- Verdict: **0020 pre-apply OK** on the throwaway pg. Security does not apply 0020 to the demo DB; DevOps applies it only after this pre-apply query (plan §11 item 10).

## 7. Target deltas verified

- d07af09b → 7908990b service code: dismissalService.ts only (guards in every mode, canonicalUuidPathId on 3 routes), terminalVisit.ts header; database/ unchanged.
- 7908990b → 95074a29 (git diff 7908990b 95074a29 -- services packages database apps): **service code = one change**, dismissalService.ts confirmPhysicalHandoff early guard condition → if (row.visit_id) (+ comment), plus a new test file. packages/contracts: openapi.yaml + validate-schemas.mjs (a10 §17 contract). apps/rcc (serverCodes NON_CONFLICT_409 + tests), apps/parent-web package.json devDeps, two Parent fixtures. **database/: no change.** Because only that guard changed in service code, re-run on 95074a29: delta probe, nf33 (ENH, STALE, STD, RACE, IDEM), c2/new-writers (NW-*, C2W-STALE-PARTY), sections, lazy-expiry, c4/c5 mutants, suites, QA, 0020. **Carried forward from 7908990b explicitly**: the 35-probe regression batch.

## 8. Demo GO / NO-GO — 95074a29 + 0020 (local synthetic only)

**Verdict: conditional GO for a LOCAL SYNTHETIC demo of 95074a29 + migration 0020 only. Production stays NO-GO. SEC-004 and RG-016 stay OPEN.** No production claim; no G1.

Basis (verified 2026-12-18 CT against the committed evidence):
- No High/Critical finding is open on 95074a29: NF-33 (High) CLOSED and NF-33-STD (High) CLOSED on sql.js, PGlite and pg, including confirm-physical on a cancelled bound visit in Standard and Enhanced, with and without a commit (8/8 cells 409 INVALID_TRANSITION, zero writes, 3 drivers). No severity was downgraded.
- NF-30 CLOSED on sql.js, PGlite and pg separately (all writers accept UPPER ids and store lower-case ids; case-variant replay / KEY_REUSE; canonicalization mutants detected, sql.js included). NW-CANON PASS; NF-31 CLOSED.
- Sections probe S1-ROLE, S1-ALLOW/S7, S1-ADMIN-REASON/S2-FIELDS/S6, S2-UNAVAILABLE, S4-HOLD, S9-ROSTER, S12/S13: BAD(0) on 3 drivers. c2-writers 7/7 and new-writers 5/5 on 3 drivers. pg races 0 5xx, 0 40P01.
- 0020 sha256 and pre-apply OK (§6). Suites all exit 0; QA P2-131q 103/0/14/23 (§5).
- Regression set (35 probes x 3 = 105 legs on 7908990b): 87 clean, 18 known-open legs identical to d07af09b and Dec 3; carried forward because the only service change 7908990b → 95074a29 is the confirmPhysicalHandoff guard (verified by git diff).
- Lazy-expiry A1/A3/B3/B5 BAD(4): stale test oracle (AU-1 audit), amended probe BAD(0) on 3 drivers.
- Teardown, manifest and secret scan verified (§10).

Conditions (standing, from plan §11) and limits:
- Synthetic data only; local/throwaway ports; DevOps applies 0020 only after re-running the pre-apply query on a throwaway copy shaped like the demo DB (my pre-apply ran on a clean pre-0020 DB built from control 12fe2808, not on a copy of the demo DB, which Security never touches).
- Demo scripts: lower-case reservationId on commit and lower-case visitId on visit-scoped release routes (E6/OBS-9, still OPEN); no revert after a reserve/commit/handoff; demo teachers keep assigned classrooms; demo does not use abandonment cancels (Q-VC1) or held-batch visits (Q-VC2).
- Free-text reasons stay PII-free; C9 / NF-28 remain OPEN (policy).
- Not run by me: classroom-scope (teacher unassigned room) cases; the full N=48 per-interleaving race matrix (§3.1) and §12.2 N=48 races are PARTIAL; PGlite leg of 0020 apply/re-apply (throwaway pg only).
- Still OPEN, unchanged: OBS-NF33-STD-REVERT (Low, defense in depth), lazy-expiry FINDINGS(7) pre-existing, C9, NF-28, E6/OBS-9, C10 near-miss keys, C11-OBS-1, SEC-004, RG-016. Policy items (Q-C10 etc.) are Chandra's call; approvals are as reported by Coordinator, not verified by me.

## 9. Other items

- Docs relabel (Coordinator 1:26 AM CT), commit 1e8d1fcb, labels only: 23 Q1 → P2-131-Q1 in P2-131s-recheck-plan.md, 1 in ROLE_PERMISSIONS.md; RF-5-inventory.md:297 "Q1" in the unapproved batch header (line dates from 2026-11-07, before P2-131) → P2-076-Q1. **Not relabelled:** access-matrix.csv:50, :51, :53 (P2-131a4 Q1) because the standing rule forbids editing access-matrix.csv (another worker owns it); the branch name task/P2-131-security-matrix-q1q2-a5-review in the plan header (a name, not a label). Note: the Q2 next to P2-076-Q1 in RF-5 was left unchanged, as instructed (only Q1).
- Probe changes: nf33 probe gates the NF-33-STD / Standard 409 code / NF-30 lines as check() on c4+ targets (PROBE_TARGET_C4=0 restores the d07af09b finding() reporting); NF-30 also requires UPPER acceptance on every driver.
- No product code changed. access-matrix.csv not edited. Nothing pushed or merged to main.

## 10. Teardown

Verified 2026-12-18 ~21:07 CT (close-out), from files and live box state:
- Throwaway pg on 127.0.0.1:55941: server log shows start 2026-12-12 00:38:55 CST and "database system is shut down" 01:55:28 CST. pg-teardown.log 01:55:29 CST: **port 55941 closed**, /tmp/pg-p2131s-d07 removed, source manifest UNCHANGED.
- Live check: no listener on any port >= 55000 (ss -tlnp); the only postgres process is the untouched demo instance on 5432 (not queried, not touched). No /tmp/pg-* and no /tmp/mig0020-* directories exist.
- **rg_ databases left: 0 by construction** — the whole private cluster directory /tmp/pg-p2131s-d07 was removed. Caveat: the "rg_ DBs at teardown:" line in pg-teardown.log is **blank** (the count query returned nothing), so the log itself does not show the count. mig0020 log separately records "rg_mig0020 dbs left: 0".
- Source manifest: source-manifest-before.sha256 and source-manifest-after.sha256 are identical (both sha256 f2acb87fb2e8ee4322a65cd3d2028026ab2cb4f498a7778585a9a42aba128c40, 1023 files); a fresh hash of the read-only source binaries on 2026-12-18 also matches.
- **40P01: 0** and deadlock lines: 0 in pg-server.log (grep count 0).
- Secret scan of the 95074a29 evidence dir and this handoff: clean. 0 unmasked postgresql:// URLs (33 masked rgsec:***@ entries); keyword hits are column names (accept_token_hash, authorization_revision) and test names ("Bearer"); the GH_TOKEN value is not present (checked without printing).
- Tracking: pg-server.log and pg-teardown.log were ignored by the root *.log rule and untracked, and source-manifest-after.sha256 was untracked; all three were added (logs with -f) in the close-out commit. Tracked = disk count for the evidence dir afterwards (see close-out commit).
- Hygiene: no node_modules in this worktree; no temp control/mutant worktrees of this run in git worktree list (older p2125s*-control/mutant worktrees belong to earlier tasks and were left alone); df -i /workspace 33%, / 5%.
