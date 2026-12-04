# Product diff for P2-126j (2026-12-03 baseline on `ba009a1a`)

Verified in `/workspace/rideguard` on 2026-12-03, America/Chicago (CST, UTC-6).
Coordinator claims were checked against git, not taken as given.

The Nov 23 P2-126j run (tip `d3ece920`) is not on this box; see `../PRIOR-RUN.md`. This file covers the fresh `ba009a1a` baseline only.

## Verified SHAs

| label | full SHA | subject | date (iso-strict) |
|---|---|---|---|
| local main / P2-126j base | `ba009a1a913a47fe307e9b757b754ca6d56ff481` | Merge P2-131 baseline timestamp fix (docs only) | 2026-12-03T18:57:32-06:00 |
| P2-129b board (live demo `c8e0662e` + 0019) | `449dffd1bdac53440725dfe317bdf0b9ab49a9a8` | Update board: P2-129b live demo serving c8e0662e + 0019 | 2026-11-25T19:31:50-06:00 |
| Security GO / P2-123m merge | `a826b8c12ac572b5886a955f385965ba084a2a92` | Merge task/P2-123m-s6-followup (Backend Low hardening: NF-24c, NF-29, R-RAW-2; pending Security P2-125s7) | 2026-11-23T22:34:41-06:00 |

Ancestry: `a826b8c1` and `449dffd1` are ancestors of `ba009a1a`. `a826b8c1` is an ancestor of `449dffd1`. `ba009a1a` is current `main`. Also present and ancestors of `ba009a1a`: P2-126i merge `c72f57fe`, board `5015e797`.

Exact `git diff --stat` output is in:
- `stat-a826b8c1-ba009a1a.txt`
- `stat-449dffd1-ba009a1a.txt`

Matching `--name-status` lists: `names-a826b8c1-ba009a1a.txt`, `names-449dffd1-ba009a1a.txt`.

## a826b8c1..ba009a1a — runtime-identical check

```
git diff --shortstat a826b8c1..ba009a1a
 590 files changed, 60832 insertions(+), 4 deletions(-)
```

Classification of those 590 paths:

| class | files |
|---|---|
| runtime | **0** |
| migration / schema | **0** |
| product tests | **0** |
| other tests (`tests/security/p2-125s7/**`) | 10 |
| docs / evidence | 580 |
| other | 0 |

Blob-level compare of every non-test file under `apps/`, `packages/`, `services/`, `infra/`, and `database/` between `a826b8c1` and `ba009a1a`: no files added, removed, or blob-changed. Product tests in those trees are also unchanged (0).

`database/migrations/0019_p2_123d_session_release_recovery.sql` (blob `df52f333…`), `database/schema.sql` (blob `3bf0a2f9…`), and `infra/tcp-postgres/migrate.mjs` (blob `8e7715f3…`) have identical blobs on `a826b8c1`, `449dffd1`, `5015e797`, and `ba009a1a`. No `0020` migration exists. Ceiling remains **0019**.

**Finding:** `ba009a1a` is runtime- and migration-identical to `a826b8c1`. The range is P2-125s7 Security tests/tools + evidence, P2-129b demo/ops evidence, and P2-131 coordinator/docs commits (including `449dffd1` and `ba009a1a`). Official3 / canonical 121 on `ba009a1a` therefore exercise the same runtime as the Security GO SHA `a826b8c1 + 0019`.

## 449dffd1..ba009a1a (docs only; context)

```
git diff --shortstat 449dffd1..ba009a1a
 2 files changed, 144 insertions(+)
```

Both paths are docs/evidence (`docs/delivery/tasks.csv` and P2-131 evidence). No runtime, migration, or test changes. `449dffd1` is also runtime-identical to `a826b8c1` / `ba009a1a` and would be a valid control SHA if official3 on `ba009a1a` failed.

P2-126j (this run) does not edit product code or oracles.
