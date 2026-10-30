# TASK-P2-111s: Security, independent NF-17 recheck on local main efce4fd (Backend P2-111)

- Owner: RG Security.
- Branch: task/P2-111s-security-nf17-recheck, on top of efce4fd. Evidence only; not pushed.
- Evidence: evidence/test-runs/2026-10-30-p2-111s-security-nf17-recheck/ (README.md has the full detail).

## Result
| item | status | evidence |
|---|---|---|
| Product delta 66775d3..efce4fd | Only authorizationProtocolService.ts validateQrPresentation :615-630, a visit_student check. No migration, schema or .sql change. | diff-66775d3-efce4fd.md |
| p2-004 fixture change | Legitimate. The old fixture depended on the bug (Riley's pass on a Jordan-only visit); the assertions are unchanged. | diff-66775d3-efce4fd.md |
| Backend claim | Holds as worded: a student not in visit_student gets 200 valid:false WRONG_SCOPE, ids null, no writes, replay identical. | probe-p2111s-nf17-* |
| **NF-17** | **PARTIAL (Low).** Cases i, i-b, ii-b, iii and iv are now refused on sqljs, PGlite and pg. Cases ii-a (dismissal bound elsewhere, still in visit_student), v (disassociated visit) and vi/vi-b (session-date mismatch) still return valid:true and write 1 visit_party and 1 audit_event row. Downstream reserve, commit and handoff are blocked in every case. The control on 66775d3 reproduces all ten. | case-table.md |
| Positive control, cross-school, replay | PASS on all drivers. | P0, X |
| Regression (11 probe files x 3 drivers) | All green. NF-14 V7 still reproduces (8/8). P2-110 on pg (24x2, 12x3) is clean. | runner-pg-regression.out, probe-*-efce4fd-*.log |
| Full suites | tsc 0; npm on sql.js and on PGlite 1113/0/1 each; teacher-web 270; parent-web 79; contracts 213. | *-test*.log |
| pg hygiene | 13 DBs dropped; guard log 13/13 on 55883, masked; manifest unchanged (5a7749a4, 1037 entries); /tmp removed; 5432 untouched. | pg-*.log |

## Disposition: efce4fd follow-up demo restart (code only), local synthetic demo only
**GO-with-notes.**
- The fix closes the wrong-child validate path.
- There are no regressions and no migration.
- The remaining NF-17 gap cannot release a child, because downstream blocks every case.

Notes:
- Do not script a demo step that expects a scan on a disassociated or wrong-day visit to show red; it will show green.
- OBS-6 still applies.
- This makes no production claim.

## Remaining fix (Backend; Architect for contract wording)
In validateQrPresentation, before recordDelegateVisitParty, return valid:false with a neutral code in each of these situations:
1. The student's dismissal for the session is not bound to this visit (assertVisitStudentLink used as a predicate).
2. delegation.school_date differs from the session's school_date (assertDelegationDate).
3. The visit is disassociated (assertVisitNotDisassociated).

Optionally, also check visit binding before the grant-state refusals (OBS-8) and use a single neutral message (OBS-7).

## Open findings (after P2-111s)
| id | sev | status | owner | note |
|---|---|---|---|---|
| NF-17 | Low | **PARTIAL** | Backend (+ Architect contract) | visit_student binding fixed; dismissal-binding, session-date and disassociated-visit checks still missing at validate; release blocked downstream |
| OBS-7 (new) | obs | Open | Backend | the new WRONG_SCOPE message "Pass is not for a student on this visit" differs from "Visit not found in school scope" and "Grant school/session mismatch", so an enhanced_verifier can tell that a live same-school pass belongs to another student; no ids leak |
| OBS-8 (new, pre-existing behaviour) | obs | Open | Backend | grant-state refusals (GRANT_REVOKED and others) run before the visit binding check and echo studentId and delegationId on a visit that does not carry the student |
| OBS-6 | obs | Open | Parent/Backend/DevOps | the synth-claim-jordan aid is not behind a flag |
| NF-14 | Medium | Open | Chandra (policy) -> Architect/Backend | person_ref is not bound to the party (V7 8/8) |
| Q5 | question | Open | Chandra | approve without guardian accept |
| RF-5, NF-6, OBS-1..5, C1, AUD-R, Q1-Q4 | — | unchanged | — | as in P2-108s |
| RG-016, SEC-004 | — | Open | — | not closed by Security |

Closed findings that stay closed: NF-9a/b/c, NF-10, NF-11, NF-12, NF-13, NF-15, NF-16 and P2-110.
