# Engineering handoff

Task ID: **TASK-P2-044b**. Binds RCC B1 proposal → approval, the secondary-review read, server-computed close reconciliation, `VISIT_DISASSOCIATED`, and nullable `ExceptionCase.sessionId` to the P2-042d backend. **RG-016 is not complete and stays open.**
Author and reviewer: RG RCC (implementer); reviewer: RG Coordinator.
Branch: `task/P2-044b-rcc-proposals` in worktree `/workspace/rideguard-wt-rcc-p2044b`.
Base: `db972096f7d8672d29bcf53ad8568e3b6a60d855`, the Backend tip of `task/P2-042bd-events-and-b1-a2-fixes` (not main). The Coordinator merges both branches together. The Backend worktree `/workspace/rideguard-wt-backend-p2042b` was not touched.
Implementation: `91df875376b7282b925481c7b18281e623040522`.

How P2-044 came forward: **it was already in the base.** `git merge-base --is-ancestor 58075b4 db97209` succeeds: `db97209` contains the P2-044 tip `58075b4e53d5a08965fa1876675abb2d1c038397` through merge `adac5e0` ("Merge task/P2-044-rcc-real-routes …"). No merge commit was needed. Nothing was rebased or amended.

Sources read on `db97209`: `services/cloud-api/src/routes/register.ts`, `services/cloud-api/src/services/{exceptionsService,sessionService,batchService}.ts`, `services/cloud-api/test/b1-a2-fixes-p2-042d.test.ts`, `services/cloud-api/test/event-payloads-p2-042b.test.ts`.
**OpenAPI (`packages/contracts/openapi/openapi.yaml`) and `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md` are not updated for P2-042d on `db97209`.** The RCC therefore binds to the cloud-api code; that is the Architect follow-up already noted.

## Routes bound (quoted from `register.ts` on db97209)

- `app.get('/v1/exceptions/:exceptionId/secondary-review')` (line 1542). Roles EXCEPTION_READ_ROLES: exception_operator, rcc_operator, school_admin.
- `'/v1/exceptions/:exceptionId/resolution-proposals'` (line 1550, `route = 'POST /v1/exceptions/:exceptionId/resolution-proposals'`). Roles EXCEPTION_RESOLVE_ROLES (exception_operator only). Idempotency-Key is required. Returns 201.
- `'/v1/exceptions/:exceptionId/secondary-approvals'` (line 1581).
- `'/v1/sessions/:sessionId/close'` (line 194) and `'/v1/sessions/:sessionId/reopen'` (line 225). These now run in one transaction.
- `'/v1/batches'` POST (line 398), plus `/stage` and `/authorize-exit`, for `VISIT_DISASSOCIATED`.
- `'POST /v1/visits/:visitId/resolve'` (line 334) and `'POST /v1/dismissals/:dismissalId/hold'` (line 725) are unchanged from P2-044.
- `'/v1/exceptions/:exceptionId/resolve'` (line 1612) is **never sent by the screens.** `decideExceptionResolve` returns `send:false` for every path. The db97209 contract does not newly allow a supported resolve path: B1 types still get 422 `RESOLUTION_NOT_ALLOWED` before the approval gate.

### Request bodies the RCC sends

| Route | Body sent by the RCC | Server-owned (never sent) |
|---|---|---|
| POST resolution-proposals | `{ expectedVersion, proposedResolution }` (`PROPOSAL_KEYS` also allow `evidenceIds`; the RCC omits them because there is no evidence registry) | `evidenceRevision`, `revision`, `proposalDigest` → 422 `EVIDENCE_REVISION_SERVER_OWNED` |
| POST secondary-approvals | `{ expectedVersion, proposalId }`, both read from GET secondary-review (`caseVersion`, `currentProposal.proposalId`) | `proposedResolution`, `proposerUserId`, `proposalDigest` → 422 `PROPOSAL_SERVER_OWNED`; `evidenceRevision` → 422 `EVIDENCE_REVISION_SERVER_OWNED` |
| POST sessions/{id}/close | `{ expectedVersion, reconciliationReportId, unresolvedCaseAcknowledgements }` | reconciliation result (computed by the server) |

### Server codes (service sites on db97209)

