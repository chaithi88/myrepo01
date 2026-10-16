# P2-080 — QA verify Option A guardian arrival
Tip tested: **`ff6dec7061aff80ea50b868fdef00fdf5c01ff9b`**. Synthetic only; local only.

| Suite | Driver | Result | Status |
|---|---|---|---|
| cloud-api full | sql.js | 655/655 | passed |
| cloud-api full | PGlite | 655/655 | passed |
| P2-080 QA oracle `tests/acceptance/p2-080/guardian-arrival-qa.test.ts` | sql.js / PGlite | 7/7 / 7/7 | passed |
| teacher-web unit | — | 99/99 | passed |
| teacher-web integration (live API :4180, fresh DB with 0017) | sql.js | 9/9 | passed |
| Teacher browser (:3180 → :4180, Chrome, DISPLAY=:12) | sql.js | confirm Avery → "confirmed — verification still required", Casey "See office" | passed |
| TCP pg | — | — | not-run (optional) |

cloud-api 601 → 655 (+54 = P2-077 42 + P2-077b 12).

## Confirmations (both drivers)
| # | Check | Status |
|---|---|---|
| C1 | ROLE_DENIED for classroom_staff / school_admin / guardians (POST + GET); Pine staff denied; nothing written | passed |
| C2 | Restricted guardian opaque (restricted/confirmable:false/See office; no restriction_ref, email, perms; POST PICKUP_RESTRICTED without detail) | passed |
| C3 | Five authority flags false after staff confirm; dismissals/visit unchanged; duplicate → 200 created:false, nothing written; GET read-only | passed |
| C4 | Enhanced family-match: reserve VISIT_MISMATCH before; list GET and guardian self-confirm do not unlock; staff confirm unlocks (200) | passed |
| C5 | QR validate overwrite unchanged (delegate replaces guardian row); then list partyRecorded=delegate, no delegate identity; POST VISIT_PARTY_CONFLICT | passed |
| C6 | Wrong-school scope: CROSS_SCHOOL_DENIED (Pine visit, Pine student); unlinked guardian VISIT_MISMATCH | passed |
| C7 | Terminal visit INVALID_TRANSITION, unknown visit NOT_FOUND, extra body field 422 VALIDATION | passed |

Harness note: fresh-visit fixtures must rebind the student's dismissal to the new visit; otherwise product correctly returns VISIT_MISMATCH ("dismissal associated with a different visit") per contract. Harness fix, not a defect.
Stale `version` (STALE_VERSION) is not applicable: the contract has no expectedVersion; stale/terminal is covered by INVALID_TRANSITION.
Defects: none. Demo untouched. RG-016 / SEC-004 OPEN. G1 not expanded. Q1–Q4 still open (Chandra).
