# TASK-P2-093c: Teacher verifier QR-token defect + CROSS_SCHOOL_DENIED copy

**Status:** DONE, committed locally on `task/P2-093c-teacher-cross-school-copy`. Not pushed, not merged.
Base `0b03ebd`. Only `apps/teacher-web` and `evidence/` changed. No role or authorization changes. `services/cloud-api` not edited.

## SHAs
1. Defect fix: `af72f75`
2. Copy fix: `52deb46`
3. Evidence/handoff: the commit that adds this file

## 1. Product defect (first): typed QR token replaced by the seed on remount
Source: `evidence/test-runs/2026-10-25-p2-035-flake-triage/SUMMARY.md` (on main), root cause 2 and the "Product note".
`EnhancedVerifierPanel` was keyed `school:visitId`. It remounted when the board resolved the visit, and `useState(qrPrefill)` reset the operator's typed token to `synth-qr-opaque-jordan-2026-09-17`. The operator could then validate the wrong pass.

Fix (`af72f75`):
- **Token lifted to the page.** `src/lib/qrTokenField.ts` holds the token and `/pickup` passes `token`/`onTokenChange` to the panel. The panel has no token state, so a remount cannot wipe it.
  - Kept when: the first visit resolves after typing (`''`→X), on reload or re-snapshot (X→X), and through a transient empty board (X→`''`→X).
  - Cleared only on a different visit (X→Y) or a school change.
  - The panel `key` is unchanged, so other per-visit panel state still resets.
- **No seed prefill in the product path.**
  - `qrPrefillForSchool` was removed. `qrOpaqueToken` was removed from the Oak demo defaults.
  - `SYNTHETIC_IDS.qrOpaqueTokenJordan` was removed from `src/lib/actors.ts`. Tests get the token from `test/fixtures/seedQr.ts` and pass it explicitly.
- **Chosen: a dev-only explicit button** (not dropped). `src/lib/demoHelpers.ts`:
  - The "Fill demo token (dev only)" button (`data-testid="fill-demo-token"`) and the Oak/Jordan shared-outcome banner render only with `NODE_ENV=development` **and** `NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS=1`, and only for Oak.
  - The button fills the token only when clicked. It is never a prefill.
  - The button's token comes from `NEXT_PUBLIC_RIDEGUARD_DEMO_QR_TOKEN`. The seed string is in neither `src/` nor `.next`.
  - My first attempt had a literal in a dead branch. It was stripped from the JS but still leaked through a server source map, so I moved it to the env var.
- Tests in the new `test/qr-token-field.test.tsx` (13), using a react-dom/server fresh-mount render plus the pure reducer:
  - Reproduction of the P2-035 race: type, then the board lands and the panel remounts; the token is kept and the seed is absent.
  - Reload, re-snapshot and transient-empty all keep the token.
  - A visit change or a school change clears it.
  - A fresh field is empty.
  - Demo helpers are off in test, production and development-without-flag, and off in production even with the flag. They are on only with dev and the flag, Oak only.
  - There is no button without a demo token. With one, the button is shown and the field is still empty.
  - Source pins: the page gates the banner and button, and the panel has no `useState` token or `qrPrefill`.
  - The seed string appears in no `src` file.
- Updated tests: `pickup-school-scope.test.ts` (P2-085t prefill assertions now assert no prefill), `enhanced-verification.test.ts`, and `integration-live.test.ts` (explicit token).

## 2. CROSS_SCHOOL_DENIED copy (`52deb46`)
- `enhanced-verification.ts` `formatEnhancedDenial('CROSS_SCHOOL_DENIED')` and `pickupSchoolScope.ts` `CROSS_SCHOOL_DENIED_COPY` now both use `CROSS_SCHOOL_DENIED_NOT_MEMBER_COPY` = `${GUARDIAN_PICKUP_NOT_MEMBER} Nothing was recorded.`:
  "Not a member of this school — you are not a member of the selected school (X-School-Id). Switch to a school you belong to. Nothing was recorded." This is identical to `formatGuardianPickupRefusal(403,'CROSS_SCHOOL_DENIED')`.
- I searched all of teacher-web. No other "another school" CROSS_SCHOOL_DENIED copy exists; the remaining hits are comments and test assertions.
- The 404 "Not found or unavailable for this school." is unchanged.
- The pinned P2-085t test was updated, along with the live assertion in `integration-live.test.ts`. The new `test/cross-school-copy.test.ts` (6) checks: the exact new copy in both places, equality with guardianPickup, no "another school" and no echo of server detail, the 404 copy unchanged, and no `src` file with the old copy.

## Checks
| Check | At af72f75 (defect) | At 52deb46 (final) |
|---|---|---|
| typecheck | pass | pass |
| unit | 249/249 (236 + 13) | 255/255 (236 + 13 + 6) |
| build | pass | pass |
| `.next` grep `synth-qr` (JS + maps) | 0 files | 0 files |
| live guardian, TCP PG 18.4, fresh DB `rideguard_cloud_g`, :4395 | n/a | 21/21 |
| live integration-live, TCP PG 18.4, fresh DB `rideguard_cloud_l`, :4396 | n/a | 14/14 |
| teardown | | done (`cleanup.txt`) |

The live runs used a throwaway PostgreSQL 18.4 (embedded-postgres from `infra/tcp-postgres`) at 127.0.0.1:55193, with `/tmp/p2093c-pg` since removed. Migrate exited 0 on both DBs; 0018 did not fail this time. Auth was a signed mint JWT (`mintDemoToken`). The demo on 3002/4000/5432 was never touched; it had the same PIDs before and after.

## Gaps / follow-ups (not fixed: outside teacher-web)
1. **E2E impact (QA-owned):** `tests/e2e/specs/p2-035-delegate-journey.spec.ts` (main `2220ad7`, ~L322) expects `[data-shared-outcome="jordan-enhanced"]` to be visible. That banner is now dev-flag only, so the stack must start teacher-web with `NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS=1` (it already uses `next dev`) or the assertion must change. The spec types the minted token itself, so the token fix doesn't affect it otherwise.
2. **Running demo / runbooks:** after a merge, the Jordan banner and seed fill need `NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS=1` (+ `NEXT_PUBLIC_RIDEGUARD_DEMO_QR_TOKEN=<seed>` for the button) under `next dev`. `apps/teacher-web/README.md` and `docs/TWO_MODE_CHECKLIST.md` still list the seed token as a fixture value (docs only, not shipped).
3. `pickEnhancedVisitId` still prefers the Oak seed visit id when present (P2-085t visit preference). That is not a token prefill, and I left it as is.
4. A fresh worktree needs `npm run build -w @rideguard/domain` before the temp cloud-api will start. `npm ci` now works on 0b03ebd.
