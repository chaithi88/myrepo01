# P2-035 PGlite flake triage + acceptance count reconciliation — RG QA, 2026-10-25

Worktree: `/workspace/rideguard-wt-qa-p2088pm`. Branch: `task/P2-088-postmerge-qa`. Base: main `1fe6030` (plus QA commit a428efc).
Ports: api 4285, teacher 3285, parent 3286, delegate 3287, RCC 5285. Data: `/tmp/p2035-triage`. No PG was needed.
Synthetic data only. No product code changed. No push.

## Verdict
**This is a harness/test issue (two separate test races), not a PGlite product bug.**
PGlite (and a heavily loaded box) only makes the races more likely to hit. Both races were reproduced
deterministically on PGlite **and** sqljs. The QA spec fix passed **3/3 on PGlite (9/9 tests)** and 1/1 on sqljs (3/3 tests).
One low-severity product UX note goes to the Teacher-web owner (see "Product note" below).

## Root cause 1: run 1, "rejects a revoked delegation", 180 s click timeout
- Evidence (Oct 16, `2026-10-16-p2-088-postmerge/logs/E-pglite-p2035.txt`): from the first attempt, the Revoke locator resolved to
  `<button disabled>` ("element is not enabled", 324 retries). The error-context and screenshot show the parent stale banner
  "Today's plan may be out of date … Soft-disabling plan-change submits until refresh". Revoke and Create are disabled, while Refresh list is enabled, so `busy` is false.
- Mechanism: `apps/parent-web/src/hooks/useTodayView.ts` sets `STALE_AFTER_MS = 45_000`. A 5 s interval flips the view to stale, and
  **nothing auto-refreshes it**. `consequentialActionsDisabled` (stale/offline/loading/denied) then disables Revoke and Create in
  DelegationPanel **by design**. The spec signs the parent in, then does the delegate and teacher setup in other pages. When that took more than 45 s
  (a slow teacher page on a loaded box), the Revoke click waited on a disabled button until the test timed out.
- Deterministic repro: `scripts/diag.spec.ts` D1 uses `page.clock`. Revoke is enabled, then after fastForward 50 s the banner shows `data-screen-state=stale` and Revoke is
  disabled. After another 60 s it is still disabled. After the toolbar Refresh the banner is gone and Revoke is enabled again. D1 passed on PGlite (×2) and sqljs.
- Classification: **test**. The UI behaves as designed: a high-impact action needs a fresh snapshot, and the test must press Refresh as the banner tells it to.

## Root cause 2: rerun, "journey … staff physical → parent/RCC", 15 s toBeVisible
- Evidence (`E-pglite-p2035-rerun.txt`, line 248): `delegationId: <created>` was not found, after `valid:true` and `consumed:false` had already passed.
  Screenshot `test-failed-2`: the teacher `#qr-token` contains **`synth-qr-opaque-jordan-2026-09-17`** (the Oak demo seed), not the minted `pres_…`.
- Mechanism: `apps/teacher-web/src/app/pickup/page.tsx` L100/L124/L336-341 sets `enhancedVisitId` to `''` at first. It is only set by
  `pickEnhancedVisitId(visits)` after the board snapshot and visits land (useLiveBoard). The panel is rendered with
  `key={`${actorSchoolId}:${enhancedVisitId}`}`, so the panel **remounts** when the visit resolves, and `useState(qrPrefill)`
  (EnhancedVerifierPanel L65) resets the token to the seed. Validate is `disabled` while `!visitId` (L285), so
  Playwright's click waits until the board lands. That is exactly the moment of the remount, so the click validates the **seed** token. The seed is a valid
  token for SEED_DELEGATION `cccc3333-…301`, which explains why `valid:true` passed but the delegationId did not match.
- Deterministic repro: D2 gates `/v1/sessions/*/snapshot`, `/v1/visits` and `/events`. It fills the minted token while
  "No Enhanced visit" is shown, confirms the field holds it and Validate is disabled, starts the click, then releases the board. The field becomes the seed, and the result
  shows SEED_DELEGATION with no created delegationId. That is the Oct 16 failure. Fixed order (wait for "Visit: …", fill, assert value, validate)
  gives the created delegationId. D2 passed on PGlite and sqljs.
  (A first version of D2 that only delayed the snapshot by 4 s did not hit the window, because the board landed before the fill. See `logs/E-diag-pglite.txt`. It was replaced by the gate.)
- Classification: **test race** (fill before the board is ready).

## Why it shows up on PGlite / Oct 16
Server-side PGlite latency is **not** high. With LOG_LEVEL=info the per-request responseTime was p50 1–6 ms, p95 17–124 ms,
max 154 ms, and no request took more than 1 s on any pass (`scripts/latency.py logs/stack/api-*.txt`). Both races depend on timing on the client and box side:
- page setup taking more than 45 s (race 1);
- the board landing after the fill (race 2).

Both get much more likely under box contention. The "missed a heartbeat" teacher banner appears in both Oct 16 screenshots, and today's box ran
at load average 50–120 on 8 CPUs. PGlite is in-process WASM, so it adds some event-loop pressure, but it is not the cause.

## Fix (QA path only): `tests/e2e/specs/p2-035-delegate-journey.spec.ts`
- `fillQrTokenWhenBoardReady`: wait for `Visit: <id>`, confirm the input is enabled, fill, then assert `toHaveValue(token)`.
- `validateQrToken`: assert the field still holds the operator token, then click Validate. This applies to every fill/validate in the verifier, staff,
  dup, revoked and expired flows.
- `refreshParentBeforeHighImpact`: in the revoked test, before Revoke, click toolbar Refresh, assert the screen-state banner is gone, then
  `expect(revokeBtn).toBeEnabled()` before clicking.
