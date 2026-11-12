# P2-126b progress — Nov 12 resume (America/Chicago)

Resume started 2026-11-12T17:03:06.685575-06:00 at branch tip 8db1318c. Box rebooted ~14:50 CT; prior PG 55626 and QA APIs are gone. Demo ports were not listening at resume start (DevOps restore in progress); they will be recorded read-only before/after and never touched.

Critical dependencies: free throwaway TCP port/root; embedded Postgres 18.4 native at `/workspace/rideguard-tools/embedded-pg-18.4/...`; fresh `npm ci` and domain/api-client/device-adapters/ui/cloud-api prebuilds; actual `migrate.mjs` including 0019; fail-loud closed-port control. Product stays a2227ecb. P2-124b RCC test fixtures exist on main 2ffe0a2a/5e4537d1; contract OpenAPI from P2-120c is a reported exception and will not be overlaid.

ETA for remaining reruns, RCC, SUMMARY/handoff, scan and teardown: about 17:00–19:00 CT Nov 12, depending on `npm ci` and RCC duration. No calendar event or later execution was scheduled.

Nov 7 note (unchanged historical progress):

# P2-126b progress —17:10CT

Canonical reconciled: initial115/6 vs complete rerun121/0; fresh committed-tree actual-migrate CLI canonical121/0. QA reporting defect was missing attempt authority; raw242 entries verified. Scoped full legacy suites corrected: guardian11/0, handoff7/0, QR10/0 plus2 explicitly superseded historical topology skips. As-is8/3,2/5,6/4 preserved.

P2-120d ruling received without changing productSHAa2227ecb. Initial28 ruling controls27passed/1FAILED: consumed grant + RTC permits a new server-validated verification201, conflicting with required consumed-verification refusal cell. Investigating downstream release blockade separately; no product changes or oracle weakening. Architect+Backend ruling needed; not established release bypass. O2 allowed bookkeeping and both supported RTC paths pass. Final expanded evidence ETA ~17:20–17:30CT; Security sole NF14 gate still pending.