- `exceptionsService.ts`:
  - `EVIDENCE_REVISION_SERVER_OWNED` (422, l.1306), on the proposal route.
  - `PROPOSAL_SERVER_OWNED` / `EVIDENCE_REVISION_SERVER_OWNED` (422, l.1498), on the approval route.
  - `PROPOSAL_NOT_FOUND` (404, l.1536).
  - `PROPOSAL_SUPERSEDED` (409, l.1538/1580).
  - `SECONDARY_APPROVAL_STALE` (resolve gate, l.1166).
  - `RESOLVER_IS_APPROVER` (403, l.1189, resolve gate).
  - `SELF_APPROVAL_FORBIDDEN` (403). It is checked before eligibility for the proposer, the creator (`actor_id`), and the owner.
  - `NO_ELIGIBLE_REVIEWER` (409), `ROLE_DENIED` (403), `STALE_VERSION`, `VERSION_REQUIRED`, `ALREADY_RESOLVED`, `SECONDARY_REVIEW_NOT_APPLICABLE`.
- `sessionService.ts`: `RECONCILIATION_INCOMPLETE` (409, l.453/467). It is computed from visits not exited/cancelled and batches not closed. The close request still requires `reconciliationReportId` as a uuid (422 `VALIDATION` otherwise), and a typed id cannot bypass the check.
- `batchService.ts`: `VISIT_DISASSOCIATED` (409, l.98 create, l.142 stage/authorize-exit).

## What is implemented

1. **Propose** (`lib/secondaryApproval.ts` `planResolutionProposal`, `components/SecondaryApprovalPanel.tsx`).
   - Only for `custody_restriction` and `staff_disagreement`.
   - Only exception_operator sees the form. It is a fixed select of the six spec resolutions, with no free text, evidence ids, or reviewer field.
   - school_admin, rcc_operator, and the others see "Only exception_operator may propose a resolution. No request will be sent."
   - Client method: `CloudApiClient.proposeResolution`, with an Idempotency-Key.
2. **Approve.** `planSecondaryApproval` builds exactly `{ expectedVersion: review.caseVersion, proposalId: review.currentProposal.proposalId }`. It pre-blocks these cases, and the server remains authoritative:
   - `REVIEW_NOT_LOADED`;
   - `PROPOSAL_NOT_FOUND` (no current proposal);
   - `SELF_APPROVAL_FORBIDDEN` (actor is the stored proposer or the owner; the server also refuses the creator);
   - `ROLE_DENIED` (not exception_operator or school_admin, e.g. Oak rcc_operator).
3. **Secondary-review read.** `useOpsWorkspace.refresh` calls `GET /v1/exceptions/{id}/secondary-review` for each applicable API case and re-reads after propose and approve.
   - The panel shows the current proposal and its server revision and evidence revision (`current-proposal`).
   - Each approval row shows its validity from the server fields `valid` / `boundToCurrentRevision` / `invalidatedAt` / `reviewerStillEligible`, as `data-valid` plus the text "Valid / Invalidated / Not counted".
   - A summary comes from `approvedForCurrentRevision`.
   - This replaces the P2-044 in-session-only fold (`foldApprovals` was removed). It survives reload because it is server state.
   - A named reviewer (`secondaryReviewerName`) is never shown as approval.
4. **Readable reasons** (`lib/serverCodes.ts`, `SERVER_CODE_COPY` / `explainServerCode`, shown as `CODE: reason (server message)`):
   - New: `PROPOSAL_SERVER_OWNED`, `EVIDENCE_REVISION_SERVER_OWNED`, `PROPOSAL_NOT_FOUND`, `PROPOSAL_SUPERSEDED`, `SECONDARY_APPROVAL_STALE`, `RESOLVER_IS_APPROVER`, `RECONCILIATION_INCOMPLETE`, `VISIT_DISASSOCIATED`.
   - Kept: `SELF_APPROVAL_FORBIDDEN`, `NO_ELIGIBLE_REVIEWER`, `DISPOSITION_INCOMPLETE`, `HELD_STAFF_REQUIRED`, `ACKNOWLEDGEMENT_INCOMPLETE`, `ALREADY_CLOSED`, `NOT_CLOSED`, `STALE_VERSION`, `VERSION_REQUIRED`, `WORKFLOW_TARGET_MISSING`.
   - Business 409s (`NON_CONFLICT_409`, e.g. `VISIT_DISASSOCIATED`, `RECONCILIATION_INCOMPLETE`, `PROPOSAL_SUPERSEDED`) are shown as reasons. They no longer appear as a "Conflict, refresh and retry" banner in `useLiveWorkspace.applyError` / `useOpsWorkspace`. `STALE_VERSION` remains a conflict.
