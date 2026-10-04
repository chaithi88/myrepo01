# Engineering handoff

Task ID and requirement IDs: **TASK-P2-043** — bind existing RCC Exceptions/Admin to the frozen P2-041 map (A2, B1, C3, D1, E1). **RG-016 is not complete.**
Author and reviewer: RG RCC (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/P2-043-rcc-blocked-actions` — base `03a396f06e5a7c037580f2032d48c11f3611667a`. Implementation `18703c6ae9c79136dd1d7a1a58fb1cd6861b3dc5`.
Specification and contract revisions read: `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md` and OpenAPI on tip `03a396f` (Merge P2-041 RG-016 contracts). Cloud-api route table on that same tip, read only. `docs/design/screens/rcc-exceptions.md` was not used to loosen the frozen map.

## Frozen contract (quoted)

From `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md` on `03a396f`:

> Contract only. Local synthetic data. **RG-016 is not closed.**

C3 rows bound as written there:

- `unreadable_plate` / `correct_misread_plate` — **blocked**. D1 rejects non-empty refs (`EVIDENCE_REGISTRY_UNAVAILABLE`) and empty or omitted refs (`EVIDENCE_REQUIRED`). No registry.
- `mismatched_tag_plate` / `disassociate_false_observation` — **executable** via `POST /visits/{visitId}/resolve` (unknown / not a selected-vehicle association).
- `duplicate_active_visit` / `reconcile_duplicate_visit` — **blocked**. `blockCode` `WORKFLOW_MISSING`.
- `missing_student` / `retain_missing_student` — **blocked**. `POST /v1/dismissals/{id}/retain` is absent. `blockCode` `WORKFLOW_MISSING`.
- `invalid_qr` / `reject_invalid_delegation` — contract says executable via `POST /delegations/{delegationId}/revoke`.
- `late_parent` / `reschedule_pickup_method` — contract says executable via existing pickup-plan change requests.
- `unknown_tag`, `changed_driver`, `custody_restriction`, `stalled_vehicle`, `overtaking`, `staff_disagreement` — **unsupported**. No C3 resolution action. B1 does not add one.

## What is implemented

- Exceptions detail follows that map. Blocked rows show the code and do not render an enabled control. Unsupported types have no resolution control at all (not a disabled copy of a named action).
- The only request this client will send for a C3 action is `POST /v1/visits/{visitId}/resolve` with `{ expectedVersion, unknown: true }` and no evidence refs, and only for `mismatched_tag_plate` when `visitId` is present and the signed role is `rcc_operator` or `exception_operator` (the running `VISIT_RESOLVE_ROLES`). A missing visit id stays `WORKFLOW_TARGET_MISSING`. Success copy does not mark the exception resolved, clear a hold, or mark a student collected.
- `POST /v1/exceptions/{id}/resolve` is not sent for any catalog type. Oak `rcc_operator` still cannot send it. Resolve permission on that route stays `exception_operator` only, and this slice does not use that route to paper over a blocked C3 action.
- `invalid_qr`: `POST /v1/delegations/{delegationId}/revoke` is on this tip and is implemented, but `DELEGATION_MUTATION_ROLES` is guardian only. The RCC screen shows that gap and does not send.
- `late_parent`: `POST /v1/pickup-plans/{studentId}/change-requests` is on this tip and is guardian-only, so it is not available to RCC. No late-parent endpoint was added. The control stays blocked.
- Close and reopen: school_admin is the only actor in the contract. `rcc_operator` is `ROLE_DENIED` and the buttons stay disabled. The running `POST /v1/sessions/{id}/close` still allows `rcc_operator` and is not the P2-041 body. `POST /v1/sessions/{id}/reopen` is not registered in cloud-api. This screen sends neither.
- Secondary approval: naming a reviewer is not approval. `POST /v1/exceptions/{id}/secondary-approvals` is contracted and not implemented in cloud-api. No typed-name approval control.
- Custody (`E1`) shows only "Release blocked" and the responsible owner. No narrative field, no evidence registry, no role switcher.
- Acknowledgement copy does not say a hold is cleared, a case is resolved, or a student is collected.

### Explicit non-claims

- **RG-016 stays open.** This slice does not close it.
- **No role switcher.** Oak `userOakRcc` (`33333333-3333-4333-8333-333333333301`) is not granted `exception_operator`. Seed was not edited.
- Did not edit `services/cloud-api` or OpenAPI. Did not push. Did not open a PR. Did not call ports 4000 or 5173.

## Files changed

- `apps/rcc/src/lib/c3Actions.ts`, `c3Actions.test.tsx`, `exceptions.ts`, `exceptions.test.ts`
- `apps/rcc/src/lib/exceptionBind.test.ts`, `exceptionAssign.test.tsx`, `auditTrail.test.ts`
- `apps/rcc/src/components/ExceptionCaseDetail.tsx`, `SessionClosePanel.tsx`, `ExceptionsWorkspace.tsx`, `AdminWorkspace.tsx`
- `apps/rcc/src/hooks/useOpsWorkspace.ts`, `apps/rcc/src/api/client.ts` (`resolveVisitUnknown` only)
- `evidence/test-runs/2026-10-04-p2-043-rcc-blocked-actions/`
- `evidence/handoffs/TASK-P2-043-rcc.md`

## How to run / exact verification

```bash
cd /workspace/rideguard-wt-rcc-p2043
git rev-parse HEAD
npm run build -w @rideguard/rcc
npm test -w @rideguard/rcc
```

Do not start the shared demo on port 5173. Do not call port 4000 for this task.

## Observed results (2026-10-04 00:14 CDT / America/Chicago)

- `npm run build -w @rideguard/rcc`: **PASS**
- `npm test -w @rideguard/rcc`: **PASS** — 14 files / **86** tests
- Evidence: `evidence/test-runs/2026-10-04-p2-043-rcc-blocked-actions/`

## Screens left blocked

1. Unreadable plate — `EVIDENCE_REGISTRY_UNAVAILABLE` and `EVIDENCE_REQUIRED`. No evidence registry.
2. Duplicate active visit — `WORKFLOW_MISSING`.
3. Missing student — `WORKFLOW_MISSING` (`POST /v1/dismissals/{id}/retain` absent).
4. Invalid QR — revoke route exists but is guardian-only, so RCC does not send.
5. Late parent — pickup-plan change request is not available to RCC. No new endpoint.
6. Unknown tag, changed driver, custody restriction, stalled vehicle, overtaking, staff disagreement — no resolution action.
7. Session close and reopen — contracted for school_admin only; not sent, because the running close is the older RCC-capable handler and reopen is not registered.
8. Secondary approval — contracted route not implemented. A named reviewer is not shown as approval.

## P2-042

Not a separate merged contract. P2-041 on `03a396f` is the frozen map this UI uses. Cloud-api was not changed.

## Product-policy questions

None. The frozen document is the map. Where the running role gate is narrower than the contract row (delegation revoke, pickup-plan create, session close), the control stays blocked instead of calling a route the signed RCC actor must not use.

## Residuals

1. RG-016 remains open.
2. No live smoke against cloud-api.
3. Visit resolve does not write an exception success audit. The case is not marked resolved by this client.

## Rollback

- Revert the branch commits on `task/P2-043-rcc-blocked-actions`.

## Next owner

- **RG Coordinator** for integrate. Do not treat this bind as RG-016 done.

## Readiness stage

**simulated** — local RCC client and unit tests with mocked fetch. Not field-tested. Not a :5173 or :4000 demo.

## Tip stamp

Implementation `18703c6ae9c79136dd1d7a1a58fb1cd6861b3dc5`. This stamp commit records that SHA. RG-016 is not complete. No role switcher. Oak RCC is not granted `exception_operator`.
