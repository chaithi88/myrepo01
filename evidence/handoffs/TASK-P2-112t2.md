# TASK-P2-112t2 — teacher-web WRONG_SCOPE: fixed copy, no server-message suffix

- **Owner:** RG Teacher. **Assigned by:** RG Coordinator. Local only, synthetic only, no push, no merge.
- **Branch:** `task/P2-112t2-teacher-wrong-scope-copy` from main `b2e01c1f` (main verified at b2e01c1f).
- **P2-112t already in main:** yes — `3a41d16` and `f07b2b8` are ancestors of b2e01c1f. Nothing cherry-picked.
- **Code commit:** `86eae653` (evidence commit follows on the same branch).
- **Why:** Backend P2-112b returns one neutral WRONG_SCOPE message, "Visit not found in school scope", for every wrong-visit refusal. Teacher must not show that text.

## Change (apps/teacher-web only)

- `enhanced-verification.ts`: new exported `WRONG_SCOPE_COPY = 'Not valid for this visit — not verified, nothing recorded'`. `formatEnhancedDenial('WRONG_SCOPE', anyMessage)` returns exactly that (was `… — <server message>`).
- Other codes unchanged (still append the message). Unknown/missing validate codes still fail closed to `'blocked'` (P2-112t, tests retained).
- No server calls, request bodies, roles or authorization changed. Nothing in `services/cloud-api`, `database/`, `infra/` touched.

## Other display paths checked

- `EnhancedVerifierPanel`: every WRONG_SCOPE path (validate 200 `valid:false`, and any 403 `ApiClientError` WRONG_SCOPE from verify/reserve/commit) goes through `formatEnhancedDenial` → fixed copy. The "Grant / delegation context" debug list shows `reasonCode` (the code string `WRONG_SCOPE`) but never `message`.
- Guardian pickup (`formatGuardianPickupRefusal`): never echoes server messages; WRONG_SCOPE would render `Refused (WRONG_SCOPE). Nothing was recorded…`.
- Raw `${e.code}: ${e.message}` renderers exist in `pickup/page.tsx` (Standard handoff), `classroom/page.tsx`, `useLiveBoard.ts`, `page.tsx` (sign-in). None of these call the authorization-protocol endpoints that emit WRONG_SCOPE (only `authorizationProtocolService.ts` in cloud-api emits it), so no WRONG_SCOPE reaches them today. Not changed (outside scope); flagged as a note.

## Files changed

- `apps/teacher-web/src/lib/enhanced-verification.ts`
- `apps/teacher-web/test/validate-reason-p2112t.test.ts` — WRONG_SCOPE suite rewritten (exact copy, P2-112b message and other messages never appended, no "school scope"); other-codes-unchanged test added; unknown-code→blocked suite retained.
- `apps/teacher-web/test/pickup-school-scope.test.ts` — exact-equality assertion.
- `apps/teacher-web/test/integration-live.test.ts` — now passes the server `message` and exact-matches `/^Not valid for this visit — not verified, nothing recorded$/` (not run).

## Commands and counts (apps/teacher-web, 2026-10-30 CT)

| Command | Time (CT) | Result |
|---|---|---|
| `npm test` on b2e01c1f (baseline, before change) | 15:21 | 283 tests, 283 pass, 0 fail, 0 skip |
| `npm run typecheck` | 15:22 | exit 0 |
| `npm run lint` (= `tsc --noEmit`) | 15:22 | exit 0 |
| `npm test` | 15:22 | **285 tests / 51 suites, 285 pass, 0 fail, 0 skip** |
| `node --import tsx --test test/validate-reason-p2112t.test.ts test/pickup-school-scope.test.ts` | 15:22 | 22 pass, 0 fail, 0 skip |
| Same two files vs PRE-CHANGE `formatEnhancedDenial` (export shim only) | 15:22 | 22 tests, 19 pass, **3 fail as expected** |

Live tests not run (not required; copy-only change).

Evidence: `evidence/test-runs/2026-10-30-p2-112t2-teacher/*.txt`, secret-scanned.
