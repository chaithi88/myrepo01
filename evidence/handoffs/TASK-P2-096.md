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
