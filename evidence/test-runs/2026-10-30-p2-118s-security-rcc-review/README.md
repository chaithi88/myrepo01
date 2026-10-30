# P2-118s: Security review of the RCC ALREADY_CONSUMED follow-up (local synthetic only)

- Reviewer: RG Security. Target: local main `ff0554ab`. Baseline: `f5a52e12` (Security-cleared in P2-115s).
- Worktree `/workspace/rideguard-wt-security-p2118s`, branch `task/P2-118s-security-rcc-review` (local, unpushed).
- Synthetic and local only. No production claims. Port 5432, `rideguard_cloud` and the demo ports were not touched. The demo was not started. No TCP pg was used.
- No product code changed. Only this directory and the handoff file are committed.
- Every command, with its CT timestamp, is in `commands.txt`.

## Verdict: **GO** for a code-only demo restart to `ff0554ab`

No authorization, role, override, API-call or payload change. No id, token or other-school leak in the new copy. Disabling Advance never hides Hold or Retain, and Retain stays the exit for the P2-115s stranded (held) student. The server still enforces the rule; nothing relies on the UI. No migration is needed. Notes N-1 to N-4 below are informational or Low. None of them blocks the restart.

## 1. Diff scope (`diff-stat.txt`, `diff-rcc-runtime.patch`, `diff-useLiveWorkspace-ignore-ws.patch`)

`git diff --stat f5a52e12..ff0554ab`: 925 files. Outside `evidence/` and `docs/`, 25 files changed:

| Path | Kind | Runtime? |
|---|---|---|
| `apps/rcc/src/api/oakridge.ts` (+2) | Riley label | **yes (RCC)** |
| `apps/rcc/src/components/BatchCard.tsx` (+8/-3) | Advance disable + tooltip | **yes (RCC)** |
| `apps/rcc/src/hooks/useLiveWorkspace.ts` (79 lines, mostly re-indent) | ALREADY_CONSUMED row block; network abort ends 'failed' | **yes (RCC)** |
| `apps/rcc/src/lib/serverCodes.ts` (+39) | copy, NON_CONFLICT_409 entry, helpers | **yes (RCC)** |
| `apps/rcc/src/lib/*.test.tsx`, `apps/rcc/realapi/*.test.ts` | tests | no |
| `services/cloud-api/test/release-commit-race-p2-088.test.ts` | test id generator (P2-117b) | no (test only) |
| `packages/contracts/openapi/openapi.yaml` | descriptions, 409/422 response docs, examples | no (not loaded at runtime: no `openapi` reference in `services/cloud-api/src`) |
| `packages/contracts/fixtures/responses/*.json` (6) | fixtures | no |
| `packages/contracts/scripts/validate-schemas.mjs` | contract test script | no |
| `infra/DEMO_REFRESH_RUNBOOK.md`, `tests/acceptance/p2-108g,h,i/*` | docs, harnesses | no |

- **No change** in `services/*/src`, `packages/domain`, `database/`, any `package.json` or `package-lock.json`, or `vite.config`. So no migration is involved.
- Coordinator's claim holds: the runtime changes are confined to `apps/rcc`.
- The contracts changes are documentation and fixtures only. They don't alter behaviour.
- `git diff -w` on `useLiveWorkspace.ts` shows that the ack, ready, handoff and confirm-physical calls and their arguments are unchanged. They are only re-indented inside a new `try`.

## 2. Authorization (`diff-authz-grep-runtime.txt`, `dump-f5a52e12.json`, `dump-ff0554ab.json`, `dump-compare.md`)

- Runtime-diff grep for role, permission, canX, allowed, override, hold, retain, advance, fetch, api, client and body: the only hits are the re-indented `client.*` lines (unchanged calls), the new `advanceBlocked` and comments.
- Unchanged at `ff0554ab` vs `f5a52e12` (`git diff --quiet`):
  - `lib/rccRoles.ts`, `lib/eligibility.ts`, `api/client.ts`, `api/types.ts`
  - `lib/c3Actions.ts`, `lib/adminSections.ts`, `hooks/useOpsWorkspace.ts`, `App.tsx`
  - `lib/screenState.ts`, `lib/liveErrorClass.ts`, `lib/handoffBlock.ts`, `components/ActionChip.tsx`
