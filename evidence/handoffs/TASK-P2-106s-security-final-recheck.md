# TASK P2-106s: Security final-tip recheck (product b474535)

Author: RG Security. Date: 2026-10-30 (CDT). Branch `task/P2-106s-security-final-recheck`; product code **b474535**.
Evidence commits on top are evidence-only (`git diff --stat b474535 HEAD -- . ':!evidence'` is empty).
Evidence: `evidence/test-runs/2026-10-25-p2-106s-security-final-recheck/` (README.md holds the counts, PORTING.md the probe porting).
Scope: test environment only. **No production claims.** Policy has not been redefined. RG-016 and SEC-004 are not closed. No product code was changed.

## Per-item result
| item | result | evidence (3 drivers unless noted) |
|---|---|---|
| NF-12 non-race expiry (accept/approve/deny) | **FIXED** | p2106s-inv E1-E7 + X3 pass on sqljs, pglite and pg, plus 4 TZ variants (box/UTC/Kiritimati, server-side TZ swapped on pg). The prefix at 75b8c78 still reproduces the original defect (28/28 on all drivers). C1 run2 on pg: relWithExpiredInvite=0, decidedAfterExpiresAt=0. |
| **NF-16** decide race (residual) | **OPEN, Medium (proposed)** | Forced X1/X2 fail on all drivers. Natural pg races reproduce it: C2 11-13/24, nf16 A 10/24 denied invitations with an active relationship, and duplicate ACTIVE rows (C1 5/24, C3 8/12, nf16 B 5/12). See the section below. |
| NF-13 acceptToken plaintext in idempotency_record | **OPEN (reproduced)** | inv N1/N2 and tokens D4 on all 3 drivers. |
| NF-15 claimToken plaintext in idempotency_record | **OPEN (reproduced)** | tokens D1-D4 5/5 on all 3 drivers. A DB read alone yields a working bearer for the public claim/approve-access/presentation routes. Cross-guardian same-key replay gives 403 and does not leak the token. |
| NF-14 person not bound in enhanced handoff | **OPEN, Medium. Policy question for Chandra** | p2101s-nf10 V7 8/8 on all drivers. dismissalService.ts:499 comment, and :511/:515 SELECTs never read person_ref. |
| NF-1, NF-2, OPEN-1, R-1, R-2, R-3 | PASS | p2086s 21/21, p2088s 12/12/13 |
| NF-4, NF-5, NF-7, LOW-R1J | PASS | p2088s2 8/8 on all drivers. S2 losers are only 409/ALREADY_CONSUMED (pg 24/24), 0 VISIT_MISMATCH. |
| NF-8 | PASS | p2088s3 9/9, p2088s4 10/10 |
| NF-9 (Q3 cases: DEFERRED) | PASS for the bound-row property | p2091s-nf9 10/10. pg A5 qrRefused(bound)=7, qrReplaced(unbound, Q3)=17 is recorded, not judged. |
| NF-10 | PASS for binding (party, time, delegate revision) | p2091s, p2101s-nf10. No freshness window is specified, so none is tested. The person residual is NF-14. |
| NF-11 | PASS | p2101s-nf11 5/5. pg N1-N8 24x2/24x3: 5xx=0, creatorAlsoReplay=0, nonIso=0. |
| RF-1..RF-4 | PASS | p2083s 14/14, p2084s 6/6, p2084s-release 11/11 |
| P2-099 lock-after-disassociation | PASS | p2099-recheck 8/8. pg L3 24/24 409; L4 24x2 and L5 12x3 with 5xx=0, bad=0. |
| C1-era / Q3 probes p2079s, p2081s, p2082s, p2101s | PASS (Q3 and C1 decisions DEFERRED) | 19/12/17/14 on all drivers (p2079s pg 20) |
| pg race depth | met | every pg race was 24 rounds x2 and 12 rounds x3 (e.g. p2091s R1-R6, p2101s A1-A5, R1-R4) with 5xx=0 and bad=0 outside NF-16 |

Regression probe subtotal: sqljs **210/0**, pglite **210/0**, pg **212/0**.

