# Read-only review: RCC c4 global INVALID_TRANSITION refusal (b0c4555c, on main via 1613d011; 033f608b is the RCC c4 evidence commit)

No RCC file edited. Diff: `rcc-c4-assertion.diff`.

## Before / after
- `apps/rcc/src/lib/serverCodes.ts:152-155`: added `'INVALID_TRANSITION'` to global `NON_CONFLICT_409` (comment cites P2-131a6 / a8 NF-33).
- `apps/rcc/src/lib/p2131rDispositionsRecon.test.tsx:320` (before) → `:321` (after):
  - before: `expect(isRefusalNotConflict(409, 'INVALID_TRANSITION')).toBe(false);` with comment `:316` "New global refusals; INVALID_TRANSITION stays route-local (existing routes unchanged)."
  - after: `expect(isRefusalNotConflict(409, 'INVALID_TRANSITION')).toBe(true);` with comment `:316-317` "... INVALID_TRANSITION joined NON_CONFLICT_409 in the c4 round ..."
- Unchanged neighbours: `:306-315` (RECON_CONFLICT_CODES = STALE_VERSION, VERSION_CONFLICT; both classify 'conflict' with "Refresh before trying again"; INVALID_TRANSITION classifies 'refusal' on recon routes), `:322` classifyLiveError STALE_VERSION 'conflict'.

## (1) Coverage
- STALE_VERSION / VERSION_CONFLICT as conflicts, classification level: still asserted at `p2131rDispositionsRecon.test.tsx:306-312`, `:322`; `p2131rQ1Q2Cancel.test.tsx:370-372`; `p2118rAlreadyConsumed.test.tsx:76-77`; new `p2131rc4TerminalHandoff.test.tsx:65-67`; `isRefusalNotConflict(409,'STALE_VERSION') === false` at `p2085rNotAssociated.test.ts:14`, `p2044bProposals.test.tsx:329`.
- UI level: STALE_VERSION on handoff still shows the stale banner — `p2118rAlreadyConsumed.test.tsx:249-256` and new `p2131rc4TerminalHandoff.test.tsx:190-195` (screen state 'stale'). No mounted-screen test drives VERSION_CONFLICT to the stale banner (classification-level only); this gap predates c4 and was not caused by it.
- INVALID_TRANSITION UI in the dispositions/Live flow: covered by new `p2131rc4TerminalHandoff.test.tsx:162-188` — handoff and confirm-physical-handoff 409 INVALID_TRANSITION render screen state 'error', text `INVALID_TRANSITION: … (Visit is exited|cancelled)`, no "Refresh before retrying", one POST, no retry. Mapping/classification `:52-63`; `handoffOrBlock` one call `:70-76`.
- Lost assertion without replacement: none. The flipped line pinned the old route-local design (RCC handoff `TASK-P2-131r-rcc.md:296-297`: "INVALID_TRANSITION is a refusal on the new routes only … existing routes keep their classification"). Its replacement pins the new global classification, and the new file adds UI assertions for the handoff routes.
- Blast radius: global set is also read by `useOpsWorkspace.ts:387, 422, 459, 664, 699, 872` (visit resolve, session close/reopen, resolution proposal, secondary approval, owner assign) and by Live `classifyLiveError` (`liveErrorClass.ts:31`). The OpenAPI sections for closeSession, reopenSession, resolveVisit, approveExceptionSecondaryReview, proposeExceptionResolution and assignExceptionOwner do not list INVALID_TRANSITION, so no contract-listed change there. No test pins INVALID_TRANSITION on those ops actions either way.
- Stale comment (RCC-owned, not edited): `apps/rcc/src/lib/reconciliation.ts:332-334` still says INVALID_TRANSITION is "Kept out of the global set (other routes keep their existing classification)".

## (2) Contract basis
- Partial. The contract defines the code as a refusal with zero writes: `packages/contracts/openapi/openapi.yaml:1479-1482` ("refuses … with 409 `INVALID_TRANSITION` and zero writes"), `:1501`, `:1710`; disposition routes `:5544`, `:5660` ("Refusals write nothing"). `docs/source-package/specs/04_Data_Model_and_API.md:23` only says 409 covers "state/version conflicts".
- No clause in OpenAPI, DECISIONS.md (ADR notes) or the RCC spec says how the RCC UI must classify 409 INVALID_TRANSITION (refusal banner vs refresh-and-retry conflict). No ADR-013/014 file exists in the repo; ADR-013 is cited only in comments (`serverCodes.ts:142`).
- The earlier RCC position was route-local (`TASK-P2-131r-rcc.md:296-297`, flagged there "QA/Security please check"). The c4 change (`TASK-P2-131r-rcc.md:34-40`) cites the a8 contract for the code and message, not for UI classification.
- Flag: UI classification basis is not written in the contract. Recommend Architect confirm that INVALID_TRANSITION is a non-conflict refusal on every RCC route, including existing ones.

## QA-side case
Not added: no coverage was lost.
