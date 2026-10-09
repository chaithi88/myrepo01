# Engineering handoff

Task ID: **TASK-P2-048c**. Binds the RCC to the P2-048a contract and P2-048b server for exception owner assign/reassign, and shows `VISIT_DISASSOCIATED` on the RCC handoff call. **RG-016 and SEC-004 stay open.**
Author and reviewer: RG RCC (implementer); reviewer: RG Coordinator.
Branch: `task/P2-048c-rcc-owner-assign` in worktree `/workspace/rideguard-wt-rcc-p2048c`.
Base: main `a505fece8634a7dff10830d40f7bece8bb8f161c` ("Merge task/P2-048b-disassoc-owner …").
- Verified: `git merge-base --is-ancestor a505fec main` succeeds, and a505fec contains P2-044b `048baef`.
- Main has since advanced to `8bbcf59` (P2-051b CI postgres-integration migrate path, CI/infra only). This branch is cut from a505fec as instructed and was not rebased.

Implementation: `4d5fa5a36703c41c7861ab86d14e59fe04211466`, then follow-up `b3f22ac6c84419d2b91a430eada4881968c88744` (Coordinator change: owner reason is free text). These are new commits on top of `cf15baf`; nothing was amended or rebased.

Sources read on a505fec:
- `packages/contracts/openapi/openapi.yaml` (`/exceptions/{exceptionId}/owner`, `AssignExceptionOwnerRequest`, `ExceptionOwnerAssignment`, `AssignExceptionOwnerResponse`, `/memberships`, `/me`);
- `services/cloud-api/src/routes/register.ts`, `auth/roles.ts`, `auth/actor.ts`, `services/exceptionsService.ts`, `services/visitService.ts`;
- `services/cloud-api/test/disassoc-owner-p2-048b.test.ts`;
- `evidence/handoffs/TASK-P2-048a.md` and `TASK-P2-048b.md`.

## Routes and codes bound (quoted)

- OpenAPI `/exceptions/{exceptionId}/owner` → `operationId: assignExceptionOwner`, "Assign or reassign the exception owner (school_admin or exception_operator)".
  - cloud-api: `'/v1/exceptions/:exceptionId/owner'` (register.ts line 1614, `route = 'POST /v1/exceptions/:exceptionId/owner'`), `requireRole(actor, EXCEPTION_OWNER_ASSIGN_ROLES)` (roles.ts line 137: school_admin, exception_operator), then `requireIdempotencyKey`, then `beginIdempotentOrConflict`.
  - Request `AssignExceptionOwnerRequest` `{expectedVersion (integer ≥1), ownerUserId (uuid), reason (string, minLength 1, "Not custody text")}`, `additionalProperties: false`. Header `Idempotency-Key`.
  - Codes:
    - 403 `ROLE_DENIED`; 404 `NOT_FOUND`;
    - 409 `VERSION_REQUIRED`, `STALE_VERSION`, `IDEMPOTENCY_CONFLICT`;
    - 422 `OWNER_NOT_ELIGIBLE` ("owner is not an active staff member with a staff membership at this school"), `REASON_REQUIRED`, `VALIDATION`;
    - 400 `IDEMPOTENCY_KEY_MISSING` / `BAY_FORBIDDEN`.
  - 200 `{exception, assignment, audit}`.
    - `assignment.grantsRoles`, `grantsReleaseAuthority`, and `permitsSelfSecondaryApproval` are const `false`.
    - Audit action `exception_owner_assign`, `entityType exception_case`; `beforeState` is the previous owner and `afterState` the new owner.
  - Replay (P2-048b): the same key and body return the stored response; the same key with a different body is 409 `IDEMPOTENCY_CONFLICT`. Errors are not stored, because `completeIdempotent` runs only on success.
- `POST /v1/dismissals/{dismissalId}/handoff` (register.ts line 654, `HANDOFF_ROLES = [pickup_staff]`). P2-048a/b add 409 `VISIT_DISASSOCIATED` ("the visit has a recorded disassociation", `visitService.assertVisitNotDisassociated`, line 784). A rejection writes nothing. No re-link workflow exists, so the visit stays blocked permanently (P2-048b).
- **Staff read source:** a505fec has **no** route that lists same-school active staff.
  - The GET routes are `/v1/me`, sessions, visits, batches, dismissals, relationships, invitations, parent/pickup/delegation reads, imports, exceptions, secondary-review, and audit-events. `/memberships` is POST-only (`assignMembershipRoles`).
  - The owner contract names no read source. The RCC did not invent one.
  - The only person the RCC can confirm as active same-school staff is the **signed-in user**, via `GET /v1/me`. `resolveActor` (auth/actor.ts) refuses a deactivated user or a deactivated or missing membership at `X-School-Id`.
  - The owner picker therefore offers **"Me"** only. Every other staff choice is **visibly blocked** with the gap explained.

