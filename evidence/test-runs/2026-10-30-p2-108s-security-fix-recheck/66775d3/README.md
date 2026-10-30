# P2-108s phase 2: local main 66775d3 (d8a7a17 + Backend P2-110), plus (B) ae8ac65 review and (C) QR validate binding

Synthetic/local only. No product code changed. Product worktrees are detached: `/workspace/rideguard-wt-security-p2108s-66775d3` (HEAD 66775d3) and `/workspace/rideguard-wt-security-p2108s-demo` (d8a7a17, the pre-P2-110 control). pg = throwaway TCP cluster 127.0.0.1:55883 (private /tmp copy of the embedded-postgres binaries), never 5432 or rideguard_cloud.

## 1. Diff 1db6e61..66775d3 (product delta)
Outside docs/ and evidence/: parent-web (`cloudClient.ts`, `DelegationPanel.tsx`, `lib/claimLink.ts`, `test/delegationCreateReplay.test.ts`) = Parent P2-095d ae8ac65; contracts (`openapi.yaml`, `validate-schemas.mjs`, 2 delegation fixtures); `tests/acceptance/p2-108/*`; P2-110 (cloud-api `register.ts`, `delegationService.ts`, `guardianService.ts`, `idempotency.ts`, `test/delegation-create-atomic-p2-110.test.ts`). Matches the stated delta (ae8ac65 + P2-110 + contracts/docs). d8a7a17..66775d3: 50ce607, f432823, 383e3e4, 9e60a2d, 9cbf704, e677e77, merge 66775d3.

