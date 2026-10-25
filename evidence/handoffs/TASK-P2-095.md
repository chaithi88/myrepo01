# TASK-P2-095 — Parent / delegate pass school-timezone + guardian pickup outcome (RG Parent)

- **Date:** 2026-10-25 CT
- **Branch:** `task/P2-095-parent-school-tz` (local only, **not pushed**, no CloudAgent)
- **Worktree:** `/workspace/rideguard-wt-parent-p2095`
- **Base history:** `1fe6030` → `eb15169` (Architect P2-097 Part 5 contract) → **`f720621`** (main; includes Backend P2-094b `bccfb23`, `/v1/me memberships[].timezone`). Both rebases clean, no conflicts.
- **Final base SHA:** `f720621`
- **Tip:** the handoff-update commit on top of `b83e925` (code tip `ee9267c`); SHA reported in the final report.
- **Scope:** `apps/parent-web`, `apps/delegate-web`, `apps/parent-mobile` only. No cloud-api, seed, contract or Architect-branch edits. Synthetic data only. Demo on :3003 / :4000 not touched.

## Commits (on f720621; SHAs after the second rebase)
| SHA | Summary |
|---|---|
| `2ba6ad8` | School-tz times on the delegate pass and parent-web; consume `DelegatePassSnapshot.timezone`; no device-time fallback; null invalid-token fields handled |
| `1382591` | P2-095(3) consistent outcome after guardian Enhanced pickup (`partyType` guardian) |
| `af5290b` | `/v1/me` timezone from server only (removed hard-coded `America/Chicago`) |
| `ea2bc0f` | School date defaults to today in the school time zone (removed fixed `2026-09-17`), injectable clock; parent-web + parent-mobile |
| `8ee09fd` | `/v1/me` bound to the **selected membership's** `timezone` |
| `ee9267c` | Contract-fixture tests against main's `packages/contracts/fixtures` (eb15169) |
| `b83e925` | Handoff + evidence (eb15169 base) |
| `a87adfd` | f720621 re-check evidence files |
| (this) | Handoff update: rebase onto f720621 + P2-094b live re-check |

## Re-check on f720621 (P2-094b on main) — 2026-10-25 ~3:15–3:20 PM CT
Throwaway cloud-api built from this worktree at base `f720621`, **sql.js in-memory, synthetic seed** (`throwaway-api.mts`): `:4195` seed school zone, `:4196` same seed with the Oakridge (synthetic) school row set to `Pacific/Kiritimati` (UTC+14). parent-web `next dev --webpack -p 3195` pointed at each in turn; headless Chrome (`live-f720621.mjs`). Demo :3003/:4000 untouched.

| Check | :4195 (seed, America/Chicago), device Asia/Tokyo | :4196 (Pacific/Kiritimati), device America/Chicago |
|---|---|---|
| `GET /v1/me` membership `timezone` | `America/Chicago` | `Pacific/Kiritimati` |
| Today request (date from the `/v1/me` zone) | `/v1/parent/today?schoolDate=2026-10-25` | `/v1/parent/today?schoolDate=2026-10-26` |
| Header | `Sun, Oct 25, 2026 · America/Chicago` | `Mon, Oct 26, 2026 · Pacific/Kiritimati` |
| Date input | `2026-10-25` | `2026-10-26` |
| "Time zone unavailable" shown | no | no |
| Pickup plan tab +10 s | 1 pickup-plans + 1 change-requests = **2 GETs** | **2 GETs** |
| Total API hits | me 1, today 1, plans 1, change-requests 1 | same |