## What is implemented

1. **Owner assign/reassign** (`lib/ownerAssign.ts`, `components/OwnerAssignPanel.tsx`, `hooks/useOpsWorkspace.ts assignOwner`). It is shown in the exception detail, in both the custody (E1) branch and the general branch.
   - **Roles:** the control appears only for school_admin and exception_operator. rcc_operator and all other roles see `Owner: <name>` read-only, with "Only school_admin or exception_operator can assign or reassign the owner… No request will be sent." They get no select, button, or input.
   - **Owner choices:** `ownerChoicesFromMe(me, schoolId)` returns the signed-in user only when their membership at this school holds a staff role. A visible line reads "Other staff: blocked. No contracted same-school staff list exists on this build…". The planner refuses any id that was not offered (`OWNER_NOT_OFFERED`).
   - **Reason (follow-up `b3f22ac`):** the fixed list of five reasons was dropped, because fixed reason lists are an unapproved product policy (Coordinator). The reason now follows the contract's shape: a required free-text string.
     - It is a single-line `<input type="text">` (`owner-reason`), not a textarea or narrative area.
     - Helper text, exactly: "Operational reason only, no custody details" (E1), linked with `aria-describedby`.
     - Blank or whitespace-only input is not sent. The panel shows `REASON_REQUIRED: A reason is required. A blank or spaces-only reason is not accepted.`, and the server's 422 `REASON_REQUIRED` is shown the same way.
     - **Length limit: none.** `AssignExceptionOwnerRequest.reason` is `type: string, minLength: 1` with no `maxLength`; openapi.yaml contains no `maxLength` at all. The server validator `exceptionsService.requireReason` has no length check. The RCC therefore enforces no limit and puts no `maxlength` on the input (`OWNER_REASON_MAX_LENGTH = null`). Fastify's default request body limit is a transport limit, not a contract rule, so it was not mirrored.
     - **Trimming: none.** `requireReason` rejects a non-string or `value.trim().length === 0`, but returns and stores the original untrimmed value. The RCC matches that: it checks `reason.trim().length === 0` to block, and otherwise sends the text exactly as typed. The real-API test confirms that a padded reason comes back unchanged in `assignment.reason`, the response audit, the `audit_event` row, and `GET /v1/audit-events`.
   - **Body:** exactly `{expectedVersion, ownerUserId, reason}`. `expectedVersion` is the server `ExceptionCase.version`; with no valid version the planner shows `VERSION_REQUIRED` and does not send. Reassigning to the current owner is blocked locally (`ALREADY_OWNER`), and derived (non-server) rows are blocked (`NOT_SERVER_CASE`).
   - **Idempotency-Key mechanism:** `nextOwnerAttempt` creates one `Idempotency-Key` (`exception-owner-<uuid>`) per submit attempt. The attempt fingerprint is case id + expectedVersion + ownerUserId + the free-text reason as typed, so any edit to the reason, including whitespace, starts a new attempt with a new key.
     - A retry of the same open attempt reuses the key, so the server replays its stored 200 and writes nothing twice.
     - The attempt stays open only after a transport failure (`OFFLINE`, status 0) or a 5xx (`ownerAttemptRetryable`).
     - Any definitive answer (2xx, 4xx, 409) closes it, and the next submit gets a new key. After `STALE_VERSION` a refresh changes the version, so the body changes and a new key follows.
     - `CloudApiClient.assignExceptionOwner(id, body, idempotencyKey)` takes the key from the caller and sends it as the `Idempotency-Key` header.
   - **Codes in plain words** (via the shared `explainServerCode`, shown as `CODE: words (server message)`): `STALE_VERSION`, `VERSION_REQUIRED`, `OWNER_NOT_ELIGIBLE`, `REASON_REQUIRED`, plus `IDEMPOTENCY_CONFLICT`, `ROLE_DENIED`, `NOT_FOUND`, `IDEMPOTENCY_KEY_MISSING`. A transport or 5xx failure adds "Retrying this same assignment reuses the same Idempotency-Key."
   - **No authority from ownership:** a fixed line in the panel says "Ownership does not grant release authority, roles, or self-approval: the owner cannot approve this case’s secondary review. Assigning an owner does not resolve the case, clear a hold, or confirm handoff."
   - **Success:** the panel shows "Owner is now <ownerName> (<newOwnerUserId>); previous owner <id|none>. Case version <n>." from the returned `exception` and `assignment`. The returned server `audit` row is appended to the existing Exceptions audit strip (deduped by `auditId`), and the workspace refreshes.