## NF-16 (new residual of NF-12): decideInvitation writes even when its versioned UPDATE matched 0 rows
**Code.** `services/cloud-api/src/services/guardianService.ts`
- `decideInvitation` (:568) lazy-expires (:575, `expireOpenInvitations` :338-350), then SELECTs the invite.
- The checks happen outside the write transaction: expiry (:612 → 409 INVITATION_EXPIRED), state (:618 → 409 INVITATION_NOT_OPEN) and version (→ 409 VERSION_CONFLICT).
- In `db.transaction` (:632), `UPDATE guardian_invitation SET state=?, ... WHERE id = ? AND version = ?` (:634-638) runs, but the result's `changes` is never checked. The `INSERT INTO guardian_student_relationship ... effective_from = now` (:645 ff.) runs anyway. Route: `routes/register.ts:959-995`.
- `acceptInvitation`'s UPDATE (:545-549) also ignores `changes`, but it creates no relationship (X3 passes), so it has no security effect.

**Workflow that reproduces it.**
- Two school_admins act on the same pending invitation at the same expectedVersion: one approves, one denies.
- Both pass the checks. The deny UPDATE wins, the approve UPDATE matches 0 rows, and the approve still INSERTs an active relationship.
- Both requests return 200. The invitation shows `denied` (decided_by = the denying admin), yet the guardian has an active `school_invitation` relationship. GET /v1/relationships lists the student. `guardianEligibility` is driven by active, unrestricted rows, so the guardian becomes pickup-eligible.
- No audit_event is written for invitation decisions, so nothing records the approve that took effect.
- The same happens when a lazy-expire lands between the check and the write (X1).

**Duplicates: real duplicate active rows, not a reactivation.**
- With 2-3 concurrent approves, every loser still INSERTs.
- The unique key `(school_id, guardian_user_id, student_id, effective_from)` (database/schema.sql:80-92; sqlite :77-89) only rejects same-millisecond inserts (23505 → 500 INTERNAL; diag-p2106s-approve-500-pg.log).
- Inserts in different milliseconds become additional ACTIVE rows: nf16 B shows rows=2, distinctIds=2, distinctEffectiveFrom=2, activeRows=2.
- No product code UPDATEs guardian_student_relationship, so no reactivation path exists.

**Driver dependence.** sqljs and PGlite run on a single connection, so natural races there showed 0 hits. Only the forced interleavings X1/X2 fail on those drivers. pg (a real connection pool) reproduces the defect naturally without hooks.

**Impact bound.** requireActiveRelationship (:158) fails closed if any active row is restricted, and permissions are a union of identical sets, so duplicates do not widen permissions. A new invitation for the pair gets 409 RELATIONSHIP_EXISTS. However, ending one row by ops would leave the duplicate active. In the nf16 A probe the guardian's POST /v1/delegations got 403 (the default invitation permissions), but the guardian is still listed and eligible as a guardian.

**Severity: Medium (proposed).** A school's explicit deny (or expiry) is silently overridden. The record says denied while an active guardian/pickup relationship exists, and no audit trail shows it. The preconditions bound it: two authorized school_admins must make conflicting decisions within a millisecond-scale window. No guardian or outsider can trigger it, and eligibility and restriction checks still apply. Chandra or the Coordinator may raise it.

**Fix (invariant, not a patch to the probe).** Make the decide write conditional:
- require `changes === 1` from the versioned UPDATE, or `SELECT ... FOR UPDATE` the invitation inside the transaction and re-check state, expiry and version there;
- otherwise roll back and return 409 (VERSION_CONFLICT / INVITATION_NOT_OPEN / INVITATION_EXPIRED);
- make the relationship insert idempotent per invitation (e.g. at most one active row per school, guardian and student, or keyed by invitation id).

Apply the same changes check to acceptInvitation. Regression: X1, X2, C1, C2 (assert relationshipWithDeniedInvite == 0), C3 and nf16 A/B on pg at ≥24x2 / 12x3.

**Probe note.** The p2106s-inv C2 test reports "ok" because its assertion only checks 5xx/bad. Its metric (relationshipWithDeniedInvite 11-13/24 on pg) is the defect. This corrects the earlier partial-run reading "C2 pass". probe-p2106s-nf16 A asserts the property and fails on pg (1/3 pass), and passes on sqljs and PGlite only because they are single-connection.

## NF-13 / NF-15
- **NF-13:** idempotency_record.response_body keeps the plaintext acceptToken, and a same-key replay returns it after use. Exposure bound (N2): the token alone does not let another guardian accept, and accept grants no relationship. Proposed severity: Low. Owner: Backend (P2-105).
- **NF-15:** the same layer keeps the plaintext claimToken; delegation_claim itself stores only sha256. With DB read access only, the token works on the public GET claim, approve-access and presentations routes without an Authorization header. Same-key replay by another guardian (Casey) gives 403 and does not leak it. Proposed severity: Medium, because of the DB-read precondition. Owner: Backend (P2-105b).
- Fix for both: store a redacted/hashed response body, or no token on replay.

