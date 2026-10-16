# TASK-P2-079s — Security review: Option A guardian arrival (RG-016 / ADR-012)

- **Reviewer:** RG Security. **Task id:** P2-079s (free in docs/delivery and evidence).
- **Reviewed main:** `ff6dec7061aff80ea50b868fdef00fdf5c01ff9b` (P2-078/078b merge `ffad2dd`, Backend P2-077/077b merge `fececc5` = `6bdb430`, Teacher `81c2cfd`).
- **Branch:** `task/P2-079s-security-recheck` (worktree `/workspace/rideguard-wt-security-p2079s`). Evidence only. Not pushed.
- Read: TASK-P2-076, 076b, 077, 077b, 078 (incl. 078b section), `RG016_GUARDIAN_ARRIVAL_PROPOSAL.md`, ADR-012 (DECISIONS.md), contract openapi.
- Chandra's Option A approval (~9:30 PM CT) is as reported by Coordinator; not seen directly. Q1–Q4 open.
- Synthetic/local only. No G1. No product code changed. Findings files not edited. **RG-016 and SEC-004 are NOT closed.** `docs/security/findings/SEC-004.md` unchanged. Demo (5432 / rideguard_cloud) not touched.

Evidence: `evidence/test-runs/2026-10-15-p2-079s-security-review/` (probe `probe-p2079s.test.mts`; logs per driver).