2. **Handoff `VISIT_DISASSOCIATED`** (`lib/handoffBlock.ts`, `hooks/useLiveWorkspace.ts`, `components/BatchCard.tsx`, `App.tsx`).
   - **Every handoff call site in apps/rcc:** there is exactly one. `CloudApiClient.handoff` (`POST /v1/dismissals/{id}/handoff`) is called only from `useLiveWorkspace.advanceDismissalToHandover`, which the BatchCard "Advance handoff (sim)" chip triggers. That call now goes through `handoffOrBlock`.
     - apps/rcc calls no reserve-release or commit-consumption.
     - `confirmPhysicalHandoff` is not in the P2-048a list and is unchanged.
   - A 409 `VISIT_DISASSOCIATED` from handoff becomes a `HandoffVisitDisassociatedError`. It is shown as: "VISIT_DISASSOCIATED: Handoff refused: the visit observation for this student was disassociated. That is a visit-observation disassociation, not an exception resolution, and any exception stays as it is. Handoff and authorization state are unchanged. There is no re-link workflow, so this visit stays blocked for handoff."
     - It is not a version conflict, so there is no "refresh and retry" banner and nothing is retried.
     - The refusal is kept per dismissal and shown beside it (`handoff-blocked-<dismissalId>`).
   - BatchCard also pre-blocks from the server visit read (`VisitDto.disassociated: true`). It shows the same block text and disables "Advance handoff" when the next step is the handoff itself (`ready_for_pickup`).
   - **No re-link action** was added anywhere, and a test asserts no re-link control or client method exists.
   - The shared `VISIT_DISASSOCIATED` copy now also says the visit cannot be handed off and that no re-link workflow exists.

Unchanged: screens never send `POST /v1/exceptions/{id}/resolve` (`decideExceptionResolve` is always `send:false`). There is no role switcher, narrative field, evidence registry, bay UI, or live-signal toggle.

## Tests

Totals after follow-up `b3f22ac`: **179 = 21 real-API + 158 mocked**. After `4d5fa5a` it was 176 = 20 + 156; the baseline at a505fec was 145 = 12 + 133. Build passes. All pre-existing tests are unchanged and green.

### Real-API (`apps/rcc/realapi/p2048c.realapi.test.ts`, 9 tests; in-process cloud-api at a505fec, `127.0.0.1:0`)

All reasons are synthetic operational free text. The fixed-list assertions were removed.

1. Harness: the port is ephemeral, not 4000 or 5173, and `userOakRcc` roles are exactly the seeded `rcc_operator` + `pickup_staff`.
2. **school_admin assigns** (self, from `GET /v1/me`, via planner + client + attempt key). The response shows the owner, a version bump, `previousOwnerUserId:null`, and all three grants `false`. The audit is `exception_owner_assign` / `exception_case` with the after-state and reason.
   - **exception_operator reassigns** (self): `previousOwnerUserId` is the admin and the audit before/after states match. The case is not resolved. Both audit rows appear in `GET /v1/audit-events`.
   - The admin's old plan, re-sent, gets 409 **`STALE_VERSION`** and is shown in plain words. The owner is unchanged.
2a. **Free-text reason (follow-up):**
   - Whitespace-only and empty reasons are blocked by the planner (`REASON_REQUIRED`).
   - A padded free-text reason `'  Covering lane 2 during the afternoon rush  '` assigns successfully and is stored untrimmed in the assignment, the audit response, the `audit_event` row, and `GET /v1/audit-events`.
   - A 1,000+ character reason is accepted by the server, confirming that no length limit exists.
3. **rcc_operator**: `canAssignOwner` is false and the planner returns `ROLE_DENIED`. A **TEST-ONLY** raw call gets 403 `ROLE_DENIED`, and the owner and version are unchanged.
4. **`REASON_REQUIRED`**: the planner blocks blank reasons. **TEST-ONLY** raw calls with `''`, `'   '`, `'\t\n '`, a non-string (`42`), and a missing reason get 422 `REASON_REQUIRED`.
   - **`VERSION_REQUIRED`**: the planner blocks a missing version. A **TEST-ONLY** raw call without `expectedVersion` gets 409 `VERSION_REQUIRED`.
   - The version is unchanged.
