# TASK P2-108s: Security targeted fix recheck (product local main 1db6e61)

Reviewer: RG Security. Local synthetic only. No production claims. Product 1db6e61 contains merges da6947d (P2-107),
8cc2cb2 (P2-105 + P2-105b) and 1db6e61 (P2-097l); b474535 and 25f4509 are ancestors. Evidence:
`evidence/test-runs/2026-10-30-p2-108s-security-fix-recheck/` (README.md has counts, PORTING.md has probe changes).

## Per-item result
| item | result | evidence (sqljs / PGlite / pg) |
|---|---|---|
| NF-13 acceptToken at rest | **CLOSED (fix verified)** | p2108s-tokens I1/I2 + inv N1: raw scan of every column of every table finds no plaintext acceptToken; same-key replay = 201 frozen snapshot without `acceptToken` (documented safe shape); accept with original token 200, re-accept 409 TOKEN_CONSUMED; other admin same key 409 INVITATION_OPEN, no leak. Legacy cleanup (dry-run/apply/re-run) OK (L1). |
| NF-15 claimToken at rest | **CLOSED (fix verified)** | p2108s-tokens D1-D3: no plaintext anywhere, delegation_claim holds sha256 only; every >=12-char string from the idempotency row and delegation_claim tried as bearer on resolve / approve-access / presentations: 0 usable (16 candidates); legit claim -> approve-access -> QR -> renew all 200 (403 ACCESS_NOT_APPROVED before approve-access). p2106s-tokens 5/5 in fixed mode. |
| NF-16 decide race | **CLOSED (fix verified)** | p2108s-nf16 8/8 and inv X1-X6, C1-C3 31/31 on all drivers; pg x2 runs. pg: A approve||deny 24 rounds -> 24x200 + 24x409 NOT_OPEN; B/E x3 12 rounds -> 12x200 + 24x409; F accept||deny, G accept||approve 24 rounds -> one 200, losers 409 NOT_OPEN/VERSION_CONFLICT; H accept||accept -> 409 TOKEN_CONSUMED; I across expiry -> 0 or 1 winner, losers 409 EXPIRED. C2 (fixed assertion: denied invitations with an ACTIVE relationship) relDenied=0, both200=0; C3 dup=0; C1 relExpired=0, decidedAfterExpiresAt=0. 5xx=0, duplicate active rows=0, non-active invite with active rel=0 in every round. Backend's "28/0" was not reused; this is independent. |
| NF-12 E1-E7 | PASS (stays fixed) | inv E1-E7 all drivers |
| NF-5 / NF-8 / NF-11 replay + pg races | PASS | p2088s2 8/8, p2088s3 9/9, p2088s4 10/10, p2101s-nf11 5/5 (pg 24x2/12x3, 5xx=0) |
| NF-14 | **OPEN, Medium (Chandra)** | p2101s-nf10 V7 still reproduces (person_ref not bound) |
| P2-106s sweep (other probes) | PASS | 22 files: sqljs 264/0, PGlite 264/0, pg 266/0 |
| (A) approve without accept | **Intended for pending_school_approval; question Q5 for Chandra for pending_guardian_approval / proposed. Not NF-17.** | see section below |

## Code review (1db6e61)
- NF-13: `guardianService.ts:265` invitationIdempotencyBody strips acceptToken; used at `routes/register.ts:955`.
- NF-15: `delegationService.ts:258` delegationIdempotencyBody strips claimToken; used at `routes/register.ts:1299`.
- Legacy rows: `src/db/cleanup/stripInvitationAcceptTokens.ts`, `stripDelegationClaimTokens.ts`, CLI `src/scripts/strip-invitation-accept-token.ts` (dry-run default).
- NF-16: decideInvitation `guardianService.ts:628`; one conditional UPDATE `:700` (id, school, version, open state, `expires_at > now`) gated on `changes===1` at `:707`; loser -> `throwLostInvitationTransition` `:609` (404 / 409 EXPIRED / NOT_OPEN / VERSION_CONFLICT); relationship INSERT `:725` only for the winner, skipped if a current relationship exists; unique-violation backstop `:598`/`:745` -> 409. Backed by unique index `guardian_invitation_one_open` (database/schema.sql:118); `:725` is the only product insert into guardian_student_relationship.
- X3 accept gate (25f4509): acceptInvitation `:496`, conditional UPDATE `:559` (`accepted_at IS NULL`, open state, not expired, version) gated at `:566`; loser re-reads -> TOKEN_CONSUMED / EXPIRED / NOT_OPEN. **Sound**: closes accept-after-deny, accept-after-expiry and double accept (X3, X5, X6, F, H).
- Observations (not findings): `expires_at > ?` with an ISO text parameter relies on ISO text ordering on sqlite (covered by E tests and TZ variants); approve with an existing current relationship skips the insert silently (functional); replayed invitation is a frozen create-time snapshot (state=pending_school_approval, acceptedAt=null) — documented.

