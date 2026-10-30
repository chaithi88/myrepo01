# P2-108i: independent QA recheck of RCC P2-118r2 (7ba4bf7d) on local main 25eea934

- Branch `task/P2-108i-rcc` from 25eea934 in /workspace/rideguard-wt-qa-p2108q. Local commits only; no push or merge.
- AUTH_MODE=signed-synthetic. Throwaway TCP PostgreSQL 18.4 on 127.0.0.1:55595 (root /tmp/rg-qa-p2108i-pg-main, user rg_qa_p2108i). Fresh migrated DB per run via migrate.mjs. Fail loud, no sql.js fallback. RG_QA_PG_* unset in the parent shell.
- QA ports: API 4185, RCC vite 5185, PG 55595. Demo untouched (see demo-pids-*.txt).
- Times are America/Chicago (CDT), 2026-10-30, 17:55–18:10.

## Git verification (setup/git-verify.txt)
- 48adb790 (the P2-108h merge) is an ancestor of 25eea934, and so is 7ba4bf7d.
- The product delta 48adb790..25eea934 is apps/rcc only (6 files):
  - realapi/p2118r2.realapi.test.ts
  - src/api/oakridge.ts
  - src/components/BatchCard.tsx
  - src/hooks/useLiveWorkspace.ts
  - src/lib/p2118r2Followup.test.tsx
  - src/lib/serverCodes.ts
- The rest of the delta is docs/delivery, evidence/handoffs and evidence/status (non-product).
- The tests/acceptance/p2-108h files on main are identical to the P2-108h QA versions.
- Setup: package-lock.json is unchanged. `npm ci` was run anyway (`npm ls` reported ELSPROBLEMS for the lock-pinned typescript@7.0.2 under services/cloud-api; this is pre-existing and not a QA issue). Builds rc=0: domain, api-client, device-adapters, ui, cloud-api.

## Oracles (from the spec and rulings, not the implementation)

| Id | Oracle | Source |
|---|---|---|
| F1 | After a confirm-physical 409 ALREADY_CONSUMED, Advance is disabled on the affected release_authorized row. A click sends no further POST. Hold stays enabled and works. | Coordinator ruling (QA P2-108h F1 = DEFECT) |
| F2 | After a network abort on handoff and on confirm-physical, Last action ends `→ failed`, never `→ pending`. | Coordinator ("F2 being fixed"); spec 07 pending/committed/failed |
| F3 | The disabled Advance tooltip gives the refusal reason. | RCC handoff claims DONE; spec 07 "disabled controls explain" |
| F4 | Riley's row shows a display name, not the id prefix. | RCC handoff claims DONE |
| O1–O7 | Unchanged from P2-108h (copy, one POST, no write, banner, reload or date switch clears, other dates unaffected, other codes keep their copy). | P2-108h SUMMARY |

## Results

