# Product diff for P2-126i (verified in /workspace/rideguard)

All SHAs resolved in `/workspace/rideguard` on 2026-11-23, America/Chicago (CST, UTC-6).
Coordinator claims were checked against git, not taken as given.

## Verified SHAs

| label | full SHA | subject | date (iso-strict) |
|---|---|---|---|
| local main / P2-126i base | `3c6051847d0a1f6c27ff5ec007563b40573bceb1` | Update board: P2-125s6 merged (3b42f35c); assign QA P2-126i and Backend P2-123m | 2026-11-23T22:11:26-06:00 |
| P2-125s6 merge | `3b42f35cd570638da032811927c34ec96b1b9efd` | Merge task/P2-125s6-security-p2123l-recheck (NF-25/26/27/C11/C3/R-RAW-1 & NF-24 5xx CLOSED; conditional GO c5874ffa+0019) | 2026-11-23T22:11:03-06:00 |
| Security GO / P2-123l merge | `c5874ffaf96cbb005b5907bd74ea08caf89b383e` | Merge task/P2-123l-s5-hardening (Backend Low hardening: NF-24 residual, NF-25, NF-26, NF-27, C11, C3, R-RAW-1/2; pending Security P2-125s6) | 2026-11-23T21:28:44-06:00 |
| P2-126h merge (138/0/5/0 baseline) | `9fb799354cc3470683dd96eed2647d1aab243a76` | Merge task/P2-126h-qa (J2.06R/J2S.06R ADR-013/P2-120f alignment + 138/0/5/0 green on HEAD) | 2026-11-23T21:18:08-06:00 |

Ancestry: `9fb79935`, `c5874ffa`, and `3b42f35c` are ancestors of `3c605184`. `9fb79935` is an ancestor of `c5874ffa`. `3c605184` is current `main`.

Exact `git diff --stat` output is in:
- `stat-c5874ffa-3c605184.txt`
- `stat-9fb79935-3c605184.txt`

Matching `--name-status` lists: `names-c5874ffa-3c605184.txt`, `names-9fb79935-3c605184.txt`.

## c5874ffa..3c605184 — runtime-identical check

```
git diff --shortstat c5874ffa..3c605184
 366 files changed, 40021 insertions(+), 1 deletion(-)
```

Classification of those 366 paths:

| class | files |
|---|---|
| runtime | **0** |
| migration / schema | **0** |
| product tests | **0** |
| other tests (`tests/security/p2-125s6/**`) | 13 |
| docs / evidence | 353 |
| other | 0 |

Blob-level compare of every non-test file under `apps/`, `packages/`, `services/`, `infra/`, and `database/` between `c5874ffa` and `3c605184`: no files added, removed, or blob-changed. Product tests in those trees are also unchanged (0).

`database/migrations/0019_p2_123d_session_release_recovery.sql`, `database/schema.sql`, and `infra/tcp-postgres/migrate.mjs` have identical blobs on `c5874ffa` and `3c605184` (and also on `9fb79935`). No `0020` migration exists. Ceiling remains **0019**.

**Finding:** `3c605184` is runtime- and migration-identical to `c5874ffa`. The range is P2-125s6 Security evidence, probes, and tools, plus board/merge commits `a6b68304`, `3b42f35c`, and `3c605184`. The Coordinator claim that the GO SHA is `c5874ffa + 0019` (board `3c605184`) holds for runtime files; 0019 was already present and unchanged.

## 9fb79935..3c605184 — changes since P2-126h official3 138/0/5/0

```
git diff --shortstat 9fb79935..3c605184
 503 files changed, 49587 insertions(+), 363 deletions(-)
```

Classification of those 503 paths:

| class | files |
|---|---|
| runtime | 13 |
| migration / schema | **0** |
| product tests | 2 |
| other tests (P2-125s6 Security) | 13 |
| docs / evidence | 475 |
| other | 0 |

Migration ceiling is already `0019_p2_123d_session_release_recovery.sql` on `9fb79935`; the 0019 / schema / `migrate.mjs` blobs are unchanged through `3c605184`. No new migrations in this range.

### Runtime files (13) — all P2-123l Backend s5 hardening

Introduced/changed in `dfb8deea` (P2-123l: harden NF-24 residual, NF-25/26/27, party-route C11, and raw-SQL audit writers). `rawAudit.ts` also typings in `c776806e`.

- `services/cloud-api/src/routes/register.ts`
- `services/cloud-api/src/services/authorizationProtocolService.ts`
- `services/cloud-api/src/services/batchService.ts`
- `services/cloud-api/src/services/dismissalService.ts`
- `services/cloud-api/src/services/exceptionsService.ts`
- `services/cloud-api/src/services/guardianArrivalService.ts`
- `services/cloud-api/src/services/guardianService.ts`
- `services/cloud-api/src/services/idempotency.ts`
- `services/cloud-api/src/services/pickupPlanService.ts`
- `services/cloud-api/src/services/sessionService.ts`
- `services/cloud-api/src/services/verificationService.ts`
- `services/cloud-api/src/services/visitService.ts`
- `services/cloud-api/src/util/rawAudit.ts` (new)

### Accompanying product tests (not oracles we changed)

- `services/cloud-api/test/p2-123l-s5-hardening.test.ts` (new, `eb9c7f74`)
- `services/cloud-api/test/ar-au-obs-p2-123k.test.ts` (`eb9c7f74`)

These are the runtime changes official3 / canonical 121 on `3c605184` exercise versus the P2-126h `9fb79935` 138/0/5/0 run (tip `038aff94`). Journey oracles were not changed in this range (P2-126h already landed in `9fb79935`). P2-126i does not edit product code or oracles.
