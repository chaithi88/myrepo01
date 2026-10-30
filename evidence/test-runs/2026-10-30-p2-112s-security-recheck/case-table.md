# P2-112s per-case table — b2e01c1f vs efce4fd control (synthetic, local only)

Main probe `probe-p2112s.test.mts` (lower-case ids). b2e01c1f: 16/16 on sql.js, PGlite and TCP pg 127.0.0.1:55883. efce4fd control: 16/16 (it asserts that the bug reproduces) on all 3.
"neutral" means: 200; the body is byte-identical to `{"valid":false,"reasonCode":"WRONG_SCOPE","message":"Visit not found in school scope",<ids null>,"consumed":false}`; there is no id or name echo; the only write is one idempotency_record row whose stored body is neutral; a same-key replay is identical and writes nothing; and reserve and handoff are refused downstream with a 4xx.

| Case | efce4fd control (sqljs / PGlite / pg) | b2e01c1f sqljs | b2e01c1f PGlite | b2e01c1f pg |
|---|---|---|---|---|
| P0 correct visit | valid:true, 1 party row; reserve, commit, verify and handoff all 200 | same | same | same |
| i: pass A vs B-only visit | refused (not neutral copy) | neutral | neutral | neutral |
| i-b: sibling | refused | neutral | neutral | neutral |
| ii-a: dismissal bound elsewhere, A on visit | **valid:true + visit_party + audit write** | neutral | neutral | neutral |
| ii-b: bound elsewhere + A removed | refused | neutral | neutral | neutral |
| ii-c: consumed on vC, presented on vA | ALREADY_CONSUMED with id echo | neutral | neutral | neutral |
| ii-d: released on vC, presented on vA | ALREADY_CONSUMED with id echo | neutral | neutral | neutral |
| iii: A removed, dismissal unbound | refused | neutral | neutral | neutral |
| iv: other-date session, visit without A | refused | neutral | neutral | neutral |
| v: disassociated visit | **valid:true + writes** | neutral | neutral | neutral |
| vi: wrong date only | **valid:true + writes** | neutral | neutral | neutral |
| vi-b: wrong date + bound elsewhere | **valid:true + writes** | neutral | neutral | neutral |
| v+vi | **valid:true + writes** | neutral | neutral | neutral |
| X: cross-school (3 directions) | refused | neutral | neutral | neutral |
| O (OBS-7/8): 9 wrong-visit grant states | 9 distinct bodies; lazyExpiryDue WROTE delegation | 1 body, 1 status/header set, no write | same | same |
| O: right-visit grant states | specific codes | GRANT_REVOKED, GRANT_EXPIRED, GRANT_NOT_ACTIVE, QR_EXPIRED, GRANT_NOT_ACTIVE (creator), GRANT_EXPIRED (lazy), ALREADY_CONSUMED, all with id echo (documented) | same | same |
| F: about 27 malformed visitIds | sqljs: 200 WRONG_SCOPE + idem record | 422 VALIDATION; 0 domain SQL (spy); 0 writes; 0 idem; no echo | same | same |

## Case-variant matrix: `probe-p2112s-case.test.mts` (31 tests: 10 cases × lower/UPPER/mixed, plus other-ids)

Contract under test: `PROBE_CASE_EXPECT=claim` (Backend's P2-112b claim: non-lower gives neutral on every driver), or `reject422` (P2-112c: non-lower gives 422 before any domain read, no idem, no rows).

| Run | sqljs | PGlite | pg |
|---|---|---|---|
| b2e01c1f claim | 31/31 | **29/31**: P0×UPPER and P0×mixed give 200 valid:true + visit_party/audit/idem write | **29/31** (same) |
| b2e01c1f reject422 | 11/31 (all 20 non-lower variants give 200, not 422) | 11/31 | 11/31 |
| efce4fd control (claim) | 23/31 (8 lower NF-17 cases reproduce) | 5/31 (NF-17 reproduces in every case variant) | 5/31 |

On b2e01c1f, all 3 drivers:
- Every refused NF-17 case in lower, UPPER and mixed case gives a neutral body with only an idem write. Reserve with the variant id and with the lower-case id is refused (4xx), and so is handoff.
- **There is no wrong-child release and no downstream binding bypass.**
- The visit_party.visit_id that was stored is lower-case canonical everywhere. An UPPER-case validate on PGlite/pg writes the party row for the *correct* visit. A later lower-case reserve, commit and handoff then succeed: the row is treated as bound, and that is correct, because it is the right visit and the right child.
- Idempotency: the same key re-sent with the lower-case id gives 409 IDEMPOTENCY_KEY_REUSE, because request_hash covers the body. Under P2-112c there is no record, so the same key gives a fresh 200; the probe asserts this.

Other ids in UPPER case (P0 and ii-a):

| Request with UPPER id | sqljs | PGlite / pg |
|---|---|---|
| reserve, delegation path id | 404 | 409 VISIT_MISMATCH |
| reserve sessionId | 404 | 409 VISIT_SESSION_MISMATCH |
| reserve visitId | 404 | 409 VISIT_MISMATCH (the JS `!==` at :145 fails closed) |
| commit, delegation path id | 409 DELEGATION_MISMATCH | 409 DELEGATION_MISMATCH |
| commit reservationId | 404 RESERVATION_UNKNOWN | **200** (correct reservation; canonical) |
| handoff, dismissal path id | 404 | **200** (correct dismissal; canonical) |
| handoff body visitId | 404 | (not reached) |

- reserve studentId: n/a. The seeded Jordan id has no a-f letters. By code read, :732 does a JS `!==` and returns STUDENT_MISMATCH, so it fails closed.
- No 5xx anywhere.
- ii-a downstream with each UPPER id is refused 4xx on all drivers.

## Root cause of the driver divergence (b2e01c1f)
- `authorizationProtocolService.ts:1015` `UUID_RE` has the `/i` flag, so `isUuid` (:1016) accepts upper and mixed case, and the format gate at :518 passes them.
- :523 `SELECT ... FROM vehicle_visit WHERE id = ? AND school_id = ?` binds body.visitId as given.
  - On PGlite/pg, `id` is a `uuid` column. The text literal is cast to uuid, the match is case-insensitive, and the canonical lower-case id comes back.
  - On sql.js the column is TEXT and the match is exact, so no row is found and the request returns neutral.
- From then on, validate uses `String(visit.id)`, the DB canonical value: in binding (validateVisitBindingOk, :482-504, then assertVisitStudentLink :122-148), at recordDelegateVisitParty :661 and in the response at :679. So the binding is evaluated against the real visit, and all refused cases stay refused.
- Reserve, by contrast, compares `String(dismissal.visit_id) !== visitId` (:145) against the *body* visitId. A non-lower id is therefore refused (fail closed) there, while validate accepted it. That is an inconsistency, but not a bypass.
- Fix direction: P2-112c, which rejects non-lower-case with 422 before the DB is read. `probe-p2112s-case.test.mts` with `PROBE_CASE_EXPECT=reject422` is the acceptance test.

## e87e7be9 (P2-112c) — reject422
All 12 setups (P0, i, ii-a, ii-c, iii, v, vi, vi-b, v+vi, P0-unbound, X1, seeded) × UPPER/mixed → 422 VALIDATION, domainSql=0, writes=[], idem=0 on sql.js, PGlite, pg (38/38 each). Lower-case rows identical to b2e01c1f. b2e01c1f control twins: UPPER/mixed SAME as lower on every setup on PGlite and pg (bypass=[]).