## 2. P2-110 same-key concurrent POST /v1/delegations (own probe `probe-p2110s-deleg.test.mts`)
| Scenario | d8a7a17 (pre) | 66775d3 (post) |
|---|---|---|
| pg S2 same key x2, 24 rounds | **12/24 rounds 201+500 INTERNAL, 12 duplicate delegations** (reproduces Backend's report) | 24x(201 token + 201 tokenless replay), 5xx 0, dup 0, orphans 0 (run1 and run2) |
| pg S3 same key x3, 12 rounds | **12x 500, 6 rounds with 3 delegations** | 12x(1 tokened 201 + 2 replays), 5xx 0, dup 0 (run1 and run2) |
| pg B same key / different body, concurrent 24 rounds | 12x 500 | 24x(201 + 409 IDEMPOTENCY_KEY_REUSE), 1 delegation each |
| B sequential different body | 409 IDEMPOTENCY_KEY_REUSE, no leak | same |
| K different keys x2, 24 rounds | 48x 201, 2 tokens/2 dels/2 claims | same |
| F1 forced failure on delegation_claim INSERT | 500, **orphan delegation (1/0/0)**, retry -> 2 delegations | 500, 0/0/0 persisted, retry 1/1/1 |
| F2 forced failure on idempotency_record INSERT | 500, **1 del + 1 claim, no record**, retry -> duplicate | 500, 0/0/0, retry 1/1/1 |
| D at-rest / bearer | no plaintext in any table; 14 DB-derived candidates usable 0 | same; winner token: resolve eligible, approve-access 200, presentation 200 |
| sqljs / PGlite (6x2, 4x3 rounds) | no race reproduced (serialized drivers); F1/F2 orphans reproduced | all clean, F1/F2 0/0/0 then 1/1/1 |
Every round: exactly one tokened 201; losers are tokenless replays with the same delegationId (or 409 REUSE for a different body); no token in idempotency_record or loser bodies; claims == delegations.

P2-110(c) VERSION_CONFLICT message (guardianService `throwLostInvitationTransition`): generic "A relationship for this guardian and student was written concurrently; re-read the invitation and retry". No ids, PII, or version numbers. Acceptable.

## 3. NF-13 / NF-15 / NF-16 + short regression on 66775d3
p2108s-tokens 7, p2108s-nf16 8, p2106s-inv 31, p2106s-tokens 5, p2108s-approve-noaccept 5, p2088s2 8, p2088s3 9, p2088s4 10, p2101s-nf10 8, p2101s-nf11 5: all pass on sqljs, PGlite and pg (runner-*.out). NF-13/15/16 stay closed.

## 4. (B) ae8ac65 review and synth-claim-jordan aid
- claimToken exposure: shown only from the create response (`claimLinkFromCreate` returns issued only for a non-empty token, otherwise "not-returned" with no seed fallback); held only in React state; rendered as text in `<code>` (/d/<token>), no `<a href>`; no console.* in parent-web src; sessionStorage holds actorId/schoolId only; never in a query string. Referer exposure of /d/<token> on delegate-web is pre-existing design, not this delta.
- synth-claim-jordan aid (cloudClient.ts:176-185; list view DelegationPanel.tsx:207, :225-228 `d.claimToken ?? d.demoClaimToken`): not gated by a mode flag, only by the seeded delegationId cccc3333-…-301. It cannot mint or derive a real token; it works only because seed.ts:436-447 stores sha256('synth-claim-jordan') and cloud-api index.ts:18-21 always seeds the fixture. Risk if shipped: a publicly known bearer in the bundle that claims the seeded delegation anywhere the synthetic seed runs (CWE-798-like), and it bypasses the opaque mint format. OK for the local synthetic demo -> **OBS-6** (gate behind an explicit demo flag, strip from prod builds, backend refuses the synthetic seed in production; G1 prerequisite).
- parent-web tests on 66775d3: 79/79 (includes ae8ac65's delegationCreateReplay test).

## 5. (C) QR validate: pass student vs target visit (`probe-p2108s-qr-wrongchild.test.mts`, 8/8 on sqljs, PGlite, pg)
Validate path (66775d3): route register.ts:1351 -> authorizationProtocolService.ts:457 `validateQrPresentation`. Checks: visit in actor school (:466-:480), presentation by sha256 (:486), expiry, grant school (:522), grant state, creator eligibility (:592). **No check that the grant's student is on the visit (visit_student), that the visit's session date matches delegation.school_date, or that the student's dismissal is bound to this visit.** On success it writes a `visit_party` row (visit, grant student) + audit `visit_party.qr_validate_record` (recordDelegateVisitParty :346, call :619) and returns valid:true.

| Case | validate | downstream |
|---|---|---|
| Q1 pass A vs visit carrying only B (same school) | **200 valid:true, studentId A**; writes visit_party (vB, A) + audit | reserve(del A, A, vB) 409 VISIT_MISMATCH; reserve(del A, B) 409 STUDENT_MISMATCH; party-neutral reserve (vB,B) and (vB,A) 409 VISIT_MISMATCH; handoff dB 403 AUTHORIZATION_INVALID (B given an authorized_driver so R-1 is the only gate); dB unchanged, 0 commits for B |
| Q2 shared car (A and B on visit); A's delegate completes A | valid | handoff dB with A's verification 403; confirm dB with A's commitId 409 RELEASE_COMMIT_MISMATCH; B reserves 409; A handoff 200; B not released |
| Q3 cross-school (Oak pass vs Pine visit by Oak and Pine verifier; Pine pass vs Oak visit) | valid:false WRONG_SCOPE, no writes | cross-school reserves 404 NOT_FOUND; no release |
| Q4a plan changed (dismissal re-bound to vC), re-validate on old vA | **valid:true** | reserve 409 VISIT_MISMATCH; handoff 409 NOT_ASSOCIATED |
| Q4b A removed from vA (visit_student) | **valid:true** | reserve 409 VISIT_MISMATCH; handoff 409 NOT_ASSOCIATED |
| Q4c re-bound after reserve, before commit | valid | commit 409 VISIT_MISMATCH; handoffs refused; no commit |
| Q4d delegation revoked after validate | re-validate valid:false GRANT_REVOKED | reserve refused |
| Q6 wrong day (session date != delegation date) | **valid:true** | reserve 409 DELEGATION_DATE_MISMATCH; handoff 403 |
| Q5 stray (vB, A) party row | — | does not block B's own guardian flow (handoff 200) or A's real visit (reserve 200) |

**Wrong child is NOT released on any driver.** Reserve and commit re-check the binding (assertEnhancedVisitBinding :252 -> assertVisitStudentLink :122/:267, commit re-check :1117/:1250, assertDelegationDate :152/:265), and handoff requires association plus a committed consumption for THIS dismissal/student/visit (dismissalService.ts :560 isAssociatedWithVisit, :579/:615 findCommittedConsumption). So this is **NF-17, Low** (not High, because it is blocked downstream): validate reports "Presentation valid" and records a delegate party for a student who is not on that visit, not on that session date, or whose plan moved. Spec 05:15 says the scan "verifies school/session/window/clock, grant state, delegate binding"; spec 08:27 says a green badge is not durable permission and authorization is rechecked at commit, which is what saves the release. Residual risk: a misleading green badge at the wrong car (human-factors) and stray visit_party/audit rows attributing a delegate to a car they were not in.
Fix: in validateQrPresentation, before recordDelegateVisitParty, require (a) visit_student (visit, grant.student_id), (b) the student's dismissal in the visit's session unbound or bound to this visit, (c) delegation.school_date == the visit session's school_date and the visit not disassociated; otherwise return valid:false with a neutral reasonCode (WRONG_SCOPE or a new contracted VISIT_MISMATCH) and write nothing. Reuse assertVisitStudentLink/assertDelegationDate as non-throwing predicates. Contract note for the reasonCode. Add tests for Q1/Q4a/Q4b/Q6.
**Does NOT block the 66775d3 local synthetic demo refresh.**

## 6. Full sequential suites on 66775d3
tsc 0 errors; npm test sql.js 1098 tests, 1097 pass, 0 fail, 1 skip; PGlite the same; teacher-web 270/270; parent-web 79/79; contracts 213/0 (regression.out and per-suite logs).

## 7. pg environment and teardown
pg-setup.log, pg-teardown.log: 15 DBs rg_sec_p2108s_* (each dropped), 0 leftover, guard 15/15 on 55883 with masked URL, 0 on 5432/rideguard_cloud, cluster stopped, port free, /tmp removed, source manifest identical (5a7749a4…, 1037 entries; see the correction note in the log).

## Files
run-p2.sh (driver/tree runner), run-regression.sh, setup.sh, build-all.sh, pg-env.sh, probe-p2110s-deleg.test.mts, probe-p2108s-qr-wrongchild.test.mts, logs `probe-<probe>-<tree>[-run2]-<driver>.log`, runner-*.out, secret-scan-*.log.

## Disposition for 66775d3 (local synthetic demo only)
**GO-with-notes.** P2-110 fixes the same-key race and the partial-write orphans (pre-fix reproduced on pg; post clean on 3 drivers, 2 pg runs). NF-13/15/16 stay closed. ae8ac65 does not expose claimToken beyond the create response display. Suites green. Notes: NF-17 Low (QR validate does not bind the student to the visit/session date; wrongful release blocked downstream; does NOT block the demo refresh), OBS-6 (unguarded synth-claim-jordan demo aid, OK for the local demo only, must be gated before any non-local deployment), NF-14 Medium still open, Q5 for Chandra. No production or G1 claim.