## (A) Invitation approve does not check accepted_at
- Code: decideInvitation (`guardianService.ts:628-760`) checks scope, tenant, self-approve, expiry, open state and version; never `accepted_at`. Open states = proposed / pending_guardian_approval / pending_school_approval (`:676`, `:703`). createInvitation accepts any of the three as initial state (`:423-426`, route `register.ts:928`).
- Probe `probe-p2108s-approve-noaccept` 5/5 on sqljs, PGlite, pg: approve with no accept -> 200, state active, accepted_at null, 1 relationship, guardian's /v1/relationships lists the student — for **all three** initial states. Afterwards the original accept token -> 409 INVITATION_NOT_OPEN (dead), still 1 relationship. Deny without accept -> 200, token dead. Control accept-then-approve 200.
- Spec/contract:
  - specs/05 "Link guardian accounts through school-reviewed invitation **or authoritative roster relationships**"; specs/09 "Use school-issued invitations **or school-reviewed account linking**".
  - Contract `approveInvitation` "School-admin approve invitation -> creates relationship"; `acceptInvitation` "Guardian possession step … Does not create guardianship; school_admin approve remains required" — accept is required to be insufficient, not approve to require accept.
  - SEC-013 close criteria (docs/security/findings/SEC-013.md) cover accept-alone ≠ access, self-link denied, self-approve forbidden, token reuse/expiry; none requires accept before approve. Accepted residual: single-approver dual-control TBD.
  - The import path depends on it: `importService.ts:617` creates pending_school_approval invitations with a discarded random token, so school approval is the only way to complete them. Existing test `guardian-apis-p2-002.test.ts:196` asserts approve of an un-accepted seeded invitation -> 200.