## Per-case results
| # | Case | sql.js | PGlite | pg | Result | Code ref / evidence |
|---|---|---|---|---|---|---|
| 1 | Arrival grants no authority: held dismissal stays held@3 with reason; handoff still refused (403 NOT_READY / ROLE_DENIED); only `visit_party`+`audit_event` change; 0 signal_command / outbox / reservation / claim / batch rows; 5 flags false | ✓ | ✓ | ✓ | **PASS** | guardianArrivalService.ts:184-218 (only two INSERTs); C1 lines in logs |
| 1b | Guardian restricted **after** arrival: GET shows restricted, re-POST 409 PICKUP_RESTRICTED, but Enhanced reserve-release is **200** (stale guardian row still satisfies family match c1) | rec | rec | rec | **FAIL → F-1 (medium)** | authorizationProtocolService.ts:141-155,179-184 (c1 ignores `restriction_ref`); C1b lines |
| 2 | Roles: guardian, device_adapter, rcc_operator-only, school_admin-only, classroom_staff, exception_operator, guardian self-report → 403 ROLE_DENIED (POST+GET); deactivated user 401; unauthenticated 401; Pine pickup on Oak 403 CROSS_SCHOOL_DENIED; nothing written | ✓ | ✓ | ✓ | **PASS** (+NOTE N-2) | guardianArrivalService.ts:121-129,337; ADR-012 = pickup_staff \| enhanced_verifier. No "cover" role exists in roles.ts (N/A) |
| 3 | Restricted opaque: POST 409 PICKUP_RESTRICTED generic msg, no write, no audit; GET row = `{restricted:true, confirmable:false, arrivalConfirmed:false, displayHint:'See office'}` only; GET never PICKUP_RESTRICTED; audit after_state has no restriction data; Teacher strips restrictionDetail/custody text | ✓ | ✓ | ✓ | **PASS** (+NOTE N-1) | guardianArrivalService.ts:69-72,353-355; teacher-web src/lib/guardianArrival.ts:44-57,87,133 |
| 3e | Enumeration: unknown / expired / other-student → identical `409 VISIT_MISMATCH` body; restricted → `409 PICKUP_RESTRICTED` (by contract); guardian linked only at another school → `403 CROSS_SCHOOL_DENIED` (distinguishable). Timing medians within ~0.3 ms (sql.js) / ~2 ms faster for cross-school (PGlite, earlier exit) | ✓ | ✓ | ✓ | **NOTE N-1** | guardianArrivalService.ts:165-169 |
| 4 | No parent/device writes: only two writers of `visit_party` in src (guardianArrivalService.ts:196, authorizationProtocolService.ts:263/272 QR path); guardian, guardian-role and device tokens: arrival route 403, candidate self-report routes 404; nothing written | ✓ | ✓ | ✓ | **PASS** | rg of `visit_party` (src); C4 lines |
| 5 | QR overwrite unchanged (Q3): QR validate still replaces the guardian row with the delegate (1 row, guardian NULL). **Change in effect:** the overwritten row keeps `actor_role='pickup_staff'`, `source='checkpoint_confirm'` from the arrival, while `actor_id` is the QR verifier | ✓ | ✓ | ✓ | **PASS (behaviour unchanged) + F-2 (low)** | authorizationProtocolService.ts:261-268 (UPDATE doesn't reset 0017 columns); C5 lines |
| 6 | Idempotent same body → 200 created:false, same row, nothing written; conflicting guardian → 409 VISIT_PARTY_CONFLICT, nothing written; Idempotency-Key not in contract (reused header with different body → 409 VISIT_PARTY_CONFLICT via natural key); cross-school visit / student / guardian (POST+GET) → 403 CROSS_SCHOOL_DENIED, nothing written; **pg race** 12 rounds × (3 same-guardian + 2 different-guardian concurrent): always exactly 1 created, 1 row, 1 audit, loser 409, no 5xx | ✓ | ✓ | ✓ 12/12 | **PASS** | guardianArrivalService.ts:144-150,187-227 |
| 7 | Five flags constant false on every 200 (clean, idempotent, after reserve); body injection of any flag, source, actorRole, delegationId, schoolId, restrictionDetail → 422 VALIDATION; `__proto__`/`constructor` → 400 VALIDATION or stripped (flags still false) | ✓ | ✓ | ✓ | **PASS** | guardianArrivalService.ts:98-106 (literals), 109-119 |
| 8 | Regressions: cloud-api npm test 655/655 sql.js + 655/655 PGlite; tsc 0; teacher-web 99/99 + tsc 0; P2-061s probe 25 pass/0 fail (5 pg-only skipped) both drivers; P2-058s probe 10/11 both (item5 = known pre-existing canonicalisation, unchanged); migration 0017 additive (2× `ADD COLUMN IF NOT EXISTS` nullable); seed/roles/auth unchanged; no new deps (package-lock unchanged; only teacher-web test script); npm audit pre-existing items only; Teacher copy says "verification still required before handoff", no "cleared/released" authority wording | ✓ | ✓ | — | **PASS** | logs `npm-test-*`, `teacher-web-test.log`, `npm-audit.log` |

Counts: **PASS 8 of 8 main cases**, plus **1 FAIL sub-case (1b → F-1)**, **1 new low (F-2)**, **3 NOTEs**.

## Open list — code defects (new)
- **F-1 (medium, custody):** Family match (c1) uses only the relationship interval, not `restriction_ref` (`authorizationProtocolService.ts:141-155`). A guardian row confirmed while eligible keeps unlocking Enhanced `reserve-release` after that guardian becomes restricted (repro C1b: 409 VISIT_MISMATCH → arrival 200 → restriction added → reserve 200). GET meanwhile shows the party as `partyRecorded:'guardian'` with every row `arrivalConfirmed:false` (inconsistent). The predicate pre-dates P2-077, but Option A is what makes guardian rows reachable. Suggest: c1 applies the same `guardianEligibility` (restricted → not a match), or a restriction change invalidates the row. Severity stays medium until fixed and re-verified.
- **F-2 (low, audit integrity):** QR overwrite (`recordDelegateVisitParty` UPDATE, `authorizationProtocolService.ts:261-268`) leaves 0017 `actor_role`/`source` from the arrival on the delegate row, so it reads `source='checkpoint_confirm', actor_role='pickup_staff'` with the verifier's actor_id. Overwrite behaviour itself is unchanged (Q3). Suggest NULLing (or setting) both columns on overwrite.

## NOTEs (no change requested unless Chandra/Architect decide)
- **N-1:** POST error codes distinguish restricted (PICKUP_RESTRICTED, per contract) and "linked only at another school" (CROSS_SCHOOL_DENIED) from unknown/ineligible (VISIT_MISMATCH). Caller is already authorised staff at the school, and GET shows restricted guardians anyway; the cross-school code is a small cross-school existence oracle for any uuid.
- **N-2:** Deactivated *membership* (active user) → 403 CROSS_SCHOOL_DENIED rather than 401; fails closed, nothing written (auth/actor.ts:66).
- **N-3:** Idempotent replay by a different role returns the original `actorRole` (correct — existing row); no Idempotency-Key in the contract.

## Open list — Chandra decisions (unchanged)
- Q1–Q4 from P2-076 (incl. Q2 meaning of "restricted"/pickup permission, Q3 QR overwrite of a guardian row).
- Earlier: case-owner roles; Enhanced reservation must carry visit ID; owner change on resolved case / closed session; hold/retain reason length cap; former owner approving a later proposal.

## Latent / carried
obs d (custody wording in free-text reasons stored); detached async job keeps tx scope; lock doesn't check disassociation; plain resolve not audited; P2-058s item5 canonicalisation.

**RG-016 and SEC-004 are NOT closed.**