5. **`ExceptionCase.sessionId: string | null`.**
   - `apiExceptionToView` maps null or `''` to null.
   - The detail shows "No session (session-less case)" (`case-session`).
   - The mismatched visit action is blocked with `WORKFLOW_TARGET_MISSING` when there is no session, both in the planner and the hook, and `GET /v1/visits` is never called with null.
6. **Close reconciliation.** The server still requires the uuid, so the input stays. It is relabeled "Closure report reference id (uuid, stored only)", and a note says: "Reconciliation is computed by the server from visits and batches at close. The reference id below is only stored on the closure report; it is not proof and does not reconcile anything." The local code was renamed `RECONCILIATION_REFERENCE_REQUIRED`, and all wording implying a typed id reconciles was removed. `RECONCILIATION_INCOMPLETE` is shown with its reason.
7. **Unchanged / out of scope.** There is no owner assignment and no staff picker. The fixed acknowledgement and reopen reason lists are kept, pending Chandra.

## Tests

Totals: **145 = 12 real-API + 133 mocked.** At the base `db97209` there were 112 (6 real-API, 2 of them failing, plus 106 mocked). The obsolete P2-044 mocked approval block (6 tests) was removed and replaced by `src/lib/p2044bProposals.test.tsx` (33 tests).

### Real-API (`apps/rcc/realapi/p2044.realapi.test.ts`, in-process cloud-api at db97209, `127.0.0.1:0`)

1. Harness: the port is ephemeral, not 4000 or 5173, and `userOakRcc` roles are unchanged.
2. Close/reopen (kept from P2-044): `ROLE_DENIED` for non-admins, `DISPOSITION_INCOMPLETE`, `HELD_STAFF_REQUIRED`, `ACKNOWLEDGEMENT_INCOMPLETE`, a successful close, `STALE_VERSION`, reopen, `NOT_CLOSED`.
3. Proposal → approval:
   - An exception_operator proposes through the planner and client.
   - The proposer is pre-blocked locally and the server returns 403 `SELF_APPROVAL_FORBIDDEN`.
   - Oak rcc_operator is planner-refused.
   - A different exception_operator approves with `{expectedVersion, proposalId}`.
   - A fresh-client GET secondary-review shows a valid approval and `approvedForCurrentRevision: true`, and the case is not resolved.
   - With a named reviewer and no proposal there are no approvals, and the planner returns `PROPOSAL_NOT_FOUND`.
4. Supersede:
   - A new proposal sets `supersedesProposalId`.
   - A fresh-client GET secondary-review shows the old approval `valid:false`, `invalidatedAt` set, the history `supersededAt`, and `approvedForCurrentRevision:false`.
   - Approving the old id returns 409 `PROPOSAL_SUPERSEDED`. A random id returns 404 `PROPOSAL_NOT_FOUND`.
   - school_admin approval of the current proposal is valid. The old version returns `STALE_VERSION`.
5. **TEST-ONLY raw `client.request`** (the RCC never sends these):
   - On approvals, `proposedResolution` / `proposerUserId` / `proposalDigest` return 422 `PROPOSAL_SERVER_OWNED`, and `evidenceRevision` returns 422 `EVIDENCE_REVISION_SERVER_OWNED`.
   - On proposals, `evidenceRevision` / `revision` / `proposalDigest` return 422 `EVIDENCE_REVISION_SERVER_OWNED`.
   - Nothing changes on the server.
6. Propose roles: school_admin and rcc_operator are planner-refused, and a test-only direct call returns 403 `ROLE_DENIED`. Other types get `SECONDARY_REVIEW_NOT_APPLICABLE` locally.
7. Self-approval variants:
   - The creator gets 403 `SELF_APPROVAL_FORBIDDEN`. The owner (set test-locally because there is no assign route) is planner-blocked and gets 403.
   - The proposer as the only active eligible person also gets 403 `SELF_APPROVAL_FORBIDDEN`. This replaces the P2-044 `NO_ELIGIBLE_REVIEWER` test, because db97209 checks self before eligibility.
