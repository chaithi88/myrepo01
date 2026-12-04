# Runtime diff 09e297d4..b759c2ba (apps packages services infra database)

Recorded 2026-12-03 21:37 America/Chicago (CST, UTC-6).
Verdict: **runtime changed**. official3 and canonical 121 were rerun on `b759c2ba`.

The range includes the P2-131b/c + P2-131c2 merge (`03b6c904` / `3f1c8781`) and P2-131a6 contracts (`fef6992d` / `b759c2ba`), plus Security and matrix notes. `services/cloud-api` and `packages/domain` changed substantially; migration **0020** is now on main. official3 and canonical were both rerun and **did not** hold the previous 138/0/5/0 and 121/0/0/0 baselines (see SUMMARY). Oracles were not weakened.
