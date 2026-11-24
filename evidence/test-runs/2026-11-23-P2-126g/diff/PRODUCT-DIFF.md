# Product diff for P2-126g (verified in /workspace/rideguard)

All SHAs resolved in `/workspace/rideguard` on 2026-11-23, America/Chicago (CST, UTC-6).
Coordinator claims were checked against git, not taken as given.

## Verified SHAs

| label | full SHA | subject | date (iso-strict) |
|---|---|---|---|
| local main / P2-126g base | `903e70e3ec8a0e9c2dc03ae0a86b384042925066` | Board: sync Nov 20-23 deliveries through P2-125s5 GO (8183ea51); assign P2-126g QA + P2-123l Backend; record NF-28 | 2026-11-23T20:58:30-06:00 |
| claimed runtime-identical tip | `a6827d116e667073938c09a97bc19da819d5619a` | Merge P2-123k-b Backend (C10 runtime denylist, AU-3 8 events, NF-24 idempotency, NF-19 4xx; pending Security) | 2026-11-20T04:21:19-06:00 |
| P2-123h Backend remainder merge | `09f76c63eb2cf57ed3ad86fff183142cb87721cc` | Merge P2-123h Backend remainder (45 test files date-independent; test-only) | 2026-11-23T20:46:43-06:00 |
| P2-125s5 Security merge | `8183ea5186e6aea33c2bdf3992c5a75cec56ed66` | Merge P2-125s5 Security (AR/AU-3/C10/C7/C14 PASS; NF-19 & OBS-10 CLOSED; NF-24 partial; raw-SQL ruling; conditional GO a6827d11/09f76c63 + 0019) | 2026-11-23T20:57:58-06:00 |
| P2-126f official3 138/0/5/0 base | `b1fca214903e5a6d95139c689324a0968d9938c4` | Merge P2-127t Teacher: EnhancedVerifierPanel posts recorded delegation id; omits unknown authorizationRevision (J2B 10/10) | 2026-11-20T03:24:19-06:00 |

Ancestry: `b1fca214`, `a6827d11`, `09f76c63`, and `8183ea51` are all ancestors of `903e70e3`.
`903e70e3` is current `main`. Commit counts: `a6827d11..903e70e3` = 23; `b1fca214..903e70e3` = 65.

Exact `git diff --stat` output (unmodified) is in:
- `stat-a6827d11-903e70e3.txt`
- `stat-b1fca214-903e70e3.txt`

Matching `--name-status` lists: `names-a6827d11-903e70e3.txt`, `names-b1fca214-903e70e3.txt`.

## a6827d11..903e70e3 — runtime-identical check

```
git diff --shortstat a6827d11..903e70e3
 696 files changed, 110898 insertions(+), 500 deletions(-)
```

Classification of those 696 paths:

| class | files | insertions/deletions |
|---|---|---|
| runtime (`apps/`, `packages/`, `services/`, `infra/` excluding tests) | **0** | +0/−0 |
| migration / schema (`database/**`) | **0** | +0/−0 |
| product tests (`services/cloud-api/test/**`) | 45 | +405/−154 |
| other tests (`tests/security/**`) | 21 | +1068/−0 |
| docs / evidence | 630 | +109425/−346 |
| other | 0 | +0/−0 |

Blob-level compare of every non-test file under `apps/`, `packages/`, `services/`, `infra/`, and `database/` between `a6827d11` and `903e70e3`: no files added, removed, or blob-changed. `database/migrations/0019_p2_123d_session_release_recovery.sql`, `database/schema.sql`, and `infra/tcp-postgres/migrate.mjs` have identical blobs on both SHAs (and also on `b1fca214`).

**Finding:** `903e70e3` is runtime- and migration-identical to `a6827d11`. The range is P2-123h Backend remainder (test-only date independence in 45 cloud-api tests), P2-125s5 Security evidence/tools/tests, the `09f76c63` / `8183ea51` merges, and the `903e70e3` board note. The Coordinator claim holds for runtime files.

## b1fca214..903e70e3 — changes since P2-126f official3 138/0/5/0

```
git diff --shortstat b1fca214..903e70e3
 1308 files changed, 187366 insertions(+), 764 deletions(-)
```

Classification of those 1308 paths:

| class | files | insertions/deletions |
|---|---|---|
| runtime | 19 | +973/−252 |
| migration / schema | **0** | +0/−0 |
| product tests | 54 | +2018/−166 |
| other tests | 33 | +2150/−0 |
| docs / evidence | 1202 | +182225/−346 |
| other | 0 | +0/−0 |

Migration ceiling is already `0019_p2_123d_session_release_recovery.sql` on `b1fca214`; the 0019 blob is unchanged through `903e70e3`. No new migrations in this range.

### Runtime / contracts files (19)

Teacher-web `package.json` only adds two unit test files to the `test` script (P2-127u / P2-120g test-only). It is listed here because it lives under `apps/`; it is not a runtime source change.

- `apps/teacher-web/package.json` — `cfb4b45d` (P2-127u), `1c05d168` (P2-120g C4/C6 guard); test script only
- `packages/contracts/README.md`
- `packages/contracts/audit/audit-events.p2-120f.json`
- `packages/contracts/audit/audit-events.p2-120g.json` (new)
- `packages/contracts/openapi/openapi.yaml`
- `packages/contracts/scripts/validate-schemas.mjs`
  — all contracts files: `b6605dbf` (P2-120g terminal revision invariant / AU-3 audit design)
- `services/cloud-api/src/routes/register.ts` — P2-123k-b (`4585c196` NF-24, `09d16982` OrReplay)
- `services/cloud-api/src/services/authorizationProtocolService.ts` — P2-123k-a (`b7b12b3e`), P2-123k-b (`fd8a2698` NF-19)
- `services/cloud-api/src/services/batchService.ts` — P2-123k-b NF-19
- `services/cloud-api/src/services/dismissalService.ts` — P2-123k-b AU-3, NF-24, NF-19
- `services/cloud-api/src/services/exceptionsService.ts` — P2-123k-b NF-19
- `services/cloud-api/src/services/guardianArrivalService.ts` — P2-123k-b NF-24
- `services/cloud-api/src/services/guardianService.ts` — P2-123k-a, P2-123k-b AU-3 / NF-19
- `services/cloud-api/src/services/importService.ts` — P2-123k-b AU-3 / NF-19
- `services/cloud-api/src/services/pickupPersonBinding.ts` — P2-123k-a
- `services/cloud-api/src/services/sessionService.ts` — P2-123k-b AU-3 / NF-19
- `services/cloud-api/src/services/studentDateRelease.ts` — P2-123k-a
- `services/cloud-api/src/services/verificationService.ts` — P2-123k-a
- `services/cloud-api/src/util/auditEvent.ts` — P2-123k-b C10 (`c39be74d`)

These are the runtime changes official3 / canonical 121 on `903e70e3` are exercising versus the P2-126f `b1fca214` 138/0/5/0 run. `infra/` and `packages/` src outside contracts are unchanged.

### Tests in the same range (not oracles we changed)

P2-123k Backend tests (AR/AU-3/C10/NF-19/NF-24), P2-123h remainder date-independence in 45 cloud-api tests, P2-127u / P2-120g teacher-web tests, and P2-125s4/s5 Security probes. P2-126g does not edit product code or journey oracles.