8. Session-less case: inserted test-locally, as in the backend P2-042b test. GET returns `sessionId: null`, the view is null, the visit action gives `WORKFLOW_TARGET_MISSING`, and a proposal still works.
9. `RECONCILIATION_INCOMPLETE` (409) through the admin close planner with two different reference ids, for a queued visit and then for a forming batch. The session stays active. Close succeeds once the rows are reconciled.
10. `VISIT_DISASSOCIATED` (409): rcc_operator `POST /v1/visits/{id}/resolve` `unknown:true`, then `createBatch` with that visit. It is shown as a reason, not a conflict.
11. Visit disassociation leaves the exception unresolved (kept from P2-044).
12. `WORKFLOW_TARGET_MISSING` (422) via a test-only exception resolve on an exited visit (kept from P2-044).

### Codes: real vs mock

| Code | Real-API | Mocked | Note |
|---|---|---|---|
| PROPOSAL_SERVER_OWNED | yes (test-only raw call) | yes | |
| EVIDENCE_REVISION_SERVER_OWNED | yes (test-only raw call, both routes) | yes | |
| PROPOSAL_NOT_FOUND | yes (404) | yes (planner + copy) | |
| PROPOSAL_SUPERSEDED | yes (409) | yes (client stub) | |
| SECONDARY_APPROVAL_STALE | **no** | yes (copy) | Raised only in the resolve gate, which runs after `allowedResolutions`. B1 types get 422 `RESOLUTION_NOT_ALLOWED` first, so it is unreachable over HTTP on db97209. The Backend covers it by a direct function call. Its supersede counterpart, invalidation, is real-tested via GET secondary-review. |
| RESOLVER_IS_APPROVER | **no** | yes (copy) | Same reason: resolve gate only, unreachable over HTTP. The screens never call resolve. |
| RECONCILIATION_INCOMPLETE | yes | yes | |
| VISIT_DISASSOCIATED | yes (create batch) | yes | stage/authorize-exit not separately tested here (Backend covers them) |
| SELF_APPROVAL_FORBIDDEN | yes (proposer, creator, owner) | yes | |
| NO_ELIGIBLE_REVIEWER | **no** | yes (copy) | db97209 checks `SELF_APPROVAL_FORBIDDEN` first, and any non-self eligible caller is itself an independent reviewer, so this is practically unreachable |
| ROLE_DENIED, STALE_VERSION, VERSION_REQUIRED (planner), DISPOSITION_INCOMPLETE, HELD_STAFF_REQUIRED, ACKNOWLEDGEMENT_INCOMPLETE, NOT_CLOSED, WORKFLOW_TARGET_MISSING | yes | yes | |
| ALREADY_CLOSED | planner (local) | yes | |

### Mocked (`src/lib/p2044bProposals.test.tsx`, 33 tests)

- Propose planner: exception_operator only, exact body, and blocks.
- Approve planner: exact `{expectedVersion, proposalId}` with no server-owned keys, plus self/owner/role/no-review/no-proposal/type blocks.
- Panel: renders the server review (invalidated row `data-valid=false`, summary, named reviewer is not approval), propose flow, and proposer approval blocked.
- Row text from server fields.
- Readable reasons for 18 codes.
- `isRefusalNotConflict`.
- Client path, method, headers, and body for propose / approve / getSecondaryReview (Bearer, X-School-Id, Idempotency-Key, no token in URL).
- No guardian routes in the client source.
- Nullable `sessionId` (null and `''`), with the detail display and the blocked visit action.

## Supported / intentionally blocked / awaiting

| Capability | Status |
|---|---|
| Session close | Supported (school_admin only; server-computed reconciliation; reference id stored only) |
| Session reopen | Supported (school_admin only; fixed reason list) |
| Resolution proposal | Supported (exception_operator only; custody_restriction / staff_disagreement) |
| Secondary approval | Supported (different eligible exception_operator or school_admin; `{expectedVersion, proposalId}`) |
| Secondary-review read | Supported (exception_operator, rcc_operator, school_admin read; drives the panel after reload) |
| Hold `responsibleStaffId` | Supported in client/body/hook (optional); **awaiting** a staff picker (no staff-directory read) |
| Owner assignment | **Awaiting**: no contract route, no assigner role |
| unknown_tag | Blocked: `RESOLUTION_NOT_ALLOWED` (no action) |
| unreadable_plate | Intentionally blocked: `EVIDENCE_REQUIRED · EVIDENCE_REGISTRY_UNAVAILABLE` |
| mismatched_tag_plate | Supported as visit disassociation (`POST /v1/visits/{id}/resolve` unknown:true); the exception stays open; blocked `WORKFLOW_TARGET_MISSING` when the visit or session is missing |
| duplicate_active_visit | Intentionally blocked: `RESOLUTION_ACTION_BLOCKED · WORKFLOW_MISSING` |
| changed_driver | Blocked: `RESOLUTION_NOT_ALLOWED` |
| invalid_qr | Intentionally blocked: `RESOLUTION_ACTION_BLOCKED · WORKFLOW_MISSING` (guardian-only revoke route) |
| missing_student | Intentionally blocked: `RESOLUTION_ACTION_BLOCKED · WORKFLOW_MISSING` |
| custody_restriction | Propose + secondary approval supported; resolve blocked (`RESOLUTION_NOT_ALLOWED`); E1 "Release blocked" kept |
| late_parent | Intentionally blocked: `RESOLUTION_ACTION_BLOCKED · WORKFLOW_MISSING` (guardian-only change-request route) |
| stalled_vehicle | Blocked: `RESOLUTION_NOT_ALLOWED` |
| overtaking | Blocked: `RESOLUTION_NOT_ALLOWED` |
| staff_disagreement | Propose + secondary approval supported; resolve blocked (`RESOLUTION_NOT_ALLOWED`) |

