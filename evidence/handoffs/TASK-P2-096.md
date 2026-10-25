# TASK-P2-096 — RCC completion verify (RG RCC)

- Branch: `task/P2-096-rcc-completion-verify` (from main `1fe6030`), local only, **not pushed**.
- Authorization: Chandra, Oct 25 2026 2:15 PM CT (relayed by RG Coordinator). Local synthetic data only.
- Scope: `apps/rcc` only. **No server change, no role widening.**
- Logs: `evidence/test-runs/2026-10-25-p2-096-rcc-completion-verify/`

## Status / ETA
**DONE for the six areas, verified locally.** PRD-009.2 is **UI-ready, blocked on Backend P2-094**: when it lands, add a real-API test (~0.5 day).
School date / Open-start session: **B1 is now bound to the frozen 1dd6c52 contract** (`MeResponse.memberships[].timezone`; see the follow-up section). It is UI-ready. A real-API timezone test is **pending until Backend P2-094b** populates the field (~0.5 day after it lands).

## Results
| Check | Baseline 1fe6030 | P2-096 tip |
|---|---|---|
| tsc (`npm run typecheck`) | 0 errors | 0 errors (`typecheck.log`) |
| RCC build (`npm run build`) | — | green (`build.log`) |
| Full vitest | 24 files / 219 | **27 files / 243 pass** (`vitest-full.log`) |
| Real-API (`vitest run realapi`) | 40 | **50 pass**: p2044 12, p2048c 10, p2048h 11, p2070b 7, **p2096 10** (`vitest-realapi.log`) |

New tests:
- `src/lib/p2096CompletionVerify.test.tsx`: 9 tests
- `src/lib/p2096RemainingStudents.test.tsx`: 5 tests
- `realapi/p2096.realapi.test.ts`: 10 tests

The real-API harness uses an in-process cloud-api (`openCloudDb` in memory, synthetic seed) on an OS-assigned port on 127.0.0.1. Ports 4000 and 5173 and the demo were not touched.

## The six areas
1. **Guardian Enhanced pickup with no delegation** (p2096 realapi, "area 1"):
   - Before a release is committed, the handoff is refused with 403 AUTHORIZATION_INVALID. The RCC now shows this as a refusal, not a whole-screen denial (D1).
   - The reserve and commit steps are done by the test only (P2-088 party-neutral routes) with `partyType: guardian` and `delegationId: null`. The RCC never reserves or commits.
   - The handoff body has only `{expectedVersion, visitId}`.
   - The outcome labels match across the handoff response, the snapshot, VisitCard and BatchCard. Only the Standard/Enhanced labels appear, and LiveHeader shows "Enhanced Security Mode".
   - Delegations are unchanged after the physical handoff. The copy is party-neutral (D2).
   - No guardian-arrival UI was added. The guardian visit_party row is inserted directly by the test.
2. **Session close/reopen, school_admin only**:
   - p2096 covers VERSION_REQUIRED (409), reopen with a blank reason (422 REASON_REQUIRED), STALE_VERSION (409), and the role planner (non-admin gets no close/reopen).
   - The 500-character acknowledgement passing and 501 being blocked/422 are covered by p2070b (7/7 pass).
3. **Secondary review** (p2096 "area 3"):
   - A named reviewer renders as "named", never as approval.
   - SELF_APPROVAL_FORBIDDEN is shown for self-approval.
   - Approval by a different eligible person (school_admin) works.
   - Invalidation after a change is shown.
4. **Exception ownership**: covered by the existing p2048c (10) and p2048h (11), all passing. These cover eligible owners, assign/reassign with a reason, and the error codes. Screens never send exception resolve (guardrail test).
5. **rcc_operator Hold is read-only**:
   - The hold detail (reason, responsible staff, or "not recorded on the server"/"none named") is rendered with no mutate controls for the hold record (D3).
   - Rendering makes zero fetch calls (p2096 "area 5").
