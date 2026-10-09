# P2-054s: security re-check of P2-048b (evidence)

Independent RG Security re-check of main `a505fece8634a7dff10830d40f7bece8bb8f161c`
(merge of P2-048b: VISIT_DISASSOCIATED at handoff / reserve-release / commit-consumption,
and `POST /v1/exceptions/{id}/owner`). Synthetic / local only. No product code changed.
RG-016 and SEC-004 are **not** closed. No G1.

## Files

| File | Driver | What it is |
|------|--------|------------|
| `probe-p2054s.test.mts` | sql.js + PGlite (via `PROBE_DRIVER`) | New P2-054s probes, items 1-8 (15 tests). |
| `probe-p2054s-sqljs.log` | sql.js | 15/15 pass. |
| `probe-p2054s-pglite.log` | PGlite | 15/15 pass. Same PROBE lines as sql.js apart from JSON key order (jsonb). |
| `probe-p2042f-regress.test.mts` | sql.js + PGlite | The P2-045s / P2-042f probe from P2-052, re-pointed at this worktree. Assertions unchanged. |
| `regress-p2042f-sqljs.log` | sql.js | 29/29 pass. |
| `regress-p2042f-pglite.log` | PGlite | 29/29 pass. |
| `sqlprep-audit.mts` / `sqlprep-audit.log` | static (no DB) | Old vs current `rewriteSqliteSqlForPg` across every `roles_json`/`permissions_json` statement. 19 statements, 0 WHERE uses. Same set as 4606f78; P2-048b adds none. |
| `npm-test-sqljs.log` | sql.js | `services/cloud-api` `npm test`: 334/334. |
| `npm-test-pglite.log` | PGlite | `CLOUD_DB_DRIVER=pglite npm test`: 334/334. |
| `focused-p2048b.log` | both (file loops drivers) | `test/disassoc-owner-p2-048b.test.ts`: 40/40 (20 per driver). |
| `tsc.log` | n/a | `tsc -p tsconfig.json --noEmit`: exit 0. |

## How to re-run

The probes import from `/workspace/rideguard-wt-security-p2054s/services/cloud-api`
(override with `PROBE_ROOT=<checkout>/services/cloud-api` for the P2-054s probe; edit the
`R` constant in the other two). They are not registered under `services/cloud-api/test/`.

```bash
cd services/cloud-api   # checkout at a505fec or later
PROBE_DRIVER=sqljs  node --import tsx --test ../../evidence/test-runs/2026-10-09-p2-054s-security-recheck/probe-p2054s.test.mts
PROBE_DRIVER=pglite node --import tsx --test ../../evidence/test-runs/2026-10-09-p2-054s-security-recheck/probe-p2054s.test.mts
PROBE_DRIVER=sqljs  node --import tsx --test ../../evidence/test-runs/2026-10-09-p2-054s-security-recheck/probe-p2042f-regress.test.mts
PROBE_DRIVER=pglite node --import tsx --test ../../evidence/test-runs/2026-10-09-p2-054s-security-recheck/probe-p2042f-regress.test.mts
node --import tsx ../../evidence/test-runs/2026-10-09-p2-054s-security-recheck/sqlprep-audit.mts
npm test; CLOUD_DB_DRIVER=pglite npm test
node --import tsx --test test/disassoc-owner-p2-048b.test.ts
npx tsc -p tsconfig.json --noEmit
```

Expected regress diff vs P2-052 (`probe-4606f78-*.log`): only the report-only lines
`i:` (handoff and Enhanced reserve now 409 VISIT_DISASSOCIATED) and `iv:` (owner route now exists).