- The Today request now carries `?schoolDate=` computed client-side from the `/v1/me` membership zone (before P2-094b it was sent without a date and confirmed from the Today `timezone`). Device zone has no effect: Tokyo (already Oct 26) still gives Oct 25 for Chicago, and a Chicago device gives Oct 26 for the Kiritimati school.
- The Kiritimati Today is an empty day because the synthetic seed rows are keyed to the Chicago date. That is expected.
- **Delegate pass** (P2-094 not on main), `pass-live.mts` → `live-delegate-pass-f720621.json`, device TZ Asia/Tokyo: raw snapshot has **no `timezone` key**. `synth-claim-jordan` → window "**Time zone unavailable**", day "Sun, Oct 25, 2026". Invalid token → server still sends `""` dates, which render "—" with outcome `invalid`. As expected.
- Evidence: `live-me-f720621.json`, `live-f720621-chicago.json`, `live-f720621-kiritimati.json`, `live-delegate-pass-f720621.json`, scripts `throwaway-api.mts`, `live-f720621.mjs`, `pass-live.mts`.

## Item 1 — delegate pass + parent times in the school timezone
- `apps/{parent-web,delegate-web}/src/lib/dateDisplay.ts` (delegate copy is a synced copy): `formatSchoolDateTime` / `formatSchoolTime` / `formatSchoolWindow` take the school IANA zone; missing/invalid zone → **"Time zone unavailable"**; bad instant → "—". `formatSchoolDay` → "—" for null/empty/malformed. **Both copies confirmed: no device-time fallback** (test asserts exactly 3 `return TIME_ZONE_UNAVAILABLE;`, no `safeZone`/`toLocale*`, copies in sync). P2-069 device fallback removed.
- delegate-web: new `lib/passTimes.ts`; `DelegatePassView` shows `day · window` in the pass's `timezone`, `pass-tz-unavailable` hint, expiry label from server `presentation.expiresAt` (display only — **validity/expiry never computed on device**). Server `windowLabel` is not displayed.
- Invalid-token snapshot: `schoolDate` / `windowStart` / `windowEnd` may be `null` (contract amendment `9b2f228`) → not formatted ("—"); `""` (current server) is mapped to `null` too.
- parent-web `PickupPlanPanel`: fallback banner replaced by `plan-tz-unavailable` hint; `ParentHeader` shows the zone or "Time zone unavailable".
- **Types:** `DelegatePassSnapshot.timezone` and `MeResponse.memberships[].timezone` are now **on main (`eb15169`)**, but `@rideguard/contracts` ships OpenAPI + JSON fixtures only (no TS types). The Parent-side TS interfaces are therefore mirrors of the main OpenAPI schema (comments cite it) and are **pinned by `test/contractFixtures.test.ts` in both apps against main's fixtures** (`me.with-timezone`, `me.null-timezone`, `me.legacy-no-timezone`, `me.empty-timezone.invalid`, `delegate-pass-snapshot.with-timezone`, `.school-unknown.null-timezone`, `.legacy-no-timezone`, `.empty-timezone.invalid`, `.invalid-token.null-dates`). Nothing is taken from the Architect branch.

### `/v1/me` timezone (additions f + clarification + contract landing)
- Before (`1fe6030` `cloudClient.ts` ~148): `timezone: 'America/Chicago'` hard-coded.
- Now `mapMeResponse(me, selectedSchoolId)`: each school's `timezone` = that membership's `timezone` if a valid IANA zone, else `null` → UI shows "Time zone unavailable". Selected membership listed first. **No Chicago fallback, no device fallback.** Speculative `schoolTimezone` / `schools[]` fields dropped; type = `memberships[].timezone?: string | null` (+ `version?`).
- Tests: NY membership formats in NY (device TZ Asia/Tokyo); tz-less / null / "" / invalid membership → unavailable; source contains no `'America/Chicago'`.
- **Dependency (resolved):** server side **P2-094b is on main** (`bccfb23`, in `f720621`). On the eb15169 base, live `/v1/me` had no `timezone` (`live-me-eb15169.json`). On f720621 it returns the membership zone and drives the header and date (see the re-check table above). Today/list times use the Today/list response `timezone`.

