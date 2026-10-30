# P2-111s: Security recheck of the NF-17 fix (Backend P2-111) on local main efce4fd

Run: 2026-10-30, 14:46 to 15:10 CDT. Synthetic, local only. No product code was changed. All runs were sequential.
Product under test: efce4fd. The worktree HEAD carries evidence-only commits on top of it; suites-product-identity.log shows 0 non-evidence files differ from efce4fd.
Control: 66775d3, a detached worktree at /workspace/rideguard-wt-security-p2108s-66775d3.

## Step 1: delta review (diff-66775d3-efce4fd.md)
- Product delta: one file, `services/cloud-api/src/services/authorizationProtocolService.ts`, in validateQrPresentation at :615-630.
  - It does `SELECT ... FROM visit_student WHERE visit_id=? AND student_id=?`. If the student is not on the visit, it returns `200 {valid:false, reasonCode:'WRONG_SCOPE', message:'Pass is not for a student on this visit'}` with every id field null.
  - The check runs before the re-read (:633) and before recordDelegateVisitParty (:640).
  - It runs after the grant-state returns (revoked, expired, consumed, not active).
- No migration, schema or .sql file changed. Code-only restart: confirmed.
- Tests changed:
  - new test/qr-validate-student-visit-p2-111.test.ts;
  - authorization-protocol-p2-004.test.ts, where Riley's pass is now validated on a new Riley visit (vehicle_visit plus visit_student for Riley) instead of Jordan's visitOakEnhanced. The assertions are unchanged: v1/v2 return 200 valid:true and validate does not consume.
  - **The fixture change is legitimate.** The old fixture validated Riley's pass against a visit that carries only Jordan. That is exactly the NF-17 bug, and no assertion was weakened.
- Other changes in the range are QA P2-108d harness and test files (tests/acceptance/p2-108d, tests/e2e-journeys/p2-091) and Security/QA evidence. None of them is product code.
- Backend's claim holds as worded: validate refuses a pass whose student is not in visit_student, before any write. The claim is narrower than NF-17, though (see step 2).

## Step 2: NF-17 probe (probe-p2111s-nf17.test.mts)
For each refused case the probe takes a snapshot of these tables before validate, after validate, and after a same-key replay: visit_party, audit_event, outbox_event, delegation, qr_presentation, release_reservation, driver_verification and student_dismissal.

A refused case PASSES only if all of these hold:
- it returns 200 valid:false;
- every id/echo field is null;
- the body contains no UUID and no student name;
- nothing was written;
- the replay is identical and adds no writes;
- the idempotency_record holds no student id or name.

Reserve, commit and handoff are then attempted and must be blocked.

| case | control 66775d3 sqljs/PGlite/pg | efce4fd sqljs | efce4fd PGlite | efce4fd pg |
|---|---|---|---|---|
| P0-control | PASS/PASS/PASS | PASS | PASS | PASS |
| i-other-student | FAIL/FAIL/FAIL | PASS | PASS | PASS |
| i-b-sibling | FAIL/FAIL/FAIL | PASS | PASS | PASS |
| ii-a-dismissal-elsewhere-still-on-visit | FAIL/FAIL/FAIL | FAIL | FAIL | FAIL |
| ii-b-dismissal-elsewhere-and-removed | FAIL/FAIL/FAIL | PASS | PASS | PASS |
| iii-removed-from-visit | FAIL/FAIL/FAIL | PASS | PASS | PASS |
| iv-other-date-not-on-visit | FAIL/FAIL/FAIL | PASS | PASS | PASS |
| v-disassociated-visit | FAIL/FAIL/FAIL | FAIL | FAIL | FAIL |
| vi-date-only | FAIL/FAIL/FAIL | FAIL | FAIL | FAIL |
| vi-b-date-and-dismissal-elsewhere | FAIL/FAIL/FAIL | FAIL | FAIL | FAIL |
| X-cross-school | PASS/PASS/PASS | PASS | PASS | PASS |
| O-revoked-wrong-visit-echo | FAIL/FAIL/FAIL | FAIL | FAIL | FAIL |

What each case sets up:
- i: pass A against a visit carrying only B. i-b: pass B against a visit carrying only A (the sibling case). Pass A on a visit carrying A and B correctly validates.
- ii-a: A's dismissal is bound to another visit while A is still in visit_student here. ii-b: the same, and A is also removed from this visit. iii: A is removed from the visit.
- iv: a session on a different date whose visit does not carry A.
- v: a visit that carries A but has a visit_disassociation row.
- vi: a session on a different date (2027-03-04) whose visit carries A, with the dismissal bound to it (date mismatch only). vi-b: the date mismatch, plus the dismissal bound elsewhere.
- X: X1 is an Oak pass against a Pine visit with an Oak verifier. X2 is the same with a Pine verifier. X3 is a Pine pass against an Oak visit. All three return WRONG_SCOPE with no writes.
- P0, positive control: valid:true and exactly 1 visit_party row. Re-validating with a new key leaves 1 row and adds 0 qr audits. A same-key replay is identical; on PGlite/pg only the JSON key order differs (PORTING.md). Reserve, commit and handoff all return 200.
- O, an observation and not part of the verdict: a revoked pass against a visit that does not carry the student returns GRANT_REVOKED and echoes 4 id/state fields. This ordering predates the fix.

