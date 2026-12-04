# Runtime diff d3c97391..09e297d4 (apps packages services infra database)

Recorded 2026-12-03 20:28:00 -0600 America/Chicago (CST, UTC-6).
Verdict: **runtime changed**. official3 and canonical 121 will be rerun on this SHA.

```
 apps/parent-web/src/api/mapParentToday.ts          |  14 +-
 apps/parent-web/src/lib/dispositionStatus.ts       |  47 ++++-
 .../test/dispositionRevertFixtures.test.ts         | 205 +++++++++++++++++++++
 apps/parent-web/test/dispositionStatus.test.ts     |  17 +-
 .../contracts/audit/audit-events.p2-131a3.json     |   2 +-
 ...atch-discard-held.invalid-transition.error.json |   5 +
 ...reconciliation-incomplete.held-batch.error.json |  25 +++
 ...-blocked.batch-held-and-student-held.error.json |  16 ++
 .../visit-cancel-blocked.batch-held.error.json     |  12 ++
 packages/contracts/openapi/openapi.yaml            |  53 ++++--
 packages/contracts/scripts/validate-schemas.mjs    |  70 ++++++-
 11 files changed, 430 insertions(+), 36 deletions(-)
```

Changed paths: apps/parent-web (src + tests) and packages/contracts (OpenAPI, fixtures, validator). No services/, infra/, or database/ changes in this range. parent-web mapping/status changes can affect Parent Today surfaces, so both suites are rerun per the task rule.
