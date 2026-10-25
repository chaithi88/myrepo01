# TASK-P2-095b — Delegate pass re-check on main with P2-094 (Parent)

- Branch: `task/P2-095b-delegate-pass-recheck` (local only, not pushed)
- Base: `51f7956` (main; Merge Backend P2-094, contains P2-095 merge `e7c9b4f`)
- Scope: `apps/delegate-web` only (1 fix + test). Synthetic data only; throwaway cloud-api :4195/:4196
  (sql.js in-memory, built from this worktree at 51f7956), delegate-web dev :3196. Demo :3003/:4000 not touched.
- Evidence: `evidence/test-runs/2026-10-25-p2-095b/`

## Tests / typecheck (at 51f7956, before fix)
- delegate-web: 47/47 pass, `tsc --noEmit` clean. parent-web: 68/68 pass, `tsc --noEmit` clean.
- After fix: delegate-web 53/53 under TZ=Asia/Tokyo, UTC, America/Los_Angeles; tsc clean. parent-web is unchanged.

## Live checks (browser device zone ≠ school zone)
| Check | Result |
|---|---|
| (a) Valid pass has `timezone`, school-zone window/day/expiry | PASS. Server `timezone: "America/Chicago"`. Browser Asia/Tokyo: `Sun, Oct 25, 2026 · 3:14 PM – 5:24 PM CDT`, QR hint `expires 3:26 PM CDT`. No "Time zone unavailable". (`live-delegate-pass-chicago*.json`) |
| (b) Non-Chicago school tz | PASS. `SCHOOL_TZ=Pacific/Kiritimati` → server `timezone: "Pacific/Kiritimati"`, `schoolDate 2026-10-26`. Browser Asia/Tokyo (and America/Los_Angeles after the fix): `Mon, Oct 26, 2026 · 10:14 AM – 12:24 PM GMT+14`, `expires 10:27 AM GMT+14`. (`live-delegate-pass-kiritimati*.json`) |
| (c) Invalid/denied null dates | PASS. `definitely-not-a-claim` → `invalid`; claim-school≠grant-school → `denied`. Both return `schoolDate/windowStart/windowEnd/timezone: null`. They render the "Pass unavailable" panel with no window or formatted time, no tz-unavailable hint, and 0 page errors. |
| (d) No device-time fallback | PASS. All delegate-web/parent-web `Intl.DateTimeFormat` calls pass an explicit `timeZone` (school tz, or UTC for calendar-only `schoolDate`). There is no `toLocale*`/`getHours` in src. Live output never shows Tokyo/LA times. |

## Fix (Parent-owned, delegate-web) — commit `f530868`
- Bug: `formatSchoolWindow` dropped the end day and start abbreviation. The seed pass `synth-claim-jordan`
  (Oct 25 19:24Z → Nov 1 20:24Z) rendered `2:24 PM – 2:24 PM CST`, which reads as zero-length and gives the start the wrong abbreviation.
- Now: `2:24 PM CDT – Sun, Nov 1, 2026, 2:24 PM CST`. The same-day DST change shows both abbreviations. Same-day windows are unchanged.
- Test: `apps/delegate-web/test/multiDayWindow.test.ts` (6 tests; 5 fail on the old code).
- Live before/after: `live-seed-multiday-before-fix.json` / `-after-fix.json`.
- parent-web's copy of `formatSchoolWindow` has no callers and was left as is.

## Notes (not Parent-owned, not fixed)
- Seed `synth-claim-jordan` keeps `schoolDate 2026-10-25` when the school tz is Kiritimati, while its window starts Oct 26 there.
  The day label follows the server `schoolDate`, so this is a seed/back-end data question.
- Re-running the pass script against the same in-memory API shows no QR, because access was already approved or minted in the first run.
  A fresh API mints again (`live-delegate-pass-chicago-after-fix.json`).
- No G1 / Enhanced-complete / production-ready claim.
