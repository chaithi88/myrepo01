# P2-057s: final RG-016-wave security re-check (evidence)

Independent RG Security re-check of main `f19e4a7d3cb33b72720b0c6680a3ffd7e9bb7e51`: P2-056 (NEW-3, 4a, NEW-2, 413/400), P2-050d, P2-050e, P2-048f route + RCC P2-048h picker. Previous reviewed base: `9c37e96`.

- Synthetic and local only. No product code changed. Not pushed.
- RG-016 and SEC-004 are **not** closed. There is no G1.

Handoff: `evidence/handoffs/TASK-P2-057s-security-recheck.md`.

## Files

| File | What |
|------|------|
| `probe-p2057s.test.mts` | New probes, items 1-7 and 9 (10 tests). `PROBE_DRIVER=sqljs|pglite`. |
| `probe-p2057s-{sqljs,pglite}.log` | 10/10 each. Only driver difference: non-uuid `responsibleStaffId` is 422 on sql.js and 500 on PGlite (pre-existing, nothing written). |
| `probe-p2042f-regress.test.mts`, `probe-p2054s-regress.test.mts`, `probe-p2055s-regress.test.mts` | Prior probes re-pointed at this worktree; assertions unchanged. |
| `regress-p2042f-*.log` | 29/29 each driver. Only changed PROBE line: route list now also shows `/eligible-owners (GET, HEAD)`. |
| `regress-p2054s-*.log` | 15/15 each. No changed PROBE line. |
| `regress-p2055s-*.log` | 13/13 each. Changed lines are the fixes: 3e approvals/proposals racing an owner change are now 409 STALE_VERSION (were 201); 4a custody keys 422 (were 200); 4b guardian/device list 403 (was 200+REASON); 4c >1 MiB 413 (was 500); PGlite audit count lower because refused writes no longer write. (The literal text "approval bump lost" in 3e is a hard-coded label from the old probe; version and audit now show no lost bump.) |
| `npm-test-{sqljs,pglite}.log` | cloud-api `npm test`: 446/446 on each. |
| `focused-sqljs.log`, `focused-pglite-env.log` | P2-056, P2-050d, P2-050e, P2-048f, P2-050b files (each loops both drivers): 96/96, run twice. |
| `tsc-cloud-api.log`, `tsc-rcc.log` | `tsc --noEmit`: exit 0 both. |
| `rcc-vitest.log` | RCC `vitest run`: 21 files, 200/200. |
| `rcc-focused-p2048h.log`, `rcc-realapi.log` | p2048h + p2048c: 35/35; realapi: 32/32. |
| `rcc-grep.log` | RCC client call sites, guardian-only routes, picker gating. |
| `static-checks.log` | Range diffs (seed/ids/roles/database/db layer: none; no migration), code sites for the open defects. |

## Harness notes

- Race probes wrap `db.transaction`; when the stack matches the target service function they run one competing request between the service pre-check and its write transaction.
- B1 resolve gate is reached by flipping the stored type after approval (same harness as P2-045s/P2-054s/P2-055s).
- Item 5b installs a BEFORE INSERT trigger on `audit_event` (SQLite `RAISE(ABORT)`, PG plpgsql `RAISE EXCEPTION`) for hold/retain actions, then drops it.

## Re-run

```bash
cd services/cloud-api   # at f19e4a7
for d in sqljs pglite; do for p in p2057s p2055s-regress p2054s-regress p2042f-regress; do
  PROBE_DRIVER=$d node --import tsx --test ../../evidence/test-runs/2026-10-09-p2-057s-security-recheck/probe-$p.test.mts; done; done
npm test; CLOUD_DB_DRIVER=pglite npm test; npx tsc -p tsconfig.json --noEmit
cd ../../apps/rcc && npx vitest run && npx tsc --noEmit -p tsconfig.json
```