6. **Stale and disconnected data**:
   - Freshness labels are shown.
   - Offline is tested by pointing at a closed second app port: it is classified as `offline` and high-impact actions are disabled.
   - Stale data: another staff member changes the row, and the RCC's write with its old version gets 409 STALE_VERSION. This is classified `conflict` and the row is unchanged.
   - High-impact actions are gated on stale, offline or denied (`liveHighImpactDisabled`), and the callbacks themselves are guarded too (D4).

Guardrail test (p2096):
- no exception resolve
- no guardian-only routes
- nothing sent to 4000 or 5173

## Defects fixed (apps/rcc only)
- **D1** 403 AUTHORIZATION_INVALID and DRIVER_VERIFICATION_REQUIRED (business refusals) made the whole Live screen "denied". Fixed with `isBusinessRefusal` in serverCodes.ts and the new `lib/liveErrorClass.ts`. Plain copy was added for both codes.
- **D2** The Enhanced visit copy said "Delegation:", which assumed a delegate. It is now party-neutral (guardian or delegate).
- **D3** The hold reason and responsible staff were not shown. Added `lib/holdVisibility.ts`, used in VisitCard and BatchCard.
- **D4** Live callbacks (queue synthetic visit, demo stale conflict) were not guarded against stale/offline/denied. Added guards and a shared `liveHighImpactDisabled`.
- **D5** `useLiveWorkspace` hard-coded America/Chicago for the school date. Fixes:
  - Replaced with `lib/schoolDate.ts`, which uses the server school timezone only.
  - If none is present, `SchoolDateNotice` shows SCHOOL_TIMEZONE_UNKNOWN or SCHOOL_TIMEZONE_INVALID.
  - Open/start session is disabled and no request is sent. There is no Chicago or browser-timezone fallback.
  - Unit tests: LA at 2026-10-26T05:30Z gives 2026-10-25 (Chicago would give 10-26); Honolulu at 09:30Z gives 10-25; a missing or invalid timezone shows the unavailable state.
- **D6 / PRD-009.2** The close panel now lists who remains (school_admin only):
  - Built from the frozen contract `DispositionIncompleteError` at `3e45faa` (read with `git show` only; that branch was not checked out or merged).
  - Reads `CloudApiError.details` with a closed-shape check and keeps the server's order. It shows a count and checks count == length.
  - States are shown in plain words; an unknown state is shown raw as "Unrecognized state (x)".
  - If details is absent or malformed, the existing generic message shows. The message string is never parsed.
  - Unit tests: server order, count, absent details, unknown state, admin-only.

## Backend findings (no server change made)
- **B1 — No school timezone on /v1/me or the Session DTO (1fe6030).** *Update: resolved on the RCC side by binding to the 1dd6c52 contract (Coordinator option (a)); see the follow-up section. The impact below now applies only to servers that do not send the field, which today means every server until Backend P2-094b lands.*
  - The `school.timezone` column exists but is exposed only on pickup-plan responses. The RCC did not use those (outside the brief) and did not invent a field.
  - Request: a documented timezone field on the /v1/me membership or on the session.
  - Impact until then: RCC **Open/start session is disabled**, with an explicit "unavailable" notice. Loading an existing active session still works, because the session is picked from the server.
  - `schoolTimezoneFromServer()` in `src/lib/schoolDate.ts` is the single place to wire it up. There is no real-API test because the seed or DTO has no such field.
- **B2 — PRD-009.2 / P2-094 not built.**
  - On 1fe6030, `sessionService.ts:428-433` stops at the first non-terminal dismissal. It returns 409 DISPOSITION_INCOMPLETE with only `{code, message, requestId}`, and no `details`.
  - The RCC is UI-ready for `DispositionIncompleteError` (3e45faa).
  - The p2096 real-API test currently asserts that `details` is undefined and the generic message shows. Replace it with a real-API remaining-students test when P2-094 lands.