## Files changed (implementation `91df875`)

- `apps/rcc/src/api/client.ts`, `apps/rcc/src/api/types.ts`
- `apps/rcc/src/lib/serverCodes.ts` (new), `secondaryApproval.ts`, `sessionClose.ts`, `exceptions.ts`, `c3Actions.ts`
- `apps/rcc/src/components/SecondaryApprovalPanel.tsx`, `ExceptionCaseDetail.tsx`, `ExceptionsWorkspace.tsx`, `SessionClosePanel.tsx`
- `apps/rcc/src/hooks/useOpsWorkspace.ts`, `useLiveWorkspace.ts`
- Tests: `apps/rcc/realapi/p2044.realapi.test.ts` (rewritten B1 block plus additions), `apps/rcc/src/lib/p2044bProposals.test.tsx` (new), `apps/rcc/src/lib/p2044Routes.test.tsx` (approval block removed; reconciliation copy updated)
- Evidence (this commit): `evidence/handoffs/TASK-P2-044b-rcc.md`, `evidence/test-runs/2026-10-09-p2-044b-rcc-proposals/{SUMMARY.md,build.txt,test.txt,realapi.txt}`

## How to run

```bash
cd /workspace/rideguard-wt-rcc-p2044b     # node_modules from /workspace/rideguard (temporary symlinks; not committed)
npm run build -w @rideguard/rcc
npm test -w @rideguard/rcc                # 145: mocked + real-API
npx vitest run realapi --root apps/rcc    # 12 real-API
```

Observed 2026-10-09 ~12:38 CDT: build pass; 17 files / 145 passed; real-API 12 passed.

## Confirmations / non-claims

- **RG-016 stays open.**
- No push, no PR, no cloud agent. Ports 4000 and 5173 were untouched (the test asserts an ephemeral port).
- No edits to cloud-api, OpenAPI, or seed. The server was not weakened. Only `apps/rcc`, RCC tests, and evidence were edited.
- No guardian-only route (`POST /v1/delegations/{id}/revoke`, `POST /v1/pickup-plans/{studentId}/change-requests`). A test asserts the client has neither.
- `userOakRcc` (…3301) is not elevated. The harness asserts it lacks school_admin and exception_operator.
- No role switcher, narrative field, evidence registry, bay UI, or live-signal toggle.
- Screens never send `POST /v1/exceptions/{id}/resolve`, and Oak rcc_operator cannot. Synthetic data only.

## Residuals / follow-ups

- Architect: OpenAPI and the RG016 doc should be updated for resolution-proposals, secondary-review, the new approval body, and `sessionId` nullable.
- Product (Chandra): the fixed acknowledgement / reopen reason lists; where the closure reference id should come from (it is still required by the server but is not proof).
- `SECONDARY_APPROVAL_STALE` / `RESOLVER_IS_APPROVER` become HTTP-reachable only if a B1 resolution path is ever allowed.

## Rollback

Revert `91df875` and this handoff commit on `task/P2-044b-rcc-proposals`. No data, schema, seed, or API changes.

Readiness stage: **simulated** (local synthetic only).

Tip stamp: this handoff commit sits on top of implementation `91df875376b7282b925481c7b18281e623040522` (base `db972096f7d8672d29bcf53ad8568e3b6a60d855`). Not pushed.