- Classification: **intended** for `pending_school_approval` (school-reviewed linking; school_admin can already link via import). **Ambiguous → Q5 for Chandra** for invitations created as `pending_guardian_approval` (and `proposed`): the state name (specs/03 authorization lifecycle; design chips "Guardian approval needed") implies a guardian step, but no spec text defines the transition, and approve currently skips it. Not raised as NF-17 (no privilege beyond the school_admin's existing linking authority; guardian identity is an existing school member). If Chandra rules the guardian step mandatory: Backend should require `accepted_at IS NOT NULL` in the approve UPDATE when the invitation was created as pending_guardian_approval/proposed (409 INVITATION_NOT_ACCEPTED), leaving import/school-initiated invites unchanged.

## Disposition
NF-13 CLOSED, NF-15 CLOSED, NF-16 CLOSED (fix verified on 1db6e61, sqljs/PGlite/TCP pg, local synthetic). NF-14 stays OPEN. RG-016 and SEC-004 stay open. No production / G1 claim.

## Open findings (after P2-108s)
| ID | Severity | Status | Owner | Note |
|---|---|---|---|---|
| NF-14 | Medium | Open | Chandra (policy) -> Architect/Backend | person_ref not bound to party |
| RF-5 | Low | Open / deferred | Chandra | unchanged |
| NF-6 | Low | Open (documented) | DevOps/Backend (0018 apply) | pre-0018 file fails closed |
| OBS-1..5 | obs | Open | Backend/Architect | from P2-101s, not re-scoped |
| Q5 (new) | question | Open | Chandra | approve without guardian accept for pending_guardian_approval / proposed invitations |
| C1 | Medium | Deferred | Chandra | unchanged |
| AUD-R | — | Deferred | Chandra | unchanged |
| Q3, Q1-Q4 | — | Deferred | Chandra | recorded, not judged |
| RG-016, SEC-004 | — | Open | — | not closed by Security |
Closed this task: NF-13, NF-15, NF-16.

## Regression (sequential, after pg teardown)
tsc 0; npm test sql.js 1083 pass/0 fail/1 skip (1084), PGlite same; teacher-web 270/270; parent-web 73/73; contracts 209/0.

## Environment and teardown
pg 18.4 private copy /tmp/pg-p2108s on 127.0.0.1:55883, scram, pw 0600 file (never logged). 25 DBs rg_sec_p2108s_*, each dropped; 0 leftover; guard 25/25 on 55883, 0 on 5432/rideguard_cloud; cluster stopped, port free, /tmp removed, source manifest identical (5a7749a4…). Secret scans hit=0.

---
# Phase 2: local main 66775d3 (d8a7a17 + Backend P2-110), (B) ae8ac65 review, (C) QR validate binding
Evidence: `evidence/test-runs/2026-10-30-p2-108s-security-fix-recheck/66775d3/` (README.md has the full tables). Detached product worktrees; no product code changed.

| Item | Result | Evidence |
|---|---|---|
| Diff 1db6e61..66775d3 | Product delta = ae8ac65 (parent-web) + P2-110 (cloud-api register/delegationService/guardianService/idempotency + test) + contracts/acceptance/docs. As stated. | README §1 |
| P2-110 same-key create race | **Fix verified.** Pre (d8a7a17) on pg: S2 12/24 rounds 201+500 and 12 duplicate delegations; S3 12x500, 6 triple-delegation rounds; F1/F2 orphans on every driver. Post (66775d3): pg 24x2 and 12x3 (two runs) exactly one tokened 201, losers tokenless replay or 409 REUSE, 5xx 0, 1 delegation + 1 claim, 0 orphans, no token in idempotency_record or loser bodies, winner token works, DB-derived bearers usable 0; F1/F2 rollback leaves 0/0/0 and the retry gives 1/1/1. sqljs/PGlite clean. | probe-p2110s-deleg-*.log |
| P2-110(c) VERSION_CONFLICT message | Generic, no ids/PII/versions. OK. | guardianService throwLostInvitationTransition |
| NF-13 / NF-15 / NF-16 + short regression | Stay CLOSED; all 10 probes pass on sqljs, PGlite, pg | runner-*.out |
| (B) ae8ac65 claimToken exposure | No new exposure: create-response only, React state, text render, no console, no storage, no query string | README §4 |
| (B) synth-claim-jordan aid | **OBS-6**: not flag-gated (only by seeded delegationId); cannot produce a real token; publicly known bearer if the synthetic seed ships. OK for the local demo; gate/strip before any non-local deployment (G1 prerequisite). | cloudClient.ts:176-185, seed.ts:436-447, index.ts:18-21 |
| (C) QR validate student-to-visit binding | **NF-17, Low.** validate returns valid:true and writes a visit_party row + audit for a student not on the visit (Q1), after a plan change (Q4a/b) and on a wrong-day session (Q6). The wrong child is NOT released: reserve/commit/handoff refuse on all 3 drivers (VISIT_MISMATCH / STUDENT_MISMATCH / DELEGATION_DATE_MISMATCH / NOT_ASSOCIATED / AUTHORIZATION_INVALID / RELEASE_COMMIT_MISMATCH). Cross-school -> WRONG_SCOPE, no writes. **Does not block the demo refresh.** | probe-p2108s-qr-wrongchild-*.log; authorizationProtocolService.ts:457-:640 |
| Suites on 66775d3 | tsc 0; npm sql.js 1097/0/1 skip (1098); PGlite same; teacher-web 270/270; parent-web 79/79; contracts 213/0 | regression.out |

## NF-17 (new): QR validate does not bind the grant's student to the target visit
- Where: register.ts:1351 -> authorizationProtocolService.ts:457 validateQrPresentation. Visit is checked only for school (:466); grant only for school (:522), state and creator eligibility (:592). Then recordDelegateVisitParty (:346, call :619) writes visit_party (visit, grant.student_id) and returns valid:true. There is no visit_student, dismissal-binding or session-date check.
- Severity: Low. Wrongful child release is blocked downstream (assertEnhancedVisitBinding :252 -> assertVisitStudentLink :122/:267 and assertDelegationDate :152/:265 at reserve; re-checked at commit :1117/:1250; handoff isAssociatedWithVisit dismissalService.ts:560 and findCommittedConsumption :579/:615). Residual: misleading green badge at the wrong car or day (spec 05:15 expects the scan to verify school/session/window), plus stray visit_party/audit attribution. Not High, because the evidence shows the release is blocked downstream on all 3 drivers.
- Fix: before recordDelegateVisitParty, require visit_student (visit, grant.student_id), the student's dismissal in the visit session unbound or bound to this visit, delegation.school_date == the session's school_date, and the visit not disassociated. Otherwise return valid:false with a neutral reasonCode (WRONG_SCOPE, or a newly contracted VISIT_MISMATCH) and write nothing. Add tests for Q1/Q4a/Q4b/Q6. Owner: Backend; contract note: Architect.
- Blocks 66775d3 demo refresh: **NO.**

## Disposition for 66775d3 (local synthetic demo only): **GO-with-notes**
Notes: NF-17 Low (new, non-blocking), OBS-6 (demo aid), NF-14 Medium still open, Q5 for Chandra. d8a7a17 is reported only as the pre-P2-110 control in the diff. No production or G1 claim.

## Open findings (after phase 2)
| ID | Severity | Status | Owner | Note |
|---|---|---|---|---|
| NF-17 (new) | Low | Open | Backend (+ Architect contract) | QR validate missing student/visit/session-date binding; release blocked downstream |
| OBS-6 (new) | obs | Open | Parent/Backend/DevOps | synth-claim-jordan aid not flag-gated; gate/strip before non-local deploy |
| NF-14 | Medium | Open | Chandra (policy) -> Architect/Backend | person_ref not bound to party |
| Q5 | question | Open | Chandra | approve without guardian accept (pending_guardian_approval / proposed) |
| RF-5, NF-6, OBS-1..5, C1, AUD-R, Q1-Q4 | — | unchanged | — | as above |
| RG-016, SEC-004 | — | Open | — | not closed by Security |
Closed in phase 2: none new (NF-13/15/16 re-verified closed on 66775d3). P2-110 race: fix verified (it was Backend's own report, not a Security NF id).

## Phase-2 environment and teardown
pg 18.4 private copy on 127.0.0.1:55883; 15 DBs rg_sec_p2108s_*, each dropped, 0 leftover; guard 15/15 on 55883 with masked URL, 0 on 5432/rideguard_cloud; cluster stopped, port free, /tmp removed; source manifest identical (5a7749a4…, 1037). Secret scans hit=0. Product worktrees -66775d3 and -demo left in place (detached, local only).