## NF-14 (re-confirmed on b474535)
In `dismissalService.ts:492-541` (boundDriverVerification), the verification SELECTs (:511/:515) read only id, authorization_revision and recorded_at. person_ref (free text, stored verbatim at verificationService.ts:62-75) is never compared, per the :499 comment "open contract item". V7 shows a verification for a different person is accepted, 8/8 on all drivers. Medium, OPEN. It needs a policy/contract decision from Chandra on person identity mapping.

## Full regression (sequential, after pg teardown)
- tsc exit 0.
- cloud-api npm test sql.js: 1045 pass, 0 fail, 1 skipped (1046 tests). PGlite: the same.
- teacher-web 270/270. contracts 198/0.
- parent-web 67/68: the known non-security failure "P2-095: both dateDisplay copies ... stay in sync".

## Disposition
- **PASS:** NF-12 (non-race expiry), NF-1, NF-2, NF-4, NF-5, NF-7, NF-8, NF-9 (bound rows), NF-10 (binding), NF-11, RF-1..RF-4, LOW-R1J, R-1, R-2, R-3, OPEN-1, P2-099 lock.
- **OPEN:** NF-16 (Medium, Backend), NF-14 (Medium, Chandra → Backend), NF-15 (Medium proposed, Backend P2-105b), NF-13 (Low proposed, Backend P2-105), RF-5 (Low), NF-6 (Low, documented, fails closed), observations OBS-1..5 from P2-101s.
- **DEFERRED to Chandra:** Q3 (unbound-row QR replacement), C1 (Standard-mode per-person restriction), AUD-R (refusal auditing), RF-5, NF-14 policy, Q1-Q4.
- RG-016 and SEC-004 remain open (not closed by this task).

## Open findings
| ID | Severity | Status | Owner | Note |
|---|---|---|---|---|
| NF-16 | Medium (proposed) | Open, new | Backend | unchecked UPDATE rowcount in decideInvitation; deny/expiry overridden; duplicate active rows (pg natural) |
| NF-14 | Medium | Open | Chandra (policy) → Architect/Backend | person_ref not bound to party |
| NF-15 | Medium (proposed) | Open | Backend (P2-105b) | plaintext claimToken in idempotency_record |
| NF-13 | Low (proposed) | Open | Backend (P2-105) | plaintext acceptToken in idempotency_record |
| RF-5 | Low | Open / deferred | Chandra | unchanged |
| NF-6 | Low | Open (documented) | DevOps/Backend (0018 apply) | pre-0018 file fails closed |
| C1 | Medium | Deferred | Chandra | unchanged |
| AUD-R | — | Deferred | Chandra | R6a: delegation route writes no release.commit refusal audit |
| Q3, Q1-Q4 | — | Deferred | Chandra | recorded, not judged |
| OBS-1..5 | obs | Open | Backend/Architect | from P2-101s, not re-scoped |
| RG-016, SEC-004 | — | Open | — | not closed by Security |

## Environment and teardown
- Drivers: sqljs, PGlite, and TCP pg on 127.0.0.1:55882 (private cluster /tmp/pg-p2106s, embedded-postgres 18.4). All runs were sequential (`--test-concurrency=1`). The pre-connect guard was OK.
- **Binaries deviation:** QA's pg binaries are not on this box, so I made a private copy of the identical embedded-postgres 18.4 native dir from rideguard-wt-devops-p2089. Its sha256 manifest is identical before and after (1037 entries, manifest hash 5a7749a4...). The first after-pass used a different find filter, which explains the logged differing pass.
- Each probe file used its own database `rg_sec_p2106s_<rand>`. Leftovers: 0. Guard log: 37/37 entries on 55882, 0 on 5432, 0 for rideguard_cloud. Cluster stopped, port free, /tmp dir and password removed (`pg-teardown.log`).
- Secret scan (JWTs, credentialed URLs; pg URLs masked `***`, literal pw before teardown): hit=0 at every commit. All logs are force-added, and the tracked .log count equals the count on disk.
- **Run interruption:** the background runner died after p2088s3 on pg, at about 1:37 PM CDT. That log had completed 9/9. I relaunched the remaining pg probes and nf16 at about 1:43 PM CDT; see runner-pg.out.