- No assertion was removed or loosened (0 removed `expect(` lines). Only waits and extra assertions were added. Tests are now at L238/L397/L459.

## Rerun results (fresh API + data dir per pass, Chrome headless, workers 1)
| Pass | Time (CDT) | Load avg 1m | journey | revoked | expired |
|---|---|---|---|---|---|
| fixed-pglite-1 | 14:59 | 52.2 | ✓ 13.4 s | ✓ 6.2 s | ✓ 18.9 s |
| fixed-pglite-2 | 15:00 | 32.5 | ✓ 11.6 s | ✓ 3.4 s | ✓ 18.3 s |
| fixed-pglite-3 | 15:01 | 20.0 | ✓ 7.8 s | ✓ 3.9 s | ✓ 18.1 s |
| fixed-sqljs-1 (control) | 15:02 | 14.4 | ✓ 10.8 s | ✓ 5.5 s | ✓ 19.4 s |

Logs: `logs/runpasses-fixed.txt`, `logs/E-fixed-*.{txt,json}`, `logs/stack/api-fixed-*.txt`.
The baseline (unfixed) runs from 14:3x CDT were **invalid**: the box was at load average ~121 with under 1.2 GB free, and Chrome reported "Target crashed" so every test failed.
They were aborted and kept for the record (`logs/runpasses-baseline.txt`, `logs/box-load-baseline-abort.txt`). That is why the deterministic diagnostics D1/D2 serve as the reproduction.

## Product note (low severity), owner: Teacher-web
EnhancedVerifierPanel silently replaces an operator-typed QR token with the demo prefill when it remounts on visitId resolution
(`page.tsx` key plus `useState(qrPrefill)`). A real operator who types quickly could validate the wrong (seed) token, although the result panel does show the
delegationId. Suggestion: key the panel on school only, or keep the typed token across the visitId change. This is not a blocker and not the cause of the flake
classification, and no product change was made.

## Acceptance count reconciliation (134 vs 127)
- **The file lists are identical** in every run (P2-085b, Oct 16 post-merge, P2-088q, P2-088q-recheck, Coordinator Oct 25).
  The difference comes only from the env var. `tests/acceptance/p2-080/guardian-arrival-qa.test.ts` loops over `process.env.P2080_DRIVERS ?? 'sqljs,pglite'`.
  - P2-085b (`scripts/full.sh` L21) and the Oct 16 post-merge run (`full.sh` L33 / `runall.sh` L28) ran **without** `P2080_DRIVERS`, so they included
    the "P2-080 QA guardian arrival (pglite)" suite (7 tests, C1–C7) giving 127 + 7 = 134. Their summary also marked PGlite acceptance as "not-run".
  - P2-088q, the P2-088q recheck and the Coordinator (`/workspace/coord-verify-1025/run.sh`) used `P2080_DRIVERS=sqljs` and got 127. P2-088q ran the
    PGlite suite separately (`A-p2080-pglite`, 7/7).
  - Normalized test-name lists are in `acceptance/acc-{pm,q,qr,coord}.txt`. q == qr == coord (219 lines). pm adds exactly the 9 lines of the pglite suite
    (suite header, C1–C7 and the suite footer).
- **Official: 127** with `P2080_DRIVERS=sqljs` for the sqljs column. The 7 P2-080 PGlite cases go in the PGlite column (A-p2080-pglite),
  as P2-088q does. pg acceptance is 120 (same $ACC without p2-080).

### Canonical sqljs acceptance file list (12 files)
```
tests/acceptance/hold-retain-snapshot.test.ts
tests/acceptance/priority-failures.test.ts
tests/acceptance/t01-standard-single-child.test.ts
tests/acceptance/t08-partial-pickup.test.ts
tests/acceptance/parent-enhanced/priority-negatives.test.ts
tests/acceptance/parent-enhanced/t17-t23-protocol.test.ts
tests/acceptance/parent-enhanced/t24-t29-resilience.test.ts
tests/acceptance/p2-045/closure-matrix.test.ts
tests/acceptance/p2-045/disassociation-bypass.test.ts
tests/acceptance/p2-045/pg-path-cases.test.ts
tests/acceptance/p2-054/p2048b-api.test.ts
tests/acceptance/p2-080/guardian-arrival-qa.test.ts   # with P2080_DRIVERS=sqljs
```
Command: `P2080_DRIVERS=sqljs node --import tsx --test <the 12 files>` gives **127**. Run PGlite separately with `P2080_DRIVERS=pglite … p2-080/guardian-arrival-qa.test.ts`, which gives 7.
Not part of $ACC (reported separately): `p2-085/handoff-r1-r2.test.ts` and `p2-088q/guardian-reserve-commit.test.ts`. `tcp-pg-guard-selftest.ts` is not a `*.test.ts`.

## Hygiene / demo check
- Demo PIDs before and after are unchanged: 5432→34180, 4000→36168, 5173→36143, 3002→36212, 3003→36213 (each was still listening after teardown).
- Teardown is complete: nothing is listening on 4285/3285/3286/3287/5285, and the `infra/pglite/data` symlink was removed.
  `next-env.d.ts` was reverted in all 3 apps, and `evidence/test-runs/2026-10-09-p2-045/playwright-results.json` was deleted. `/tmp/p2035-triage` was removed.
- The ports and /tmp of the P2-091 job and other agents were not touched. The untracked AGENTS.md/CLAUDE.md files in apps were already there and were left alone.
- `scripts/diag.spec.ts` lives in evidence on purpose (it is not part of the suite). To rerun it, copy it to `tests/e2e/specs/` and run `scripts/e2e.sh <label> <path>`.