## Parent default date (ADDITION — DevOps P2-092 "still 2026-09-17")
**Source found — Parent-owned** (lines on base `1fe6030`/main):
- `apps/parent-web/src/api/demoActors.ts:26` `seedSchoolDate: '2026-09-17'`
- `apps/parent-web/src/hooks/useTodayView.ts:36` `process.env.NEXT_PUBLIC_SCHOOL_DATE ?? SEED_IDS.seedSchoolDate` ← **the demo default** (the :3003 process has no `NEXT_PUBLIC_SCHOOL_DATE`, so it fell to the constant)
- `apps/parent-web/src/api/cloudClient.ts:150` and `:400` (same fallback), `syntheticAdapter.ts:129/130/276/388/433`, `.env.example:9`
- parent-mobile: `src/auth/demoActors.ts:10`, `src/api/client.ts:31,101`, `src/api/syntheticToday.ts:10`
- Not a sessionStore value (sessionStore stores actor/school only).

**Not from cloud-api:** `GET /v1/parent/today` without `schoolDate` already resolves today in `school.timezone` (`services/cloud-api/src/services/guardianService.ts:757-765`). FYI only (Backend-owned, not edited): `services/cloud-api/src/db/seed.ts:9-19` computes `SEED_SCHOOL_DATE` with a hard-coded `'America/Chicago'` zone (matches the seed school's zone at `seed.ts:73`; date-relative, not fixed).

**Fix:** no seeded / env / fixed default. `lib/schoolDate.ts` (`schoolDateInTimeZone`, `resolveSchoolDate`, injectable `Clock`) + `lib/todayLoad.ts`: guardian-picked date → today in the `/v1/me` membership zone → otherwise request Today **without** `schoolDate` (server decides in the school zone) and confirm with the response `timezone` (one corrective request only if the client clock disagrees). No zone anywhere → date `null`, "Time zone unavailable — school date not determined; pick a date" (`school-date-unavailable`), Pickup-plan/Delegations ask for a date. `useTodayView({ clock })`. `NEXT_PUBLIC_SCHOOL_DATE` / `EXPO_PUBLIC_SCHOOL_DATE` are no longer read. Synthetic mock "today" = its own synthetic school zone via the injected clock.
- Tests (fixed clock `2026-10-25T04:30Z`): Chicago → **2026-10-24**, New York → **2026-10-25**, LA → 10-24, Tokyo → 10-25; null/invalid zone → null with device TZ Tokyo; picked date wins; no `2026-09-17` literal in source; cloud getToday without a date omits `?schoolDate`; synthetic adapter follows the clock; parent-mobile equivalents.
- **Live** (throwaway API @ eb15169 tip, device zones Asia/Tokyo — already Oct 26 there — and Pacific/Honolulu): one `GET /v1/parent/today` (no query), date input `2026-10-25`, header "Sun, Oct 25, 2026 · America/Chicago" (`live-school-date-default.json`). Before the fix the header read "Thu, Sep 17, 2026" (`live-get-count.json`, 1fe6030 run).

## Item 2 — P2-068 / P2-069 re-verify
- Unit: existing `pickupPlanRequestLoop` (P2-068 `pickupPlanLoadGate`) and P2-069 tests pass on the rebased tip.
- **Live GET count** (headless Chrome, device TZ Asia/Tokyo, throwaway API :4195): Pickup plan tab open + 10 s → exactly **1 `GET /v1/pickup-plans` + 1 `GET …/change-requests` = 2 GETs** (`live-get-count.json` on 1fe6030; `live-get-count-rebased.json` on eb15169 tip — same).
- Observation: after one submit, totals 3 + 3 + 1 POST (bounded, not a loop). Likely the Today refresh recreates the api instance → new gate key → one extra pair. Not changed in this task.
- Change-request time rendered "Oct 25, 2026, 2:29 PM CDT" with device Tokyo (`live-submit-history.json`).

## Item 3 — guardian Enhanced pickup, no delegation
- Payload check: `GET /v1/parent/today` exposes only `dismissalState` + `broadStatus` per child — **no `partyType`** (D7: `partyType` only on staff reserve/commit). Guardian commit does not touch delegations.
- Parent: `lib/pickupOutcome.ts` — `pickupParty` = `delegate` only if a same-day delegation is `consumed`; handed over otherwise ⇒ `not-delegate`; an active same-day grant for a handed-over child shows "Not used — child already handed over without this pass" (no delegate/pass outcome). `mapBroad` lets `dismissalState` win when `broadStatus` is null; `emptyDay` excludes children with a dismissal state. Labels via `parentViewDismissalLabel` ("Handed over", RCC-consistent).
- Tests: `test/guardianPickupOutcome.test.ts` (6).
- **Live (in-process throwaway cloud-api, sql.js in-memory, synthetic seed; `guardian-pickup-live.{mts,json}`)**: guardian arrival → reserve (`partyType` guardian, `delegationId` null) → commit (no delegation) → handoff → confirm-physical-handoff. Parent view after confirm: `broadStatus` completed, label "Handed over", party `not-delegate`, delegation chips "Active" + note "Not used…"; delegation row unchanged (`active`, v1, no consumption). Raw Today has no party fields.
- Backend note (not Parent's to fix): `/v1/delegations` reports `parentStatus: "completed"` for an `active` grant in this run; Parent keys on `state`, not `parentStatus`.

## Tests / typecheck (tip on f720621)
| App | Tests | tsc |
|---|---|---|
| parent-web | **68/68** pass | OK |
| delegate-web | **47/47** pass | OK |
| parent-mobile | **20/20** pass | only the pre-existing `react-native` module-resolution errors (4, same as base; RN not installed in this environment) — no new errors |

## Rule history (recorded as instructed)
- (a) Coordinator: no device-time fallback; use the Today/list timezone; "Time zone unavailable" + tests.
- (b) Architect froze `DelegatePassSnapshot.timezone` at `4d01ad4` (doc said device fallback — **discrepancy**, Coordinator overrode it). Consume it; display only; server `expiresAt` decides.
- (c) "FINAL RULING" briefly reversed to a labelled device fallback; also: handle null invalid-token `schoolDate`/`windowStart`/`windowEnd`.
- (d) "FINAL rule, supersedes": no device time anywhere; "Time zone unavailable" on delegate pass and parent-web; P2-069 fallback removed; null handling kept. **This is what is implemented.**
- (e) Architect amended contract **`9b2f228`** (branch tip `ffa0f88`) matches (d); invalid-token fields may be null and are not formatted.
- (f) `/v1/me` timezone from server only, never Chicago; non-Chicago tests; both `dateDisplay.ts` copies confirmed without device fallback.
- (g) Parent date default: today in school tz, no fixed/seeded default, injectable clock.
- (h) `/v1/me` bound to the selected membership's optional `timezone`; contract landed on main **`eb15169`** → branch rebased; types cite main contract, pinned by fixture tests.
- (i) Backend P2-094b on main at **`f720621`** → rebased again (clean); live re-check above.

## Gaps / dependencies
- **P2-094 (delegate pass tz, server):** commits exist on `task/P2-094-delegate-pass-tz` (tip `ec48200`, reviewed read-only: emits `timezone` from `school.timezone`, null fields on invalid tokens, `windowLabel` in school zone) but **not on main**. Live pass on main shows "Time zone unavailable" (`live-delegate-pass.json`, 1fe6030 run; invalid token returned `""` → rendered "—"). A live re-run of the delegate pass against the P2-094 branch was started and **not completed** (interrupted); contract-fixture tests cover the P2-094 payload shapes.
- **P2-094b (`/v1/me` memberships[].timezone, server):** **on main** (`f720621`); verified live.
- Server `windowLabel` on main is still hard-coded CT — not displayed by delegate-web.
- No G1, Enhanced-complete or production-ready claim is made. No guardian-arrival/QR-bypass/pickup-bay UI, no real SMS.

## ETA
No Parent code work remaining. P2-094b is verified. Remaining: once **P2-094** (delegate-pass `timezone`) lands on main, rebase + live re-verify that the pass shows the school-zone window ≈ **20 min**.