5. **`OWNER_NOT_ELIGIBLE`**: other-school (Pine) staff, an inactive Oak membership, a guardian-only user, and an unknown uuid are never offered (`OWNER_NOT_OFFERED`). **TEST-ONLY** raw calls get 422 `OWNER_NOT_ELIGIBLE`. The inactive and Pine users cannot even read `GET /v1/me` at Oak.
6. **Idempotency replay**: a same-attempt retry reuses the key and returns the identical stored 200 (same `auditId`, version, and assignment). There is exactly one audit row and one version bump. A **TEST-ONLY** call with the same key and a different body gets 409 `IDEMPOTENCY_CONFLICT`. A closed attempt gets a new key.
7. **Handoff `VISIT_DISASSOCIATED`**: a real disassociation via `POST /v1/visits/{id}/resolve` unknown:true (userOakRcc, unchanged), then a dismissal in `ready_for_pickup`.
   - `handoffOrBlock(rcc, …)`, the exact function the RCC hook uses, throws `HandoffVisitDisassociatedError` with the visit-observation / not-exception-resolution / no-re-link / stays-blocked text.
   - The dismissal state, version, and `releaseCommitId` are unchanged. The visit read shows `disassociated:true`, which drives the pre-block text. A second attempt is still blocked.
8. A normal visit still hands off through the same helper (`release_authorized`).

Existing `p2044.realapi.test.ts` (12) unchanged and passing.

### Mocked (`src/lib/p2048cOwnerHandoff.test.tsx`, 25 tests)

- Owner choices: from `/v1/me` only, with staff role and same school.
- Planner: exact body for admin and operator; refusal for 5 other role sets; the 10 block cases (derived, offline, version null/0, no owner, not offered, already owner, empty / spaces / tab-newline reason).
- Free-text reason: any non-blank text is sent exactly as typed (padded text kept); `''`, `' '`, `'\t'`, `'\n  '` give `REASON_REQUIRED` with plain words; no length limit (`OWNER_REASON_MAX_LENGTH` is null and a 2,000-character reason sends).
- Attempt key: reuse and new-key rules, including a new key when only the reason's whitespace changes; retryable only for transport/5xx.
- Readable codes: 7 codes with the code first.
- Success text.
- Panel: rcc read-only with no controls; admin flow (grants-nothing copy, visible picker gap, reason is one single-line text input with no `maxlength`, no textarea, only the owner select, helper text exactly "Operational reason only, no custody details", whitespace-only reason keeps the button disabled with `REASON_REQUIRED` and nothing sent, free text enables it, onAssign gets the typed reason); result line.
- Client: path, method, caller key as the `Idempotency-Key` header, Bearer, X-School-Id, no token in URL, exact body; 422 surfaced.
- Handoff: `handoffOrBlock` maps 409 `VISIT_DISASSOCIATED` and passes `STALE_VERSION` through; `handoffBlockText` rules.
- BatchCard: block shown and Advance disabled for a disassociated visit or a server refusal; a normal visit is unaffected; no re-link button.
- Client source: no re-link method and no guardian routes.

### Codes: real vs mocked

| Code | Real-API | Mocked |
|---|---|---|
| ROLE_DENIED (owner, rcc_operator) | yes (TEST-ONLY raw) | yes |
| STALE_VERSION (owner) | yes | yes |
| VERSION_REQUIRED (owner) | yes (TEST-ONLY raw) | yes (planner + copy) |
| REASON_REQUIRED | yes (TEST-ONLY raw: empty, spaces, tab/newline, non-string, missing; UI blocks whitespace-only) | yes |
| OWNER_NOT_ELIGIBLE | yes (TEST-ONLY raw: other-school, inactive, guardian-only, unknown) | yes |
| IDEMPOTENCY_CONFLICT | yes (TEST-ONLY raw) | yes (copy) |
| Idempotent replay (stored 200) | yes | yes (key rules) |
| VISIT_DISASSOCIATED (handoff) | yes (RCC client path) | yes |
| NOT_FOUND, IDEMPOTENCY_KEY_MISSING | no: the RCC always sends the key and only server case ids; covered by P2-048b server tests | yes (copy) |

## Supported / intentionally blocked / awaiting (rows changed by this slice)

