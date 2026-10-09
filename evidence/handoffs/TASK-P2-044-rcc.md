# Engineering handoff

Task ID and requirement IDs: **TASK-P2-044**. Binds RCC Exceptions/Admin to the P2-042 RG-016 routes merged on main (A2 close/reopen, B1 secondary approval, C3 per-type map, D1, E1). **RG-016 is not complete and stays open.**
Author and reviewer: RG RCC (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/P2-044-rcc-real-routes`, base `2933d6045751cfd65c15953a53d61bafd03f2881` (main tip, "Merge P2-042 RG-016 session close, secondary approvals, C3 map (Backend)"). Implementation `cd498a0eb06bc6437a302aab08b2436a372c658c`.
How P2-043 was brought forward: it was already on main. `2933d60` contains `47c67fb` (the P2-043 tip) through merge `3ef2986`, so no cherry-pick or merge was needed. The P2-043 branch was not rewritten and nothing was amended.
Specification and contract revisions read on `2933d60`: `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md`, `packages/contracts/openapi/openapi.yaml`, `services/cloud-api/src/routes/register.ts`, `services/cloud-api/src/services/{sessionService,exceptionsService,visitService}.ts`, `services/cloud-api/test/session-close-resolution-p2-042.test.ts`, and `evidence/handoffs/TASK-P2-042.md`.

## Routes bound (quoted from the tip)

From `services/cloud-api/src/routes/register.ts` on `2933d60`:

- `'/v1/sessions/:sessionId/close'` (line 194). OpenAPI `/sessions/{sessionId}/close` → `operationId: closeSession`, "Close a dismissal session (school_admin only)".
- `'/v1/sessions/:sessionId/reopen'` (line 225). OpenAPI `/sessions/{sessionId}/reopen` → `operationId: reopenSession`, "Reopen a closed session (school_admin only, separate audit)".
- `'/v1/exceptions/:exceptionId/secondary-approvals'` (line 1542). OpenAPI `/exceptions/{exceptionId}/secondary-approvals` → `operationId: approveExceptionSecondaryReview`, "Authenticated secondary approval of a proposed resolution".
- `'POST /v1/visits/:visitId/resolve'` (line 334). OpenAPI `/visits/{visitId}/resolve`. Used with `{ expectedVersion, unknown: true }` only.
- `'POST /v1/dismissals/:dismissalId/hold'` (line 725). This route exists in cloud-api but has no OpenAPI path on this tip. RCC already called it before this slice. The P2-042 body adds optional `responsibleStaffId` (`sessionService.namedHoldStaff`).

Server behavior bound, from the service code:

- `closeSession`: `requireSchoolAdmin` → 403 `ROLE_DENIED`. Missing version is 409 `VERSION_REQUIRED`. Then 409 `STALE_VERSION`, `ALREADY_CLOSED`, `DISPOSITION_INCOMPLETE`, `HELD_STAFF_REQUIRED`, `RECONCILIATION_INCOMPLETE`, `ACKNOWLEDGEMENT_INCOMPLETE`. Body keys are `expectedVersion`, `reconciliationReportId` (uuid), and `unresolvedCaseAcknowledgements[{caseId, reasonForRemainingOpen, nextFollowUp}]`.
- `reopenSession`: school_admin only. Missing reason is 422 `REASON_REQUIRED`. 409 `STALE_VERSION`, `NOT_CLOSED`, `VERSION_REQUIRED`. Response has `closureReportUnchanged: true`, `replaysCommands: false`, `restoresConsumedAuthorizations: false`, `changesHandoffStatus: false`.
- `approveExceptionSecondary`: 403 `ROLE_DENIED` / `SELF_APPROVAL_FORBIDDEN`. 409 `NO_ELIGIBLE_REVIEWER`, `SECONDARY_REVIEW_NOT_APPLICABLE`, `STALE_VERSION`, `ALREADY_RESOLVED`, `VERSION_REQUIRED`. 422 `BREAK_GLASS_FORBIDDEN`, `EVIDENCE_REGISTRY_UNAVAILABLE`, `RESOLUTION_FORBIDDEN`, `RESTRICTION_DETAIL_FORBIDDEN`. 201 `approval.valid: true`, `authorizesResolution: false`, `c3Action: 'unsupported'`, `proposalDigest`. Prior approvals with a different digest are set `valid = 0, invalidated_at`.
- `ExceptionCaseDto.visitDisassociation` = `{ disassociationId, visitId, actorId, disassociatedAt, resolvesException: false } | null`. Visit DTO: `disassociated: boolean`, `disassociation: VisitDisassociationDto | null`.
- `WORKFLOW_TARGET_MISSING` (422) comes from `applyExecutableWorkflow` on the exception-resolve path for `mismatched_tag_plate`. That happens when there is no case visit, the visit is not in the session, or the visit is not detected/needs_resolution and has no recorded disassociation.

## What is implemented

- **Session close/reopen** (`apps/rcc/src/lib/sessionClose.ts`, `components/SessionClosePanel.tsx`, `hooks/useOpsWorkspace.ts`).
  - school_admin only. rcc_operator, exception_operator, pickup_staff, classroom_staff, and enhanced_verifier never send, because there is no delegated RCC close.
  - `expectedVersion` is the `version` from `GET /v1/sessions`. With no server version the UI shows `VERSION_REQUIRED` and does not send. The hook also refuses if the request version differs from the loaded session version.
  - The reconciliation report id is an operator-entered uuid. The client does not generate one; see the product-policy question below.
  - Each unresolved server case needs one acknowledgement chosen from fixed lists (`REMAINING_OPEN_REASONS`, `NEXT_FOLLOW_UPS`). The reopen reason is also a fixed list (`REOPEN_REASONS`). Reopen does not send without a reason (`REASON_REQUIRED`).
  - Every server code is shown by name: `DISPOSITION_INCOMPLETE`, `HELD_STAFF_REQUIRED`, `RECONCILIATION_INCOMPLETE`, `ACKNOWLEDGEMENT_INCOMPLETE`, `STALE_VERSION`, `VERSION_REQUIRED`, `ALREADY_CLOSED`, `NOT_CLOSED`, `IDEMPOTENCY_CONFLICT`. There is no automatic retry.
- **Secondary approval** (`lib/secondaryApproval.ts`, `components/SecondaryApprovalPanel.tsx`).
  - Shown only for `custody_restriction` and `staff_disagreement`. The signed-in actor is the approver; the body has no reviewer field. `evidenceIds: []` and `evidenceRevision: 'evidence:none'`.
  - The proposal is chosen from the six spec resolutions as a fixed list.
  - The UI pre-blocks `SELF_APPROVAL_FORBIDDEN` when `ownerUserId` equals the actor. Otherwise the server decides, and `SELF_APPROVAL_FORBIDDEN` / `NO_ELIGIBLE_REVIEWER` are shown by name.
  - A named reviewer is never shown as approval.
  - Invalidation is shown from the 201 fields `valid` and `proposalDigest`. A later approval with a different digest marks earlier rows "Invalidated" (`data-valid="false"`). Approval copy says it does not authorize resolution, does not make the type executable, and does not clear a hold.
- **mismatched_tag_plate** (`lib/c3Actions.ts`, `components/ExceptionCaseDetail.tsx`).
  - The control is labeled "Disassociate visit observation". It sends `POST /v1/visits/{visitId}/resolve` with the server visit version from `GET /v1/visits`.
  - After success the RCC reads `ExceptionCase.visitDisassociation` and shows "Visit observation disassociated (…). The exception is not resolved; it remains <status>." The case stays open. No control is offered when `visitDisassociation` is set or the visit reports `disassociated`.
  - `WORKFLOW_TARGET_MISSING` is shown with a visible reason, both when the target is missing locally and when a server code arrives (`explainTargetMissing`).
- **Intentionally blocked**: the code is shown (`resolution-code`), there is no enabled control, and no request is sent.
  - `unreadable_plate`: `EVIDENCE_REQUIRED · EVIDENCE_REGISTRY_UNAVAILABLE`.
  - `duplicate_active_visit`, `missing_student`, `invalid_qr`, `late_parent`: `RESOLUTION_ACTION_BLOCKED · WORKFLOW_MISSING`.
- **No resolution action** for `unknown_tag`, `changed_driver`, `custody_restriction`, `stalled_vehicle`, `overtaking`, `staff_disagreement`. These show `RESOLUTION_NOT_ALLOWED`.
  - Custody keeps the E1 minimum: "Release blocked" plus the owner. The B1 approval panel also renders there, without custody detail.
- **Hold**: `buildDismissalHoldBody` adds `responsibleStaffId` only when a uuid is supplied. `useLiveWorkspace.holdDismissal(d, reason?, responsibleStaffId?)` uses it. There is no staff picker yet, because the RCC has no staff-directory read; existing callers send no staff id, as before.
- The existing `decideExceptionResolve` refusal codes now match the server: `RESOLUTION_NOT_ALLOWED`, `RESOLUTION_ACTION_BLOCKED`, `EVIDENCE_REQUIRED`, plus the local `WORKFLOW_ROUTE`. They replace the P2-043 `NO_RESOLUTION_ACTION` / `WORKFLOW_MISSING`, and existing test assertions were updated to match. The outdated "close/reopen are contract-only" copy and `decideSessionClosure` were removed.

### Explicit non-claims

- **RG-016 stays open.** Nothing here marks it closed.
- No role switcher, no narrative or custody free-text field, no evidence registry, no bay UI, no live-signal toggle.
- Oak `userOakRcc` (`33333333-3333-4333-8333-333333333301`) is not elevated. The real-API test asserts it still lacks `school_admin` and `exception_operator`.
- Guardian-only `POST /v1/delegations/{id}/revoke` and `POST /v1/pickup-plans/{studentId}/change-requests` are never called. The client has no method for either, and a test asserts this.
- No edits to `services/cloud-api`, OpenAPI, or seed. No push. No PR. No cloud agent. Ports 4000 and 5173 were not used.
- `POST /v1/exceptions/{id}/resolve` is never sent by the UI. Resolve stays exception_operator only, and Oak rcc_operator cannot send it.

## Files changed

- `apps/rcc/src/api/client.ts`: adds `closeSession`, `reopenSession`, `approveSecondary`, and optional `responsibleStaffId` on `holdDismissal`.
- `apps/rcc/src/api/types.ts`: P2-042 DTO fields and request/response types.
- `apps/rcc/src/lib/sessionClose.ts` (new), `secondaryApproval.ts` (new), `holdBody.ts` (new), `c3Actions.ts`, `exceptions.ts`.
- `apps/rcc/src/components/SessionClosePanel.tsx`, `SecondaryApprovalPanel.tsx` (new), `ExceptionCaseDetail.tsx`, `ExceptionsWorkspace.tsx`, `AdminWorkspace.tsx`.
- `apps/rcc/src/hooks/useOpsWorkspace.ts`, `useLiveWorkspace.ts`.
- Tests:
  - New: `apps/rcc/src/lib/p2044Routes.test.tsx` (mocked) and `apps/rcc/realapi/p2044.realapi.test.ts` (real cloud-api).
  - Updated assertions: `c3Actions.test.tsx`, `exceptions.test.ts`, `exceptionBind.test.ts`, `exceptionAssign.test.tsx`.
- `evidence/handoffs/TASK-P2-044-rcc.md` and `evidence/test-runs/2026-10-09-p2-044-rcc-real-routes/SUMMARY.md`.

## How to run / exact verification

```bash
cd /workspace/rideguard-wt-rcc-p2044
npm run build -w @rideguard/rcc
npm test -w @rideguard/rcc                              # mocked + real-API
npx vitest run realapi --root apps/rcc                  # real-API only
```

The real-API file starts the cloud-api in-process (`buildApp(openCloudDb({ filePath: null, seed: seedSyntheticFixture }))`) on `127.0.0.1` port `0`, so the OS assigns an ephemeral port. It asserts the port is neither 4000 nor 5173. It does not need the shared demo.
- It lives in `apps/rcc/realapi/`, outside the RCC tsconfig `include: ["src"]`. Importing cloud-api sources there would otherwise pull them into the RCC `tsc` run, where RCC's `noUncheckedIndexedAccess` reports errors in unrelated cloud-api files.
- A one-off typecheck with `include: ["realapi","src"]` reported no errors in `realapi/` or `src/`.

## Observed results (2026-10-09 12:27 CDT)

- `npm run build -w @rideguard/rcc`: pass (tsc + vite build).
- `npm test -w @rideguard/rcc`: **16 files, 112 tests passed**. Before this slice there were 14 files and 86 tests. New: 20 mocked tests plus 6 real-API tests.

### Real-API tests (real cloud-api in-process, RCC `CloudApiClient`, signed synthetic Bearer + X-School-Id)

1. Harness: ephemeral port is not 4000 or 5173; `userOakRcc` roles unchanged.
2. Close/reopen:
   - The planner refuses `userOakRcc` (rcc_operator) and a test-local exception_operator. The server also returns 403 `ROLE_DENIED` to direct calls from those roles; that is a test-only defense-in-depth check.
   - Server 409 codes seen: `DISPOSITION_INCOMPLETE`, `HELD_STAFF_REQUIRED` after a hold with no staff, and `ACKNOWLEDGEMENT_INCOMPLETE`. A hold with optional `responsibleStaffId` echoes the id.
   - Close succeeds with a fixed-choice acknowledgement, and the case stays unresolved.
   - Reopen with a stale version returns `STALE_VERSION`. A planner reopen with no reason is blocked (`REASON_REQUIRED`). Reopen returns `reopened` with the unchanged/no-replay flags. A second reopen returns `NOT_CLOSED`.
3. Secondary approval:
   - The proposer is refused with `SELF_APPROVAL_FORBIDDEN` (403). A named reviewer records nothing.
   - A different exception_operator gets 201 with `valid: true`, `authorizesResolution: false`, and the case stays unresolved.
   - A school_admin approval with a changed proposal invalidates the first approval, in both the client ledger and the DB row. Stale version returns `STALE_VERSION`. The planner refuses Oak rcc_operator.
4. `NO_ELIGIBLE_REVIEWER` (409): other eligible memberships are deactivated test-locally and restored afterwards.
5. `mismatched_tag_plate`:
   - Run as `userOakRcc` (rcc_operator, allowed on visit resolve): create the case, then call `GET /v1/visits` for the version, then `POST /v1/visits/{id}/resolve` `unknown:true`.
   - The visit reports `disassociated: true`. `ExceptionCase.visitDisassociation` is set with `resolvesException: false`, and the status is **not resolved**. A second attempt is blocked locally.
6. `WORKFLOW_TARGET_MISSING` (422), mapped to a visible reason. To get the real server code, a test-local exception_operator calls `POST /v1/exceptions/{id}/resolve` directly on a case whose visit is `exited`; the UI never sends this. The case stays unresolved.

### Mocked tests (jsdom, `fetch` stubbed or pure planners), in `p2044Routes.test.tsx`

- Close/reopen planner role gating for 5 non-admin role sets. Server-version-only use and `VERSION_REQUIRED`. Reconciliation id and acknowledgement requirements. Free text is rejected. Reopen reason and `NOT_CLOSED`. All 409 codes are shown by name.
- Panel flow: an admin sends the server version; non-admins get disabled controls and no form. The client sends the close/reopen path with Bearer, X-School-Id, and Idempotency-Key, with no token in the URL.
- Secondary approval body shape. Blocks for self, role, type, version, evidence, and forbidden resolution. Error copy. Invalidation fold and its rendering. A named reviewer is not approval. The approve button is enabled only for a different eligible person. `NO_ELIGIBLE_REVIEWER` through the client.
- `visitDisassociation` wording and open status. `WORKFLOW_TARGET_MISSING` reason. Codes for the 5 blocked types with no enabled button. `RESOLUTION_NOT_ALLOWED` for the 6 unsupported types. No guardian-only route in the client.
- Hold body with an optional staff id, and the client hold body with and without it.

Real-API tests that were impractical: none of the required cases. Two real-API calls are test-only direct calls that the UI never makes: role-denied close/reopen sends, and the exception resolve used to observe `WORKFLOW_TARGET_MISSING`. They are labeled in the test.

## Gaps / awaiting implementation

- **Approval validity after reload.** The exception read (`GET /v1/exceptions[/{id}]`) does not return approvals or `valid` / `invalidated_at` on this tip, so the RCC shows invalidation only for approvals it received in the current session. A server read field is needed for a durable display.
- **Hold staff picker.** `responsibleStaffId` is supported in the client, hook, and body builder, but there is no UI picker because the RCC has no staff-directory read.
- **Reconciliation report id.** No reconciliation-report resource exists (contract: "This wave does not add a reconciliation-report resource"), so the admin must type a uuid.
- **Owner assignment.** The close requirement needs a named owner on unresolved cases. There is no owner-assign route in this contract; the real-API test sets the owner in the DB, as the P2-042 cloud-api test does.

## Product-policy questions

1. Where should the reconciliation report id come from, given that no report resource exists? Today it is operator-entered and is not proof.
2. Should approval history (valid/invalidated) be added to the exception read so the RCC can show it after reload?
3. Are the fixed acknowledgement and reopen reason lists acceptable, or does policy want a different closed set? Free text was avoided on purpose.

## Residuals

- `dismissal hold` has no OpenAPI path on this tip; it is bound to the cloud-api route only.
- `invalid_qr` / `late_parent` remain blocked: the server marks them `RESOLUTION_ACTION_BLOCKED` / `WORKFLOW_MISSING` because the routes are guardian-only. P2-042 records this as a deviation from the P2-041 contract.

## Rollback

Revert the implementation commit on `task/P2-044-rcc-real-routes`. No data, schema, seed, or API changes.

## Next owner

RG Coordinator: review and merge. Backend: approval read field, if accepted.

Readiness stage: **simulated** (local synthetic only).

Tip stamp: this handoff commit sits on top of implementation `cd498a0eb06bc6437a302aab08b2436a372c658c` (base `2933d6045751cfd65c15953a53d61bafd03f2881`). Not pushed.
