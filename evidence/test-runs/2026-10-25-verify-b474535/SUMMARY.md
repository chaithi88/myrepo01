# P2-096v — RCC verification at main b474535 (Backend P2-104 schoolDate YYYY-MM-DD)

Throwaway detached worktree `/workspace/rideguard-wt-rcc-verify-b474535` at b474535 (removed after). No code changes.
Run 2026-10-25 ~16:16–16:25 CDT.

## Ancestry
2c47fcf (P2-096f) is an ancestor of b474535 (merged by 65b59a9).

## Results (final run)
| Step | Log | Result |
|---|---|---|
| npm ci | setup-npm-ci.log | exit 0 |
| package builds domain, api-client, device-adapters, ui | setup-package-builds.log | ok |
| tsc apps/rcc | tsc.log | exit 0 |
| RCC build | build.log | exit 0 |
| vitest full | vitest-full.log | 30 files, 266/266 |
| real-API all, RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1 | vitest-realapi-all.log | 7 files, 58/58 (p2044 12, p2048c 10, p2048h 11, p2070b 7, p2096 10, p2096f 6, p2096pending 2; both probes present, FORCED) |

`attempt1-*.log`: first pass built only domain, api-client, device-adapters (the set listed in infra/DEMO_REFRESH_RUNBOOK.md §1h/§5, P2-092d). apps/rcc tsc and build then fail with TS2307 `Cannot find module '@rideguard/ui'` (plus two TS18048 follow-on errors in ScreenStateBanner.tsx from the unresolved type). Not a code defect: after `npm run build -w @rideguard/ui` all steps pass. Runbook risk recorded below. attempt1 vitest runs (30/266, 7/58) passed even without the ui build.

## schoolDate paths (apps/rcc/src at b474535)
- Read of `session.schoolDate`: only `components/LiveHeader.tsx:32`, rendered verbatim (`Session {schoolDate} · {status}`). No Date parsing, no `.slice`, no comparison.
- Session list / live workspace: `useLiveWorkspace.ts:196-200` and `useOpsWorkspace.ts:114-117` pick the session by `status` / `sessionId`, never by date.
- Close / reopen: `lib/sessionClose.ts` does not read schoolDate (version, status, roles, ids only).
- Date the RCC sends on create: `lib/schoolDate.ts resolveSchoolDate` formats today in the server-reported membership timezone with Intl parts → `YYYY-MM-DD`; never `toISOString().slice(0,10)`.
- No `new Date(` / `Date.parse` / `.slice(0,10)` on schoolDate anywhere in apps/rcc/src (Date.parse only on generatedAt / openedAt timestamps).

## Does the real-API run exercise the plain format?
The standard RCC real-API harness uses the sql.js driver; sql.js stores school_date as TEXT and already returned YYYY-MM-DD before P2-104, so the 58 tests do not exercise the pg/PGlite Date path. A throwaway probe (schooldate-probe-source.ts.txt, not committed as a test) ran the RCC CloudApiClient against an in-process cloud-api on sql.js AND PGlite, under TZ=America/Chicago, Pacific/Kiritimati (UTC+14), Pacific/Pago_Pago (UTC-11) and UTC, for 2027-01-01, 2027-12-31, 2027-03-14: create, start, list, snapshot, LiveHeader render, close (school_admin via planSessionClose) and reopen all returned exactly the date sent, matching ^\d{4}-\d{2}-\d{2}$. 4 TZ × 2 tests passed. Output: schooldate-probe-output.log.

## Risks (not fixed)
1. Runbook P2-092d prebuild list omits `@rideguard/ui`; anyone following it verbatim gets RCC tsc/build TS2307. Proposed fix (DevOps): add `-w @rideguard/ui` to the §1h and §5 commands.
2. RCC real-API suite runs only on sql.js, so a pg/PGlite schoolDate regression would not show there. Proposed fix (RCC, follow-up task): add a PGlite-driver schoolDate case (as in the probe) to the RCC real-API suite.