| Item | Before (P2-044b) | Now |
|---|---|---|
| Owner assignment | Awaiting (no contract) | **Supported** for school_admin / exception_operator: assign/reassign to **self** (contracted read `GET /v1/me`), required free-text reason (no length limit, untrimmed, E1 helper text), server version, attempt-scoped Idempotency-Key |
| Owner picker (other staff) | n/a | **Awaiting / visibly blocked**: no contracted same-school staff read route on a505fec |
| Owner for rcc_operator / others | n/a | **Intentionally blocked**: read-only display, nothing sent |
| Handoff of a disassociated visit | not handled | **Intentionally blocked**: server 409 `VISIT_DISASSOCIATED` shown as visit-observation disassociation; pre-blocked from `VisitDto.disassociated`; no re-link (none exists) |
| Hold `responsibleStaffId` picker | Awaiting staff read | **Still awaiting**, for the same reason (no staff read route) |

Other rows (session close/reopen, propose, secondary approval, secondary-review read, and the 12 exception types) are unchanged from P2-044b.

## Files changed (implementation `4d5fa5a`)

- Follow-up `b3f22ac`: `apps/rcc/src/lib/ownerAssign.ts`, `components/OwnerAssignPanel.tsx`, `lib/serverCodes.ts` (neutral `REASON_REQUIRED` words), `lib/p2048cOwnerHandoff.test.tsx`, `realapi/p2048c.realapi.test.ts`.
- New: `apps/rcc/src/lib/ownerAssign.ts`, `apps/rcc/src/lib/handoffBlock.ts`, `apps/rcc/src/components/OwnerAssignPanel.tsx`
- Modified: `apps/rcc/src/api/client.ts` (`assignExceptionOwner`), `apps/rcc/src/api/types.ts` (owner request/response types), `apps/rcc/src/lib/serverCodes.ts` (owner codes, handoff copy), `apps/rcc/src/components/ExceptionCaseDetail.tsx`, `ExceptionsWorkspace.tsx`, `BatchCard.tsx`, `apps/rcc/src/App.tsx`, `apps/rcc/src/hooks/useOpsWorkspace.ts`, `useLiveWorkspace.ts`
- Tests (new): `apps/rcc/realapi/p2048c.realapi.test.ts`, `apps/rcc/src/lib/p2048cOwnerHandoff.test.tsx`
- Evidence (this commit): this file and `evidence/test-runs/2026-10-09-p2-048c-rcc-owner-assign/{SUMMARY.md,build.txt,test.txt,realapi.txt}`

## How to run

```bash
cd /workspace/rideguard-wt-rcc-p2048c     # node_modules from /workspace/rideguard via temporary symlinks (not committed)
npm run build -w @rideguard/rcc
npm test -w @rideguard/rcc                # 179
npx vitest run realapi --root apps/rcc    # 21
```

## Confirmations / non-claims

- **RG-016 and SEC-004 stay open.** Nothing here marks either closed.
- No push, no PR, no cloud agent. Ports 4000 and 5173 were untouched (the tests assert an ephemeral port).
- No edits to cloud-api, OpenAPI, seed, or packages. Only `apps/rcc`, RCC tests, and evidence were edited. The server was not weakened and no permission was broadened.
- No guardian-only route (`POST /v1/delegations/{id}/revoke`, `POST /v1/pickup-plans/{studentId}/change-requests`).
- `userOakRcc` (…3301) was not changed or elevated (asserted).
- No role switcher, narrative field, evidence registry, or **re-link action**.
- Screens never send exception resolve. Synthetic only.

## Follow-ups / questions

1. **Staff read route** (Architect/Backend): a contracted same-school active-staff read is needed before the owner picker (and the hold `responsibleStaffId` picker) can offer anyone but the signed-in user.
2. Resolved by the Coordinator: there is no fixed owner-reason list. The reason is free text per the contract. If a length limit is wanted, it needs a contract change first; none exists today.
3. P2-048a open questions remain undecided upstream: assignment on a resolved case, and confirm-physical-handoff on a disassociated visit. The RCC adds no behavior for either.

## Rollback

Revert `b3f22ac`, `4d5fa5a`, and the handoff commits. No data, schema, seed, or API changes.

Readiness stage: **simulated** (local synthetic only).

Tip stamp: this handoff update commit sits on top of follow-up implementation `b3f22ac6c84419d2b91a430eada4881968c88744`, which is on top of `cf15baf` → `4d5fa5a` (base `a505fece8634a7dff10830d40f7bece8bb8f161c`). Not pushed. Nothing amended or rebased.
