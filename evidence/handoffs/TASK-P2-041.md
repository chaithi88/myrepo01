# Engineering handoff

Task ID and requirement IDs: **TASK-P2-041** / RG-016 approved choices A2, B1, C3, D1, E1 (specs/03, specs/18; PRD-004). Contract only.
Author and reviewer: RG Architect (author); RG Coordinator (integrator review)
Repository branch and commit: `task/P2-041-rg016-contracts`
- Base: `eaf688462cddf3205e969dd151edc7153a8ff773` (`eaf6884`, main tip at start)
- Contract commit: `ea499f8e5d0cc0477277942cb2365ccf3cd34d5d` (`ea499f8`)
- This handoff is the following commit on the same branch. Not pushed.

Specification and contract revisions read: specs/03 (end of session dispositions), specs/18 (close body; retain route described but not previously in OpenAPI), existing OpenAPI for visit resolve, pickup-plan change-requests, delegation revoke. No new product policy beyond the approved choices.

## What is implemented

Local synthetic contracts and architecture docs only. No cloud-api, RCC, database, or seed changes. RG-016 is **not** closed. SEC-004 stays open. Simulated G1 unchanged.

## Contract paths

- `packages/contracts/openapi/openapi.yaml`
- `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md`
- `docs/architecture/EXCEPTIONS_CONTRACTS.md` (pointer; role matrix unchanged)
- `docs/architecture/ARCHITECTURE_STATUS.md`
- `packages/contracts/events/session-closed.payload.schema.json`
- `packages/contracts/events/session-reopened.payload.schema.json`
- `packages/contracts/events/exception-secondary-approved.payload.schema.json`
- Fixtures: `packages/contracts/fixtures/events/session-closed.event.json`, `session-reopened.event.json`, `exception-secondary-approved.event.json`
- `packages/contracts/scripts/validate-schemas.mjs` (fixture map only)

## OpenAPI routes

Paths omit `/v1` (servers already imply v1).

- `POST /sessions/{sessionId}/close` — `closeSession` — `school_admin` only
- `POST /sessions/{sessionId}/reopen` — `reopenSession` — `school_admin` only; separate audit
- `POST /exceptions/{exceptionId}/secondary-approvals` — `approveExceptionSecondaryReview`

Resolve, membership, and Oak seed roles are unchanged.

## Key schemas

- `CloseSessionRequest`, `UnresolvedCaseAcknowledgement`, `UnresolvedCaseAcknowledgementRecord`, `SessionClosureReport`, `CloseSessionResponse`, `StudentCloseDisposition`
- `ReopenSessionRequest`, `ReopenSessionResponse`
- `ExceptionResolutionAction`, `ExceptionActionStatus` (on `ExceptionCase.resolutionActions`)
- `SecondaryApprovalRequest`, `SecondaryApproval`, `SecondaryApprovalResponse`
- `ExceptionCase.delegationId` (link only, so invalid-QR resolve can target existing revoke)
- `MeResponse` description: no custody narrative

Events: `session.closed`, `session.reopened`, `exception.secondary_approved`.

## C3 actions

| Action | Status | Why |
|--------|--------|-----|
| `unreadable_plate` → `correct_misread_plate` | **blocked** | Requires approved evidence. No registry. Non-empty refs `EVIDENCE_REGISTRY_UNAVAILABLE`; empty/omitted `EVIDENCE_REQUIRED`. Visit resolve exists but must not be used to skip D1. |
| `mismatched_tag_plate` → `disassociate_false_observation` | **executable** | `POST /visits/{visitId}/resolve` using case `visitId`. Evidence refs omitted or empty. |
| `duplicate_active_visit` → `reconcile_duplicate_visit` | **blocked** | No reconcile-duplicate route. Visit resolve does not reconcile two active visits. `WORKFLOW_MISSING`. |
| `missing_student` → `retain_missing_student` | **blocked** | Specs/18 `POST /dismissals/{id}/retain` is not in OpenAPI. Not invented. `WORKFLOW_MISSING`. |
| `invalid_qr` → `reject_invalid_delegation` | **executable** (superseded: blocked in P2-041b) | `POST /delegations/{delegationId}/revoke`. `already_committed` must not change handoff or mark collected. |
| `late_parent` → `reschedule_pickup_method` | **executable** (superseded: blocked in P2-041b) | `POST /pickup-plans/{studentId}/change-requests` (and existing decide when that workflow already requires review). Cutoff rules unchanged. |
| `unknown_tag`, `changed_driver`, `custody_restriction`, `stalled_vehicle`, `overtaking`, `staff_disagreement` | **unsupported** | No C3 resolution action. B1 approval does not enable the two review types. |

`allowedResolutions` lists executable rows only.

## Preserved rules

- Resolve: **exception_operator only**. Not `rcc_operator`. Not `school_admin`.
- Membership writes: **school_admin only**.
- Oak `userOakRcc` seed not modified (stays `rcc_operator` + `pickup_staff`).
- No bay fields. No live-signal toggle. Forbidden resolutions stay out of the enum.
- Delegated RCC close/reopen disabled.
- D08 stays open. No custody narrative write. `restrictionDetail` on read is not authoritative for release.
- No push. No remotes used.

## Verification

`npm test -w @rideguard/contracts` → **31 pass / 0 fail**.
Artifact: `evidence/test-runs/2026-10-03-p2-041-rg016-contracts/validate-schemas.txt`.

## Known limitations

- Not implemented in cloud-api. Current cloud-api still treats a named secondary reviewer as the resolve gate (`SECONDARY_REVIEW`) and rejects non-empty evidence as `EVIDENCE_UNVERIFIED`. P2-041 withdraws the name gate and uses `EVIDENCE_REGISTRY_UNAVAILABLE` / `EVIDENCE_REQUIRED`. Backend must follow this contract later; this task does not patch cloud-api.
- Close does not add a reconciliation-report resource. The server must check visit and batch rows itself. `reconciliationReportId` is not proof.
- No evidence registry, so `correct_misread_plate` cannot succeed.

## Next owner

- **Coordinator:** integrate locally when ready. Do not push. Do not close RG-016.
- **Backend (later):** implement close, reopen, and secondary approval to this OpenAPI. Do not let `rcc_operator` resolve or close. Do not invent retain or an evidence registry in this wave.

## Readiness stage: **specified**

Contracts frozen for the approved RG-016 choices. Not implemented, not E2E, not field-approved. RG-016 remains open.
