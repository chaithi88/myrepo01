# TASK-P2-095c — parent-web/delegate-web dateDisplay sync (Parent)

- Branch: `task/P2-095c-dateDisplay-sync` (local only, not pushed). Base: `3572523` (main, Merge Security P2-101s).
- Repro on 3572523: parent-web `npm test` gives **67/68**. The failing test is `P2-095: both dateDisplay copies have no device-time
  fallback and stay in sync` (`test/schoolTimeZoneParent.test.ts`).
- Fix commit: `4850ffc`. `apps/parent-web/src/lib/dateDisplay.ts` is now byte-identical to the delegate-web copy, minus its
  `/* Copy of ... */` header line, so it includes the `formatSchoolWindow` multi-day/DST logic. The sync test is unchanged and not weakened.
  `apps/parent-web/test/multiDayWindow.test.ts` mirrors the delegate-web formatSchoolWindow cases (5 tests). The delegate-web
  passTimes case is not mirrored because parent-web has no passTimes.
- No shared-copy extraction. Both apps are separate packages, and a shared module would need a packages/ change or a
  cross-app import, so it is out of scope.

## Root cause
P2-095b commit `f530868` fixed `formatSchoolWindow` in `apps/delegate-web/src/lib/dateDisplay.ts` only. The P2-095 sync test
lives in parent-web, not delegate-web, so delegate-web's own suite (53/53) stayed green.

## Why the earlier 68/68 didn't catch it
In P2-095b I ran the parent-web suite (68/68) only at base `51f7956`, before `f530868`. After the fix I re-ran only delegate-web
and typecheck. I also reasoned that parent-web was "unchanged", but its test reads the delegate-web file. The P2-095b report
overstated this. Lesson: run every app's full suite after the final commit, because cross-app sync tests exist.

## Results (after the final commit)
See the report. Full `npm test` and `tsc --noEmit` were run for parent-web, delegate-web and parent-mobile.
No servers were started. Demo :3003/:4000 was not touched. No G1 / Enhanced-complete / production-ready claim.