- **B3 (observation)** `POST /v1/dismissals/:id/ack|ready` require CLASSROOM_STAGING_ROLES, so userOakRcc (rcc_operator + pickup_staff) gets 403 when marking ready. The RCC's own staging calls are therefore role-refused by design. This was not worked around, and no roles were widened.

## Open questions (no change made)
- "Retain (not collected)" and Hold student/batch remain available to rcc_operator, because the server permits rcc_operator to hold/retain (DISMISSAL_HOLD_RETAIN). Removing them would be a policy change, so this needs a product decision.
- The fixed `REOPEN_REASONS` list is from P2-044. It may conflict with "no fixed reason lists". It was not changed and needs a product decision.

## Which PRD-009.2 case applied
At first, the 409 had no list (case: no details on 1fe6030), so the generic message was kept. After the contract was frozen at 3e45faa, the rendering was built against that contract. It is blocked on the Backend P2-094 implementation.

## Confirmations
- No push.
- Ports 4000 and 5173 and the running demo were untouched.
- userOakRcc roles are unchanged (no exception_operator).
- No role switcher; resolve permissions are unchanged; no resolve from screens.
- No guardian-only routes, no guardian-arrival UI, no QR bypass, no pickup-bay UI.
- No custody narrative, evidence registry or re-link action.
- RG-016 and SEC-004 remain open.
- No server code changed. Synthetic data only.

## Follow-up (Oct 25 2026, ~2:50 PM CT): B1 bound to the 1dd6c52 contract
Coordinator chose option (a). The Architect froze `MeResponse.memberships[].timezone` at `1dd6c52` on `task/P2-097c-me-timezone`. It was read with `git show` only; the branch was not checked out or merged.

The field is an optional, nullable IANA string with minLength 1, used for display only.

### RCC changes (apps/rcc only)
- `src/api/types.ts`: `MeResponse.memberships[]` gains `timezone?: string | null`, matching the frozen schema.
- `src/lib/schoolDate.ts`:
  - `schoolTimezoneFromServer(me, selectedSchoolId)` returns the raw `timezone` of the membership whose `schoolId` matches the X-School-Id in use (`client.schoolId`).
  - It never borrows another membership's zone. It returns null when there is no /me, no matching membership, or the field is absent or null.
  - Validity is checked by `resolveSchoolDate` using `Intl.DateTimeFormat` in a try/catch.
  - The new `canOpenSession({offline, screenState, schoolDate})` is the single gate for the button.
- `src/hooks/useLiveWorkspace.ts`:
  - Binds to `client.schoolId`.
  - `createSession` now uses `client.schoolId`, the same school whose timezone gave the date. It previously used `OAKRIDGE.schoolId`, which is the same value by default.
- `src/App.tsx`: Open/start session is `disabled={!canOpenSession(...)}`. It is enabled again when the timezone is valid, and still disabled when offline or loading.
- Absent, null, empty or invalid timezone shows the explicit unavailable notice (SCHOOL_TIMEZONE_UNKNOWN or SCHOOL_TIMEZONE_INVALID) and keeps the button disabled. There is no Chicago or device fallback.

### Tests
`src/lib/p2096CompletionVerify.test.tsx` now has 11 tests. The old "no field on 1fe6030" test was replaced by three:
- **Membership selection by school id:** the matching membership is picked; another school's zone is never borrowed; no match or no /me gives null; the hook binds to `client.schoolId`.
- **Non-Chicago near a date boundary:** Honolulu at 2026-10-26T09:30Z gives 2026-10-25, and LA at 05:30Z gives 2026-10-25, while Chicago would give 10-26. Open session is enabled, and still gated on offline and loading.
- **Unavailable cases:** missing, null, empty, invalid IANA and garbage values all show the unavailable notice with the open session disabled. The rendered notice never contains Chicago, and the hook has no Chicago or `resolvedOptions().timeZone` path.

