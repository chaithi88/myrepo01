# P2-112s step 0 — diff efce4fd..b2e01c1f (non-evidence)

```
 apps/teacher-web/package.json                      |   2 +-
 apps/teacher-web/src/lib/enhanced-verification.ts  |   8 +-
 apps/teacher-web/test/integration-live.test.ts     |   2 +-
 apps/teacher-web/test/pickup-school-scope.test.ts  |   4 +-
 .../test/validate-reason-p2112t.test.ts            |  71 +++++++
 docs/architecture/ARCHITECTURE_STATUS.md           |   4 +
 infra/DEMO_REFRESH_RUNBOOK.md                      |  37 +++-
 .../qr-validate.already-consumed.response.json     |  10 +
 .../responses/qr-validate.qr-expired.response.json |  10 +
 .../qr-validate.refusal-visit-echo.invalid.json    |  11 ++
 .../qr-validate.valid-with-reason.invalid.json     |  12 ++
 .../responses/qr-validate.valid.response.json      |  12 ++
 .../responses/qr-validate.validation.error.json    |   5 +
 ...-validate.wrong-scope-student-echo.invalid.json |  10 +
 ....wrong-scope-student-not-on-visit.response.json |  10 +
 ...e.wrong-scope-visit-not-in-school.response.json |  10 +
 packages/contracts/openapi/openapi.yaml            | 177 ++++++++++++++++-
 packages/contracts/scripts/validate-schemas.mjs    |  59 ++++++
 .../src/services/authorizationProtocolService.ts   | 121 +++++++-----
 .../test/qr-validate-student-visit-p2-111.test.ts  |  11 +-
 .../test/qr-validate-visit-binding-p2-112b.test.ts | 219 +++++++++++++++++++++
 .../qr-validate-visitid-format-p2-112b.test.ts     | 200 +++++++++++++++++++
 .../cloud-api/test/security-fixes-p2-086.test.ts   |   4 +
 tests/acceptance/p2-108d/parent-replay-browser.mts |  11 +-
 .../p2-108e/qr-validate-wrong-visit.test.ts        | 175 ++++++++++++++++
 tests/acceptance/p2-108e/run-inproc.sh             |  33 ++++
 .../parent-enhanced/priority-negatives.test.ts     |   5 +-
 27 files changed, 1165 insertions(+), 68 deletions(-)
```

## Product hunks (services/cloud-api/src, only file: services/authorizationProtocolService.ts)
```
@@ -455,0 +456,50 @@ async function activeEdgeEpoch(db: DbClient, schoolId: string): Promise<number>
@@ -464,0 +515,6 @@ export async function validateQrPresentation(
@@ -470,12 +526 @@ export async function validateQrPresentation(
@@ -505,13 +549,0 @@ export async function validateQrPresentation(
@@ -522 +554,11 @@ export async function validateQrPresentation(
@@ -525,3 +567,3 @@ export async function validateQrPresentation(
@@ -612,21 +653,0 @@ export async function validateQrPresentation(
```

## Migration/schema
Non-evidence paths matching migrat|schema|.sql: 1 — only packages/contracts/scripts/validate-schemas.mjs (contracts JSON-schema validator, not a DB schema). services/cloud-api/migrations: 0 files changed. => code-only restart is applicable (no migration).

## Test/fixture review for weakened assertions (read every changed test hunk)
| File | Change | Weakened? |
|---|---|---|
| cloud-api/test/qr-validate-student-visit-p2-111.test.ts | adds bindJordan(visit) before control/positive cases (binds Jordan's seeded dismissal to the visit, as reserve already requires) | No — fixture follows the new (stricter) binding rule; assertions unchanged |
| cloud-api/test/security-fixes-p2-086.test.ts | clears a stale *uncommitted* Jordan dismissal binding left by an earlier test before qrArrived | No — test isolation only; assertions unchanged. (Note: only clears release_commit_id IS NULL rows, so no committed history is erased.) |
| tests/acceptance/parent-enhanced/priority-negatives.test.ts (AB-PD-10) | validates the Riley pass on a Riley visit (prepareEnhancedVisitBinding) instead of the default Jordan visit | No — the forwarded-QR≠identity assertions are unchanged; before NF-17 the pass validated on a visit without its student, which is now refused by design |
| tests/acceptance/p2-108d/parent-replay-browser.mts | B2.h/B2.i now assert the actual copy ('not shown again' / 'issued only once') strictly; literal 'link shown only once' FINDING check removed | Copy-only, per Coordinator F1 ruling; stricter (no FINDING tolerance). Not security-relevant |
| apps/teacher-web/test/integration-live + pickup-school-scope | 'Out of school scope' → neutral 'Not valid for this visit' + doesNotMatch old copy | No — matches the P2-112t neutral copy, adds a negative assertion |
| apps/teacher-web/test/validate-reason-p2112t.test.ts (new) | unknown reason → blocked (fail closed) | New coverage |
| cloud-api/test/qr-validate-visit-binding-p2-112b / -visitid-format-p2-112b (new) | Backend's own NF-17 / format tests | New coverage — note: they do NOT cover upper/mixed-case UUID visitId on PGlite/pg (see case matrix) |
