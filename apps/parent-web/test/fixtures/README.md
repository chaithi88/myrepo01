# Parent-owned live-shaped fixtures (P2-131 follow-up 4)

Captured 2026-12-12 (CT) from real `GET /v1/parent/today` output of cloud-api at main `d07af09b`
(Backend NF-33 included) on a throwaway TCP pg stack with synthetic data and tokens.
Children are the objects from `children[]` unmodified (seed ids, `Avery Synthetic` / `Avery Quinn (demo)` guardians).

| File | Student | State |
|---|---|---|
| `parent-today-child.bus-never-dispositioned.live.json` | Bob Synthetic | baseline before any record (plan bus, expected) |
| `parent-today-child.walker-never-dispositioned.live.json` | Riley Quinn | baseline before any record (plan walker, expected) |
| `parent-today-child.bus-recorded.live.json` | Bob Synthetic | Teacher recorded Bus (`dismissed_other_method` / `otherMethod: bus`) |
| `parent-today-child.bus-reverted-keeps-plan.live.json` | Bob Synthetic | school_admin Q2 revert; **plan still bus** (`pickupMethod: "bus"`, `expected`, `otherMethod: null`) |
| `parent-today-child.walker-recorded.live.json` | Riley Quinn | school_admin recorded Walker |
| `parent-today-child.walker-reverted-keeps-plan.live.json` | Riley Quinn | school_admin Q2 revert; **plan still walker** |

The reverted payloads are byte-identical to the same children before any disposition was recorded
(checked live), which is what Parent relies on: a reverted child is an ordinary expected child.
Used by `test/revertKeepsPlanFixture.test.ts`. Architect may want to promote the two `*-reverted-keeps-plan`
fixtures into `packages/contracts/fixtures/responses/` (Architect-owned; not edited here). Note the official
`parent-today-child.reverted-expected.response.json` has `pickupMethod: null` and `permissions: ["view"]`, so it does not
cover a revert that keeps a bus/walker plan.