**Real-API timezone test: PENDING until Backend P2-094b** populates `memberships[].timezone`. None was added. The existing real-API suites run against a server without the field. They call the API client directly and do not depend on the hook's open-session gate, so they are unaffected. In the UI, such a server correctly shows "time zone unavailable".

### Results
Logs are `b1-timezone-*.log` in the same test-runs folder.

| Check | Result |
|---|---|
| tsc | 0 errors |
| RCC build | green |
| Full vitest | 27 files / **245 pass** |
| Real-API | **50 pass**: p2044 12, p2048c 10, p2048h 11, p2070b 7, p2096 10 |

The same rules held: no server change, no role widening, no push, and ports 4000/5173 and the demo were untouched.

## Follow-up (Oct 25 2026, ~3:00 PM CT): pending real-API tests and runner script
These are for the ~6:15 PM CT integration. The contracts were read with `git show` only (1dd6c52 and 3e45faa); no branch was checked out or merged in this worktree.

### `apps/rcc/realapi/p2096pending.realapi.test.ts`
The file uses an in-process cloud-api on 127.0.0.1 with port 0 and runs a capability probe at the top level before any test is registered.

- **(A) /me timezone (contract 1dd6c52; Backend P2-094b; force with `RCC_EXPECT_P2094B=1`).**
  - **Probe:** GET /v1/me as userOakRcc; the feature is present when the membership for X-School-Id has a `timezone` key.
  - **Test:**
    - the membership is matched by `client.schoolId`, and its roles are unchanged
    - `timezone` is a non-empty string that `Intl.DateTimeFormat` accepts
    - it equals the seeded `school.timezone` (`database/schema.sql:19`, seeded in `services/cloud-api/src/db/seed.ts:72`, currently `America/Chicago`), read from the DB rather than hard-coded
    - `resolveSchoolDate(schoolTimezoneFromServer(me, client.schoolId))` gives that zone's date, and `canOpenSession` is true
- **(B) PRD-009.2 (contract 3e45faa; Backend P2-094; force with `RCC_EXPECT_P2094=1`).**
  - **Probe:** a throwaway session with one `expected` dismissal; the feature is present when the close returns 409 DISPOSITION_INCOMPLETE with `details`.
  - **Setup:** as school_admin, a session with 5 non-terminal dismissals and 2 terminal ones (`absent`, `dismissed_other_method`), plus 2 other-school (Pine) rows on the same session id.
  - **Names:** a lowercase-first name and two students with the same name, to check the sort.
  - **Assertions:**
    - 409 DISPOSITION_INCOMPLETE
    - `details` keys are exactly `remainingCount` and `remainingStudents`, and count == length (≥2)
    - each entry has exactly `studentId`, `displayName`, `dismissalId` and `state`, and every state is non-terminal
    - the list equals the DB truth for this session and school, sorted by displayName case-insensitively and then studentId
    - no Pine or terminal students appear
    - the message contains no names or ids
    - `SessionClosePanel` (school_admin) renders every displayName in order, with the count
- **Pending reporting:** without the feature and without the flag, the run prints `[p2096pending] PENDING Backend P2-094b: …` and `PENDING Backend P2-094: …`, and registers an `it.todo` with the same text. Vitest counts these as todo or skipped, never passed. With a flag set, the test runs and fails hard.
- `realapi/p2096.realapi.test.ts` (the PRD-009.2 case) is now forward-compatible. It expects the generic message when `details` is absent, and the list when P2-094 sends it. Before, it asserted `details` was undefined and would have failed after integration.

### Probe on the current server (this branch's cloud-api, 1fe6030 base)
```
[p2096pending] probe port=<os-assigned> P2-094b(me.timezone)=absent P2-094(disposition details)=absent (probe close: 409 DISPOSITION_INCOMPLETE)
[p2096pending] PENDING Backend P2-094b: GET /v1/me memberships[].timezone (contract 1dd6c52) not sent by this server; set RCC_EXPECT_P2094B=1 to force
[p2096pending] PENDING Backend P2-094: 409 DISPOSITION_INCOMPLETE details (DispositionIncompleteError, contract 3e45faa) not sent by this server; set RCC_EXPECT_P2094=1 to force
Tests  2 skipped | 2 todo (4)
```
Run with the flags forced on the current server, both tests fail, and only because the feature is missing:
- (A): `memberships[].timezone must be a string (P2-094b): expected 'undefined'`
- (B): `details (Backend P2-094): expected undefined to be defined`

