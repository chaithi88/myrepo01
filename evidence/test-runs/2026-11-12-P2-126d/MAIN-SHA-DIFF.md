# P2-126d — product files in 86c7b76f vs d0d25eb5 and e07165b2

Recorded from worktree after checkout of `86c7b76f9e61f7648e06a7ce968057c59bbf6bbb` on branch `task/P2-126d-qa`.

## vs d0d25eb5484a4c008ad4c602c97b30c107790f42 (P2-123e integrated product)

### Product / runtime src (services/**/src, apps/**/src, packages, database, infra)

```
 services/cloud-api/src/routes/register.ts          | 36 ++++++++++++-------
 .../src/services/authorizationProtocolService.ts   | 42 +++++++++++++++++-----
 .../cloud-api/src/services/dismissalService.ts     |  4 +++
 .../src/services/guardianArrivalService.ts         |  4 ++-
 services/cloud-api/src/services/sessionService.ts  |  6 ++++
 services/cloud-api/src/services/visitService.ts    |  6 ++++
 6 files changed, 76 insertions(+), 22 deletions(-)
```

### All non-evidence paths (for honesty; includes tests/docs)

```
 services/cloud-api/src/routes/register.ts          |  36 +-
 .../src/services/authorizationProtocolService.ts   |  42 +-
 .../cloud-api/src/services/dismissalService.ts     |   4 +
 .../src/services/guardianArrivalService.ts         |   4 +-
 services/cloud-api/src/services/sessionService.ts  |   6 +
 services/cloud-api/src/services/visitService.ts    |   6 +
 .../cloud-api/test/b1-a2-fixes-p2-042d.test.ts     |  28 +-
 .../disposition-unknown-state-r4-p2-094.test.ts    |  18 +-
 .../test/session-close-resolution-p2-042.test.ts   |  25 +-
 tests/acceptance/p2-045/pg-path-cases.test.ts      |  62 ++-
 tests/acceptance/p2-123g/run.py                    | 133 +++++
 tests/acceptance/p2-126c/race-rtc-first.mts        | 207 ++++++++
 tests/acceptance/p2-126c/rcc-realapi.mts           |   5 +
 tests/acceptance/p2-126c/run.py                    |  33 ++
 tests/security/p2-125s-e18-matrix.test.mts         | 399 +++++++++++++++
 tests/security/p2-125s-r2-elines.test.mts          | 567 +++++++++++++++++++++
 tests/security/p2-125s-r2-nf14.test.mts            | 103 ++++
 tests/security/p2-125s-r2-nf20-delegate.test.mts   |  32 ++
 tests/security/p2-125s-r2-nf21-repro.test.mts      |  45 ++
 tests/security/p2-125s-r2-p2096area1.test.mts      |  25 +
 tests/security/p2-125s-r2-p2120e.test.mts          | 108 ++++
 tests/security/p2-125s-r2-p2123e-races.test.mts    | 121 +++++
 tests/security/p2-125s-r2-races.test.mts           | 423 +++++++++++++++
 tests/security/p2-125s-r2-ruling1.test.mts         |  50 ++
 tests/security/p2-125s-r2-samekey.test.mts         |  38 ++
 tests/security/p2-125s-r2-strand.test.mts          | 140 +++++
 tests/security/p2-125s-races.test.mts              | 360 +++++++++++++
 tests/security/p2-125s-recheck.test.mts            | 509 ++++++++++++++++++
 tests/security/p2-125s-strand-p2120d.test.mts      | 277 ++++++++++
 .../p2-125s2/p2-125s2-authz-revision.test.mts      | 165 ++++++
 .../p2-125s2/p2-125s2-lazy-expiry-claims.test.mts  | 314 ++++++++++++
 tests/security/p2-125s2/probe-db.mts               |  22 +
 tests/security/p2-125s2/r2-lib.mts                 | 195 +++++++
 tests/security/p2-125s2/tools/pg-throwaway.sh      |  31 ++
 tests/security/p2-125s2/tools/run-leg.sh           |  14 +
 tests/security/p2-125s2/tools/summarize.mjs        |   9 +
 tests/security/probe-db.mts                        |  22 +
 tests/security/r2-lib.mts                          | 195 +++++++
 .../regr-p2115s-nf18-oracle-VERBATIM.test.mts      | 395 ++++++++++++++
 tests/security/regr-p2115s-nf18-oracle.test.mts    | 280 ++++++++++
 tests/security/regr-probe-db.mts                   |  28 +
 tests/security/regr-probe-p2101s-nf10.test.mts     | 313 ++++++++++++
 tests/security/regr-probe-p2101s-nf11.test.mts     | 263 ++++++++++
 tests/security/regr-probe-p2108s-nf16.test.mts     |  86 ++++
 tests/security/regr-probe-p2111s-nf17.test.mts     | 249 +++++++++
 tests/security/regr-probe-p2112s-case.test.mts     | 263 ++++++++++
 tests/security/regr-probe-p2112s.test.mts          | 345 +++++++++++++
 tests/security/regr-probe-p2113s-uuidcase.test.mts | 244 +++++++++
 tests/security/tools/mig0019-probe.mjs             |  48 ++
 tests/security/tools/pg-throwaway.sh               |  30 ++
 tests/security/tools/run-final-batch.sh            |  13 +
 tests/security/tools/run-leg.sh                    |  14 +
 tests/security/tools/run-regr-batch.sh             |  13 +
 53 files changed, 7317 insertions(+), 40 deletions(-)
```

## vs e07165b2db99489ae482ef2e46de228b3cf499d9 (previous main; P2-123g complete, P2-123h assigned)

### Product / runtime src

```
 services/cloud-api/src/routes/register.ts          | 36 ++++++++++++-------
 .../src/services/authorizationProtocolService.ts   | 42 +++++++++++++++++-----
 .../cloud-api/src/services/dismissalService.ts     |  4 +++
 .../src/services/guardianArrivalService.ts         |  4 ++-
 services/cloud-api/src/services/sessionService.ts  |  6 ++++
 services/cloud-api/src/services/visitService.ts    |  6 ++++
 6 files changed, 76 insertions(+), 22 deletions(-)
```

### Named files under services/**/src

Named product files vs both d0d25eb5 and e07165b2 (identical product delta; all from P2-123i commit 25ec8806):

- `services/cloud-api/src/routes/register.ts`
- `services/cloud-api/src/services/authorizationProtocolService.ts`
- `services/cloud-api/src/services/dismissalService.ts`
- `services/cloud-api/src/services/guardianArrivalService.ts`
- `services/cloud-api/src/services/sessionService.ts`
- `services/cloud-api/src/services/visitService.ts`

No `database/` or `infra/` changes and no new migrations after `0019_p2_123d_session_release_recovery.sql`. Apps and packages src are unchanged. Test-only and Security probe additions since d0d25eb5 (P2-123f/g, P2-125s/s2, P2-126c harnesses) are listed in the non-evidence tree above. P2-123i itself did not add a dedicated cloud-api unit test file; NF-19/20/21 coverage is in existing plus `tests/security/p2-125s-r2-nf20-delegate.test.mts`, `p2-125s-r2-nf21-repro.test.mts`, and `p2-125s-r2-samekey.test.mts`.
