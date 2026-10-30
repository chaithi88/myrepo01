# P2-112s retarget: diff b2e01c1f..e87e7be9 (non-evidence)

```
e87e7be9 Merge Backend P2-112c (validate rejects non-lower-case visitId with 422)
fe3a90df P2-112c teardown: throwaway pg 55313 + own /tmp removed; demo ports untouched
52d41e84 P2-112c evidence + handoff: SUMMARY (root cause, before/after per driver, negative controls, route audit, contract-stale flag), full sqljs 1200/0 + PGlite 1210/0, focused 3-driver incl pg, P2-108d pg 10/10, tsc 0, contracts 225/0
edf138e4 P2-112c: route audit probe for upper-case ids (reserve/commit/handoff/physical), report-only, no 5xx; evidence 3 drivers
fb1977b5 P2-112c negative controls: new tests vs src @ b2e01c1f (= c7910934 src) 50/99 fail, vs src @ efce4fd 80/99 fail, sqljs/PGlite/TCP pg
a0e83ba3 P2-112c fix (option b): QR validate accepts only a canonical lower-case visitId; upper/mixed-case -> 422 VALIDATION 'visitId must be a uuid' before any service DB read, no writes, no idempotency record. Shared /i isUuid unchanged for other ids. Post-fix 129/129 (case + P2-112b visitId + binding) on sqljs/PGlite/TCP pg
80849d0f P2-112c failing-first: upper/mixed-case visitId (correct bound/unbound/seeded visit, not-on-visit, NF-17 a/b/c, same-key cross-case) must be exact 422 VALIDATION with zero deltas; P2-112b weak upper-uuid control replaced by exact assertion. Pre-fix @ c7910934 on sqljs/PGlite/TCP pg: 50/99 fail (PGlite/pg validate upper/mixed and write visit_party+audit; sqljs 200 WRONG_SCOPE)
c7910934 Merge Architect P2-097q (validate check order, neutral WRONG_SCOPE, 422 visitId)
0ff74793 P2-097q: QR validate binding order, single neutral WRONG_SCOPE (+schema message const), visitId uuid 422, as built at main b2e01c1f (Backend P2-112b); fixtures per cause + behavior tests
d56075bf Merge Teacher P2-112t2 (WRONG_SCOPE copy without server suffix)
decb7c3c P2-112t2: handoff + test-run evidence (.txt)
86eae653 P2-112t2: teacher-web WRONG_SCOPE shows fixed neutral copy only (no server-message suffix; P2-112b); tests exact-match

 apps/teacher-web/src/lib/enhanced-verification.ts                                                     |  11 ++++-
 apps/teacher-web/test/integration-live.test.ts                                                        |   3 +-
 apps/teacher-web/test/pickup-school-scope.test.ts                                                     |   5 ++-
 apps/teacher-web/test/validate-reason-p2112t.test.ts                                                  |  41 ++++++++++++-----
 docs/architecture/ARCHITECTURE_STATUS.md                                                              |   2 +
 packages/contracts/fixtures/responses/qr-validate.refusal-visit-echo.invalid.json                     |   2 +-
 packages/contracts/fixtures/responses/qr-validate.visitid-not-uuid.error.json                         |   5 +++
 packages/contracts/fixtures/responses/qr-validate.wrong-scope-date-mismatch.response.json             |  10 +++++
 packages/contracts/fixtures/responses/qr-validate.wrong-scope-dismissal-bound-elsewhere.response.json |  10 +++++
 packages/contracts/fixtures/responses/qr-validate.wrong-scope-grant-other-school.response.json        |  10 +++++
 packages/contracts/fixtures/responses/qr-validate.wrong-scope-revoked-pass-wrong-visit.response.json  |  10 +++++
 packages/contracts/fixtures/responses/qr-validate.wrong-scope-specific-message.invalid.json           |  10 +++++
 packages/contracts/fixtures/responses/qr-validate.wrong-scope-student-echo.invalid.json               |   2 +-
 packages/contracts/fixtures/responses/qr-validate.wrong-scope-student-not-on-visit.response.json      |   2 +-
 packages/contracts/fixtures/responses/qr-validate.wrong-scope-visit-disassociated.response.json       |  10 +++++
 packages/contracts/openapi/openapi.yaml                                                               | 173 +++++++++++++++++++++++++++++++++++++++++++++++-------------------------
 packages/contracts/scripts/validate-schemas.mjs                                                       |  78 +++++++++++++++++++++++++++++----
 services/cloud-api/src/services/authorizationProtocolService.ts                                       |  10 ++++-
 services/cloud-api/test/qr-validate-visitid-case-p2-112c.test.ts                                      | 216 ++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
 services/cloud-api/test/qr-validate-visitid-format-p2-112b.test.ts                                    |  14 ++++--
 services/cloud-api/test/uuid-case-route-audit-p2-112c.test.ts                                         | 125 ++++++++++++++++++++++++++++++++++++++++++++++++++++
 21 files changed, 657 insertions(+), 92 deletions(-)
```

## Product delta (file:line at e87e7be9)
- services/cloud-api/src/services/authorizationProtocolService.ts
  - :518-521: the validate visitId gate changes from `isUuid` (/i) to `isCanonicalLowerUuid`, so upper- and mixed-case visitIds get 422 'visitId must be a uuid'.
  - :1020-1023: new `CANONICAL_LOWER_UUID_RE` (no /i) and `isCanonicalLowerUuid`.
  - The shared `UUID_RE` /i at :1018 is unchanged and still used for the other ids.
- apps/teacher-web/src/lib/enhanced-verification.ts: `WRONG_SCOPE_COPY` constant (:13-18); `formatEnhancedDenial` WRONG_SCOPE returns the fixed copy and never appends the server message (:142-144). P2-112t2, copy only.
- No other product source changed.

## Migration / schema
Non-evidence paths matching migrat|schema|.sql: only packages/contracts/scripts/validate-schemas.mjs, which is the contracts JSON-schema validator, not DB. **No migration and no DB schema change, so a code-only restart is applicable.**

## Test changes (reviewed for weakening)
- qr-validate-visitid-format-p2-112b: the weak upper-case control (`notEqual 422 && <500`) is replaced by an exact 422 with zero writes. Stronger.
- New qr-validate-visitid-case-p2-112c (216 lines) and uuid-case-route-audit-p2-112c (report-only audit). New coverage.
- teacher-web tests: copy assertions become exact equality, plus no server message appended. Stronger.
- Contracts: new fixtures and validator rules (P2-097q). Additive.
- Nothing is weakened.