No other failure was seen (`pending-forced-current-server.log`).

### `apps/rcc/scripts/run-pending-realapi.sh <backend-sha> [rcc-ref]`
1. `git worktree add --detach /tmp/rcc-pending-XXXX <backend-sha>`, then `git merge --no-ff <rcc-ref>` into that detached HEAD. The default rcc-ref is this branch. No branch is created or moved, and main and the backend branch are untouched. A merge conflict stops the run with exit 3, and the conflicting files are logged.
2. `npm ci`, then build domain, api-client, device-adapters and ui.
3. Runs `RCC_EXPECT_P2094B=1 RCC_EXPECT_P2094=1 vitest run realapi/p2096pending.realapi.test.ts`. With `RUN_ALL_REALAPI=1`, it also runs the whole realapi folder.
4. Writes logs to this folder as `pending-realapi-<sha7>-{summary,worktree,npm-ci,build,vitest[,vitest-realapi-all]}.log`, and removes the temp worktree unless `KEEP_WORKTREE=1`. The exit code is the vitest exit code.

The script opens no ports; the tests use port 0, so ports 4000 and 5173 are never used. A run takes about **50 s** end to end: about 40 s for install and build, then about 10 s for the tests.

Runs done today:
- **`0c4d1d9`** (task/P2-094-delegate-pass-tz tip, which has `remainingStudentsFor`), with `RUN_ALL_REALAPI=1`, took 51.8 s:
  - **(B) PASSED against the real Backend P2-094 implementation.**
  - (A) failed: the timezone is absent, because P2-094b is not on that tip.
  - All existing real-API tests pass on that tip: p2044 12, p2048c 10, p2048h 11, p2070b 7, p2096 10.
- **`1fe6030`** took 49.2 s: both tests fail hard on the missing features, as expected.
- `eb15169` (task/P2-094b-me-timezone tip) was not run separately. It currently has only the contract merge and no server change in `register.ts`, so (A) would fail the same way until Backend P2-094b lands.

### Results (this worktree)
Logs are `pending-*.log`.

| Check | Result |
|---|---|
| tsc | 0 errors |
| RCC build | green |
| Full vitest | 28 files (27 passed, 1 pending) / **245 passed, 2 skipped, 2 todo (249)** |
| Real-API | 6 files / **50 passed, 2 skipped, 2 todo (54)**: p2044 12, p2048c 10, p2048h 11, p2070b 7, p2096 10, p2096pending 0 passed (2 pending) |

The status line is unchanged: (B) is verified against the P2-094 tip, and (A) is pending until Backend P2-094b lands. To check at integration, run `apps/rcc/scripts/run-pending-realapi.sh <integrated-tip>`.

## Rebase onto main f720621 (Oct 25 2026, ~3:17 PM CT): Backend P2-094b on main
- **Branch:** `task/P2-096r-rcc-completion-verify`, created from main `f720621` (which includes `bccfb23`, the Backend P2-094b merge), in worktree `/workspace/rideguard-wt-rcc-p2096r`.
- **Commits:** `1fe6030..f320c27` were cherry-picked (4 commits), now `520d416`, `b1ae85e`, `8b73d28` and `aaa9179`. **There were no conflicts.**
- The original branch `task/P2-096-rcc-completion-verify` is untouched at `f320c27`.
- No push, and no change to server code or roles.

### Results on the rebased tree
Logs use the prefix `rebase-f720621-`.