- The RCC calls no commit or consumption route. Its `/v1` surface is unchanged.
- Own dump: `rcc-action-dump.mts`, run on both trees. It renders the real `BatchCard` with react-dom/server for 9 states × 4 block kinds × highImpactDisabled, and evaluates the `rccRoles` gates and the error classification.

Role gates (identical in both trees):

| role | canResolveExceptions | canSeeRestrictionDetail | canAssignRoles |
|---|---|---|---|
| school_admin | false | true | true |
| rcc_operator | false | false | false |
| classroom_staff | false | false | false |
| pickup_staff | false | false | false |
| enhanced_verifier | false | false | false |
| exception_operator | true | true | false |
| guardian | false | false | false |

Behaviour deltas found by the dump (and nothing else):

1. **Advance on a row carrying an ALREADY_CONSUMED block** goes from enabled to DISABLED, with the refusal as its tooltip. This applies in 6 states: not_requested, staging_*, release_authorized and absent. In ready_for_pickup it was already disabled.
   - **Hold: 0 cells changed. Retain: 0 cells changed.**
2. **Classification of 409 ALREADY_CONSUMED** changes from `conflict` to `refusal` (`NON_CONFLICT_409` +ALREADY_CONSUMED).
   - Before, the RCC set `stale` and `highImpactDisabled` disabled every action until a refresh.
   - Now the screen stays usable. This is an availability improvement, not an authorization change.
3. **Row label** for seed student `…405` changes from an 8-character id prefix to "Riley Synthetic".

## 3. Leak / string inventory

| # | String (where) | Source of variable parts | Finding |
|---|---|---|---|
| S1 | `ALREADY_CONSUMED: 'Already released today. This student already has a release on this school date.'` (`serverCodes.ts:64`) | none (static) | clean |
| S2 | `explainAlreadyConsumed(serverMessage)` gives `ALREADY_CONSUMED: <S1> (<server message>)` (`serverCodes.ts:150-151`). Row text and Advance tooltip (`useLiveWorkspace.ts:647-648`, `BatchCard.tsx:172`) | **interpolates the server `message`.** The server throws only constant strings for this code on the routes the RCC calls: `studentDateRelease.ts:24` "This student already has a release on this school date". The other ALREADY_CONSUMED messages in `authorizationProtocolService.ts` are also constants with no ids, and are on routes the RCC doesn't call. | clean today; see N-1 |
| S3 | Banner `explainServerCode(err.code, err.message)` for refusals (`useLiveWorkspace.ts:108-113`, unchanged) | same server message | pre-existing pattern |
| S4 | `explainNetworkFailure(msg)` gives `Network error (<msg>): no answer from the server, so this action was not confirmed. Refresh …` (`serverCodes.ts:167`) | the client-side fetch exception message (`client.ts:181-182`, e.g. "Failed to fetch" or "aborted"). No server data. | clean; see N-2 |
| S5 | Advance tooltip default `'Ack → ready → handoff → physical (same school actor for M1 demo)'` | static, unchanged | clean |
| S6 | `'Riley Synthetic'` (`oakridge.ts:42`) for `44444444-4444-4444-8444-444444444405` | synthetic seed `IDS.studentRiley` (`services/cloud-api/src/db/ids.ts:29`), Oakridge (`seed.ts:178`, `schoolOak`, seed name "Riley Quinn"). The same pattern as Alice, Bob and Jordan. | synthetic, not real-looking PII; the same school as the other labels |

- All strings are rendered as React text or `title` attributes. There is no `dangerouslySetInnerHTML` in `apps/rcc/src`.
- No uuid, visitId, reservationId, studentId, grant id, token or other-school data appears in the new copy.
- A secret scan of the full non-evidence diff and of this evidence directory found nothing.

## 4. Button-state analysis (refused rows)

- **What makes a row "refused" for Advance?** `BatchCard.tsx:145-147`: `advanceBlocked = handoffBlocked && (state === ready_for_pickup || isAlreadyConsumedBlock(block))`.
  - `isAlreadyConsumedBlock` checks for the `ALREADY_CONSUMED:` prefix (`serverCodes.ts:159-160`).
  - That text is written only at `useLiveWorkspace.ts:647-648`, after a `CloudApiError` with **status 409 and code ALREADY_CONSUMED**, keyed by that dismissalId.
  - Server sources are handoff (`dismissalService.ts:626`) and confirm-physical (`:667`). Ack and ready don't emit this code.
