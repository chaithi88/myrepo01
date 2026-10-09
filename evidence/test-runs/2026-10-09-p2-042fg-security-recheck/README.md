# P2-042f / P2-042g security re-check evidence

Independent RG Security re-check of main tip
`4606f78fd2e166751f892e1154ba7a4ab8731056` (P2-042f visit-resolve
atomicity + txScope, and P2-042g Postgres SQL alias / driver-neutral
tests). Synthetic / local only. Not wired into the product test suite.

Reviewed commit: **4606f78**. Result: **PASS** (obs e bypass closed on
both drivers). RG-016 and SEC-004 were **not** closed.

## Files

| File | Commit | Driver / role | Notes |
|------|--------|---------------|-------|
| `probe-p2042f.test.mts` | source for both | sql.js + PGlite | Independent probe. Hardcodes a worktree `services/cloud-api` import root; see re-run below. |
| `sqlprep-audit.mts` | 4606f78 | n/a (static) | Compares old vs new `rewriteSqliteSqlForPg` on every `roles_json` / `permissions_json` SQL string under `services/cloud-api/src`. |
| `probe-sqljs.log` | **4e710b3** (P2-042f only) | sql.js | Baseline probe run before P2-042g. |
| `probe-pglite.log` | **4e710b3** (P2-042f only) | PGlite | Baseline probe run before P2-042g. |
| `npm-test-pglite.log` | **4e710b3** (P2-042f only) | PGlite | Full `npm test` in `services/cloud-api` (baseline; PGlite had known driver-only failures before P2-042g). |
| `probe-4606f78-sqljs.log` | **4606f78** | sql.js | Probe **29/29** pass. |
| `probe-4606f78-pglite.log` | **4606f78** | PGlite | Probe **29/29** pass. |
| `g-npm-test-sqljs.log` | **4606f78** | sql.js | Full suite **294/294**. |
| `g-npm-test-pglite.log` | **4606f78** | PGlite | Full suite **294/294**. |
| `g-focused.log` | **4606f78** | default (sql.js) | Focused RG-016 / exceptions suite **42/42**. |
| `g-tsc.log` | **4606f78** | n/a | `tsc` exit 0. |

## How to re-run

Probes are evidence copies. They are **not** registered under
`services/cloud-api/test/`. They expect to run against a checkout of
`services/cloud-api` (the probe currently imports from
`/workspace/rideguard-wt-security-p2042f/services/cloud-api`; point that
constant at your checkout of tip `4606f78` or later).

```bash
# From a worktree at 4606f78 (or later that includes P2-042f/g):
cd services/cloud-api

# Independent probes (driver via PROBE_DRIVER)
PROBE_DRIVER=sqljs  node --import tsx --test /path/to/probe-p2042f.test.mts
PROBE_DRIVER=pglite node --import tsx --test /path/to/probe-p2042f.test.mts

# sql-prep audit (static; no DB)
node --import tsx /path/to/sqlprep-audit.mts

# Suite / focused / typecheck (as recorded in g-*.log)
npm test
CLOUD_API_DB_DRIVER=pglite npm test
node --import tsx --test test/exceptions-api-p2-036.test.ts test/exceptions-api-p2-042.test.ts test/*rg016*.test.ts test/*p2-042*.test.ts
npx tsc -p tsconfig.json --noEmit
```

Exact focused glob used for `g-focused.log` may vary; the recorded log
is authoritative for the 42/42 count at tip `4606f78`.

## Secret scan

Scanned on copy for Bearer JWTs, private keys, AWS keys, and
password/secret/api-key assignments. No real credentials found.
Synthetic Oak/Pine fixture UUIDs and role names only.

## Out of scope (not copied)

`base-*`, `full-*`, `new*`, `contracts.log`, and `rcc-realapi.log` in
`/workspace/scratch-p2042f/` were created by another agent and are not
part of this Security evidence drop.