Remaining gap, identical on all 3 drivers: in ii-a, v, vi and vi-b, validate returns **valid:true** and **writes a visit_party row plus an audit_event row** (one each; a replay adds nothing). Downstream is still blocked in every case:
- ii-a: reserve 409 VISIT_MISMATCH, handoff 409 NOT_ASSOCIATED;
- v: reserve and handoff 409 VISIT_DISASSOCIATED;
- vi: reserve 409 DELEGATION_DATE_MISMATCH, handoff 403 AUTHORIZATION_INVALID;
- vi-b: reserve 409 DELEGATION_DATE_MISMATCH.

In all four cases the pass belongs to a student who IS on the visit, so the wrong-child release path is closed. What is left is incomplete scope at validate time (spec 05:15 requires the scan to verify school/session/window/clock): staff get a green badge for a disassociated visit, a wrong-day pass, or a visit the child's plan no longer uses, and a stale visit_party row is recorded.

**NF-17: PARTIAL.** It is still Low, with a narrower scope than before.

The remaining fix, in validateQrPresentation before recordDelegateVisitParty:
1. Require the student's dismissal for this session to be bound to this visit. Use assertVisitStudentLink :122 as a predicate and return valid:false.
2. Check delegation.school_date against the session's school_date (assertDelegationDate :152) and return valid:false.
3. Call assertVisitNotDisassociated (visitService :781) and return valid:false.
4. Optional: move the visit-binding checks ahead of the grant-state returns (OBS-8), and use a single neutral WRONG_SCOPE message (OBS-7).

## Step 3: regression (efce4fd)
| probe | sqljs | PGlite | pg |
|---|---|---|---|
| p2091s-nf9 (NF-9a/b/c) | 10/10 | 10/10 | 10/10 |
| p2091s (QR-related P2-091s) | 26/26 | 26/26 | 26/26 |
| p2101s | 14/14 | 14/14 | 14/14 |
| p2101s-nf10 (NF-10; NF-14 V7 accepted 8/8, so it **still reproduces**) | 8/8 | 8/8 | 8/8 |
| p2101s-nf11 | 5/5 | 5/5 | 5/5 |
| p2108s-tokens (NF-13/15) | 7/7 | 7/7 | 7/7 |
| p2108s-nf16 | 8/8 | 8/8 | 8/8 |
| p2106s-inv (NF-12/16) | 31/31 | 31/31 | 31/31 |
| p2106s-tokens | 5/5 | 5/5 | 5/5 |
| p2108s-qr-wrongchild (Q1/Q4b now valid:false WRONG_SCOPE; Q4a and Q6 still valid:true) | 8/8 | 8/8 | 8/8 |
| p2110s-deleg (pg 24x2, 12x3: 5xx=0, dup=0, token leak 0) | 8/8 | 8/8 | 8/8 |

Full suites, all sequential after the pg teardown:
- tsc: exit 0
- npm on sql.js: 1114 tests, 1113 pass, 0 fail, 1 skipped
- npm on PGlite: 1114 tests, 1113 pass, 0 fail, 1 skipped (includes Backend's P2-111 test on both drivers)
- teacher-web: 270/270
- parent-web: 79/79
- contracts: 213/0

## pg hygiene
- Private /tmp copy of the embedded-postgres 18.4 binaries; port 127.0.0.1:55883 with scram auth; the password was kept in a 0600 file and never logged.
- 13 DBs, one per probe file, all prefixed rg_sec_p2111s_ and dropped afterwards.
- Guard log: 13/13 entries on 55883, all masked; 0 entries for 5432 or rideguard_cloud.
- Teardown: 0 leftover DBs, server stopped, 0 listeners on 55883, /tmp removed.
- Source manifest before and after: 5a7749a46df632d6, 1037 entries, unchanged.
- 5432 belongs to another process and was never connected to.

## Notes
- setup.out MISFIRE: the first build-all run still had the P2-108s worktree path hardcoded, so it rebuilt /workspace/rideguard-wt-security-p2108s. Only gitignored build output was touched, and that worktree stayed clean. build-all.sh now requires W and TAG, and efce4fd was rebuilt (build-all-efce4fd.log, 12/12).
- The "builds-fail=1" in setup.out is a counting artefact.