- **The network abort can't set it.** `closeActionOnNetworkFailure` (`useLiveWorkspace.ts:439-443`, called at `:454` and `:557`) only sets `action.phase = 'failed'`. It doesn't write `handoffBlocks`.
- **'failed' disables nothing.** `ActionChip` disables only on `phase === 'pending'` (`ActionChip.tsx`, unchanged), and `BatchCard` maps every phase other than pending to idle.
  - Before this change, an aborted request left the action `pending`, which kept the batch chips disabled. The change is an availability improvement.
  - The offline path (`setOffline(true)` gives highImpactDisabled, which disables Hold and Retain while offline) is **unchanged** pre-existing P2-096 behaviour, and a successful reload clears it (`:186`).
- **Only Advance is affected.**
  - Hold (`BatchCard.tsx:181`) uses `highImpactDisabled || !dismissalCanHold(d)`.
  - Retain (`:187`) uses `highImpactDisabled || !dismissalCanRetain(d)`.
  - Neither reads `advanceBlocked`. The dump shows 0 changed cells for both.
  - Batch-level Stage, Hold batch and Authorize exit are unchanged.
- **P2-115s stranded student (commit, then hold):** the row is `held`.
  - Advance is not rendered (`:166`), and that is pre-existing.
  - Hold is disabled ("Already held", pre-existing).
  - **Retain is enabled** (`eligibility.ts:82` includes `held`), in both trees and with any block kind.
  - The other session's row for the same student, at ready_for_pickup or release_authorized, gets Advance disabled after a 409. Hold and Retain stay enabled there.
- **Enforcement:** the UI disable is advisory only. The server enforces the per-date guard inside the transaction, as verified in P2-115s. The RCC's requests are unchanged, and a page reload drops the client-side block. The server then still answers 409.

## 5. Test runs (sequential; `commands.txt`)

| Run | Result | Log |
|---|---|---|
| `npm ci` + build domain, api-client, device-adapters, ui, edge | rc 0 | `npm-ci.log`, `build-*.log` |
| `npm run typecheck -w @rideguard/rcc` | rc 0 | `rcc-typecheck.log` |
| `npm test -w @rideguard/rcc` | **34 files, 305/305 pass** (matches QA's P2-108i figure) | `rcc-unit.log` |
| `npm run typecheck` (repo root) | rc 0 | `repo-typecheck.log` |
| cloud-api `node --test --test-concurrency=1`, CLOUD_DB_DRIVER=sqljs, RG_*_DRIVERS=sqljs, pg env unset | **1158 tests: 1157 pass, 0 fail, 1 skip** (sql.js NOT NULL case), 174.8 s | `cloud-api-sqljs.log` |

- Some files hard-code an in-process sqljs+PGlite matrix, so PGlite ran in-process too. No TCP pg was used.
- pg was skipped by design, because there is no backend change.
- I did not re-run QA's browser 43/0. That figure is reported, not verified.

## Notes (informational or Low; no severity downgraded)

- **N-1 (Low, pre-existing pattern):** RCC refusal text appends the raw server `message` (S2, S3). This is safe today because every ALREADY_CONSUMED message is a constant. A security-conservative option, which is Chandra's call: show only the static copy for this code, or keep the server-message constants id-free by contract.
- **N-2 (Info):** S4 echoes the client fetch exception text. It contains no server data, and browsers don't include the URL.
- **N-3 (Info):** the ALREADY_CONSUMED row block lives in client memory for the page lifetime and isn't cleared by a snapshot reload. It is fail-safe, because the server would refuse again.
- **N-4 (Info, pre-existing, out of scope):** an `absent` row still renders Advance (enabled when no block). The server enforces this.
- Demo note carried from P2-115s: after the restart, use a fresh school date.
- Policy items remain with Chandra, unchanged.

## Files

`commands.txt`, `diff-stat.txt`, `diff-rcc-runtime.patch`, `diff-useLiveWorkspace-ignore-ws.patch`, `diff-authz-grep.txt`, `diff-authz-grep-runtime.txt`, `rcc-action-dump.mts`, `dump-f5a52e12.json`, `dump-ff0554ab.json`, `dump-compare.md`, `secret-scan.sh`, `*.log`, `README.md`