| Check | Result |
|---|---|
| npm ci and package builds (domain, api-client, device-adapters, ui) | ok |
| tsc | 0 errors |
| RCC build | green |
| Full vitest | 28 files / **246 passed, 1 skipped, 1 todo (248)** |
| Real-API | 6 files / **51 passed, 1 skipped, 1 todo (53)**: p2044 12, p2048c 10, p2048h 11, p2070b 7, p2096 10, p2096pending 1 passed + 1 pending |

- **(A) /me timezone (P2-094b): PASSES**, both with `RCC_EXPECT_P2094B=1` (`rebase-f720621-pending-A-forced.log`) and without the flag, because the probe now finds the field.
  - The membership for X-School-Id gives `timezone: "America/Chicago"`, which equals the seeded `school.timezone`.
  - `resolveSchoolDate` gives that zone's date, and `canOpenSession` is true.
- **(B) PRD-009.2 (P2-094): PENDING** without the flag, as expected. The run prints `PENDING Backend P2-094: …`, because P2-094 is not on main yet. It passed earlier against the P2-094 tip `0c4d1d9`.
- **UI open session:** `rebase-f720621-ui-open-session-check.log` comes from a temporary check that was deleted after the run and not committed.
  - It fed the real f720621 /v1/me into the same helpers App.tsx uses for the button: `schoolTimezoneFromServer`, then `resolveSchoolDate`, then `canOpenSession`.
  - Result: `timezone=America/Chicago`, `schoolDate=2026-10-25`, `openSessionEnabled=true`.
  - **Open/start session is enabled again with a valid zone.** B1 is closed on main.
- **Status:** B1 is done on main. PRD-009.2 is UI-ready and verified against the P2-094 tip, and is waiting for P2-094 to merge. After that merge, re-run `apps/rcc/scripts/run-pending-realapi.sh <main-tip>`.

## Verified on main 51f7956 (Oct 25 2026, ~3:25 PM CT): Backend P2-094 merged. PRD-009.2 is VERIFIED on main
- `git merge-base --is-ancestor 65f6c09 51f7956` returned exit 0, so **51f7956 already contains P2-096r (65f6c09)**. This evidence-only commit is on the new branch `task/P2-096e-rcc-evidence`, created from `51f7956`, in worktree `/workspace/rideguard-wt-rcc-p2096e`.
- Command, run from `/workspace/rideguard-wt-rcc-p2096r`:
  ```
  RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1 apps/rcc/scripts/run-pending-realapi.sh 51f7956 task/P2-096r-rcc-completion-verify
  ```
  - The merge step reported "Already up to date", so the tested tree is exactly `51f7956`.
  - It took 24.0 s wall time: 18 s for install and build, then the tests. The temp worktree was removed.
  - Ports were OS-assigned (the probe used 36183); 4000 and 5173 were not used.
- Probe: `P2-094b(me.timezone)=present FORCED P2-094(disposition details)=present FORCED (probe close: 409 DISPOSITION_INCOMPLETE)`.
- **(A) /me timezone (P2-094b): PASSED.**
- **(B) PRD-009.2 remaining students (P2-094): PASSED on main.** The test checked:
  - closed `details` with count == length
  - the complete list, sorted by displayName case-insensitively and then studentId
  - school-scoped results with non-terminal states only, and exactly the 4 agreed fields per entry
  - a generic message
  - the RCC close panel names every student
- **Full real-API suite with both flags forced: 6 files / 52 passed, 0 failed, 0 skipped, 0 todo.** By file: p2044 12, p2048c 10, p2048h 11, p2070b 7, p2096 10, p2096pending 2.
- There was no code change, and no server or role change. No push.
- Logs are the `main-51f7956-*.log` files: ancestry, summary, worktree, npm-ci, build, vitest (the two tests), and vitest-realapi-all.
- **Status:** P2-096 is complete on main. B1 (timezone) and PRD-009.2 are both verified on main with real-API tests. RG-016 and SEC-004 remain open; this task does not change their status.