| Item | Status | Result | Evidence |
|---|---|---|---|
| 1 Browser recheck, all phases P0–P6 | **passed** | 43 passed / 0 failed / 0 skipped / 0 not-run. All 36 original ids passed; 7 added `I-` ids passed. | item1-browser/run-main-25eea934.txt, results-main-25eea934.json, screenshots/ |
| 1 P4 (F1) | **passed** | Advance disabled. Forced click sent 0 POST and wrote nothing. Hold enabled before and after, and Hold → 200 `held`. | same |
| 2 F2 handoff abort | **passed** | `Last action: student handoff path → failed (Network error (Failed to fetch): no answer from the server, so this action was not confirmed. Refresh when the connection is back to see the current state.)` | same, I-F2-handoff-abort |
| 2 F2 confirm-physical abort (new P6) | **passed** | One aborted POST confirm-physical-handoff, then the same `→ failed (Network error …)`. | same, I-F2-confirm-abort, screenshots/main-25eea934-P6-confirm-abort.png |
| 3 F3 tooltip | **passed** (fix claimed) | The disabled Advance title equals the block text on the handoff-refused row (P1) and the confirm-refused row (P4). | I-P1-adv-tooltip, I-P4-adv-tooltip |
| 3 F4 Riley label | **passed** (fix claimed) | `Riley Synthetic · v4` | I-P1-riley-label |
| 4 No collateral | **passed** | All 12 role×workspace dumps identical to d30e6713 (school_admin, rcc_operator, classroom_staff, pickup_staff × live/exceptions/admin). Unaffected rows on the same date stay enabled, and so do other dates, after reload, and after a date switch (P1-unaffected, P2-*, P3-*, P4-unaffected). The post-refusal Live dump differs from d30 only on the affected Riley Advance (disabled + reason tooltip) and the F4 row label. | item4-roles-d30/roles-compare.txt |
| 5 RCC unit (default vitest) | **passed** | 34 files, 305/0/0/0 (baseline 285; +16 p2118r2Followup.test.tsx, +4 realapi/p2118r2). Typecheck rc=0. | item5-rcc-suites/unit-vitest-default.txt, delta.txt, typecheck.txt |
| 5 realapi sql.js | **passed** | 9 files, 67/0/0/0 (63 + 4 p2118r2) | item5-rcc-suites/realapi-sqljs.txt |
| 5 realapi TCP pg | **passed** | 9 files, 67/0/0/0. Fresh DB per file on 55595 with pg row proof; all dropped. | item5-rcc-suites/realapi-pg-summary.txt |
| 6 Canonical acceptance pg | **passed** | 121/0/0/0 (11 files; p2-080 excluded as before). The NF-18 journey on pg was also run: 8/0. | item6-sanity/ |
| 7 Negative control: RCC 48adb790, same API 25eea934 | **passed** (the control failed as expected) | 36 passed / 7 failed. The 7 failures are exactly: P4-adv-disabled, P4-no-further-post (enabled → 1 POST → 409), I-P1-adv-tooltip, I-P4-adv-tooltip, I-P1-riley-label (`44444444 · v4`), I-F2-handoff-abort (`→ pending`), I-F2-confirm-abort (`→ pending`). | item7-negative-control/ |
| d30e6713 reference run | info | 26/17. This is the pre-P2-118r baseline used for the role dumps; the failures are the expected pre-fix behaviour. | item4-roles-d30/ |

Totals for 25eea934: 43 passed browser assertions, 305 unit, 67 + 67 realapi, 121 acceptance pg, 8 NF-18. Failed 0, skipped 0, not-run 0.

## Test changes (QA-owned, tests/ only)
- tests/acceptance/p2-108h/rcc-already-consumed.browser.ts:
  - **P4-retry-same-409 is replaced by P4-no-further-post.** The old assertion accepted the enabled state: it clicked when Advance was enabled and recorded not-run when it was disabled. The ruling makes disabled the oracle, so the new id forces a click and expects 0 POST and no write. The original count stays at 36.
  - P4-adv-disabled already required `disabled` and is unchanged apart from its oracle label.
  - 7 `I-` assertions were added, plus phase P6 (D5, real API handoff → release_authorized, with an abort route on confirm-physical-handoff).
  - A post-refusal Live dump was added (live-after-refusal-*.json).
- tests/acceptance/p2-108i/rcc-realapi-pg.sh and run-item6.sh are copies of the p2-108h scripts with the 108i port, user, DB prefix and paths.

## Failures
None. No owner or repro needed.

## Observations (not failures)
- OBS-1: the tooltip, block text and banner all repeat the server message: `…on this school date. (This student already has a release on this school date)`. This was already the case in P2-108h. Owner: RCC, optional copy polish.
- OBS-2: Last action for a confirm-physical abort is labelled `student handoff path` (the chain label), not confirm-physical. It is correct as `failed`. Owner: RCC, optional.
- OBS-3: after a network abort the screen goes Offline and all high-impact buttons are disabled until Refresh or reload. This is pre-existing and unchanged (it is the same on 48adb790 and d30e6713).

## Housekeeping
- Churn reverted (churn-revert.txt): 2026-10-09 p2-045/p2-054 jsonl; next-env.d.ts was not touched.
- No leftover rg_qa DBs (leftover-dbs.txt).
- PG-password scan with positive control, teardown and demo PIDs after: see teardown/.
