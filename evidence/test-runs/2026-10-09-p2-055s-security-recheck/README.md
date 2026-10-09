# P2-055s: security re-check of the NEW-1 fix (P2-048d) and P2-050b E1 (evidence)

This is an independent RG Security re-check of main `9c37e96c78a01d37c88a9fb361a498e047bf6ac2`. That commit contains Backend P2-048d (the NEW-1 past-owner approval fix), P2-050b (hold/retain detail and additive migration 0015) and RCC P2-048c.

- Synthetic and local only. No product code was changed.
- RG-016 and SEC-004 are **not** closed. There is no G1.

Handoff: `evidence/handoffs/TASK-P2-055s-security-recheck.md`.

## Files

| File | Driver | What it is |
|------|--------|------------|
| `probe-p2055s.test.mts` | sql.js + PGlite (`PROBE_DRIVER`) | New P2-055s probes: item 1 (NEW-1 repro), item 2 (Backend EC1-7), item 3a-f, item 4 (E1), item 5 (0015), item 7 (roles). 13 tests. |
| `probe-p2055s-sqljs.log` / `probe-p2055s-pglite.log` | each | 13/13 pass on each driver. The PROBE lines are identical on both drivers apart from timings and byte counts (jsonb). |
| `probe-p2054s-regress.test.mts` | both | P2-054s probe, re-pointed at this worktree. Assertions unchanged. |
| `regress-p2054s-{sqljs,pglite}.log` | each | 15/15. The only diff from P2-054s is `5d`: the old NEW-1 repro now gets 403 SELF_APPROVAL_FORBIDDEN where it used to get 201. Its follow-on resolve shows 409 STALE_VERSION only because that old probe hard-codes `expectedVersion: 4`, and the refused approval no longer bumps the version. |
| `probe-p2042f-regress.test.mts` | both | P2-042f/P2-045s probe (original 10 items, obs a-f, migration 0014 twice), re-pointed. |
| `regress-p2042f-{sqljs,pglite}.log` | each | 29/29. |
| `npm-test-sqljs.log` / `npm-test-pglite.log` | each | `services/cloud-api` `npm test`: 373/373 on sql.js and 373/373 with `CLOUD_DB_DRIVER=pglite`. |
| `focused-p2048d-p2050b.log` | both (the files loop over drivers) | `past-owner-approval-p2-048d`, `dismissal-hold-detail-p2-050b` and `disassoc-owner-p2-048b`: 79/79. |
| `tsc.log` | n/a | `tsc -p tsconfig.json --noEmit`: exit 0. |
| `rcc-vitest.log` | n/a | `apps/rcc` `npx vitest run`: 19 files, 179/179. |
| `rcc-grep.log` | static | Guardian-only routes and approval/owner request bodies in `apps/rcc/src`. |
| `static-checks.log` | static | Seed/ids/auth diff a505fec..9c37e96 (none), 0015 keyword scan, pg/sqlite schema diff, sql-prep diff (none). |

## Harness notes

- The two B1 types (`custody_restriction`, `staff_disagreement`) have no executable resolve action this wave. That means the resolve gate cannot be reached through the API. As in P2-045s and P2-054s, the probe reaches it by flipping the stored type to `mismatched_tag_plate` with `secondary_reviewer_required=1` and a synthetic visit. This is done after approvals; the proposal digest does not include the type. `approve()` restores the B1 type around an approval call.
- Race probes (3e) wrap `db.transaction`. When the call stack matches the service function, they run one competing request between the service's pre-check and its write transaction.
- Item 1 also inserts a forged approval row from the past owner directly into the database. This proves that the resolve gate itself excludes the past owner, independent of the approval route.

## How to re-run

```bash
cd services/cloud-api   # checkout at 9c37e96; probes import from /workspace/rideguard-wt-security-p2055s (PROBE_ROOT overrides for probe-p2055s)
for d in sqljs pglite; do
  PROBE_DRIVER=$d node --import tsx --test ../../evidence/test-runs/2026-10-09-p2-055s-security-recheck/probe-p2055s.test.mts
  PROBE_DRIVER=$d node --import tsx --test ../../evidence/test-runs/2026-10-09-p2-055s-security-recheck/probe-p2054s-regress.test.mts
  PROBE_DRIVER=$d node --import tsx --test ../../evidence/test-runs/2026-10-09-p2-055s-security-recheck/probe-p2042f-regress.test.mts
done
npm test; CLOUD_DB_DRIVER=pglite npm test
node --import tsx --test test/past-owner-approval-p2-048d.test.ts test/dismissal-hold-detail-p2-050b.test.ts test/disassoc-owner-p2-048b.test.ts
npx tsc -p tsconfig.json --noEmit
cd ../../apps/rcc && npx vitest run
```
