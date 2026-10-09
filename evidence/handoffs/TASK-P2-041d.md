# TASK-P2-041d: contract Backend P2-042b/d (B1 proposals, secondary-review read, event sessionId null) (Architect)

- Branch: `task/P2-041d-proposals-events-contract` (local only, D02: not pushed, no remotes).
- Worktree: `/workspace/rideguard-wt-architect` (node_modules symlinked from `/workspace/rideguard`, excluded via `info/exclude`).
- Base: `db972096f7d8672d29bcf53ad8568e3b6a60d855` (Backend `task/P2-042bd-events-and-b1-a2-fixes`). It contains P2-041c `31dd7fb` (checked with `git merge-base --is-ancestor`).
- Tip: the commit that adds this file (see `git log -1`).

Docs, OpenAPI, event schemas, fixtures, and the contract validation script only. No product code: nothing under `services/`, `apps/`, `database/`, or `packages/domain` was changed. No policy change. RG-016, SEC-004, and D08 stay open. Synthetic data only.

## Files changed

- `packages/contracts/openapi/openapi.yaml`
- `packages/contracts/events/exception-secondary-approved.payload.schema.json`
- `packages/contracts/events/exception-resolved.payload.schema.json`
- `packages/contracts/fixtures/events/exception-resolved.event.json` (adds the four const-false fields)
- `packages/contracts/fixtures/events/exception-secondary-approved.event.json` (server-owned `evidenceRevision` / digest values)
- `packages/contracts/fixtures/events/{exception-secondary-approved,exception-resolved}.no-session.payload.json` (new, positive)
- `packages/contracts/fixtures/events/{exception-secondary-approved,exception-resolved}.empty-session-id.invalid.payload.json` (new, negative)
- `packages/contracts/fixtures/responses/` new: `resolution-proposal.response.json`, `secondary-approval.response.json`, `secondary-approval-request.proposal-id.json`, `secondary-review.custody-approved.json`, `secondary-review.no-proposal.json`; negatives `secondary-approval-request.client-proposal.invalid.json`, `resolution-proposal-request.client-revision.invalid.json`, `resolution-proposal-request.forbidden-resolution.invalid.json`, `secondary-review.authorizes-resolution.invalid.json`
- `packages/contracts/scripts/validate-schemas.mjs`
- `packages/contracts/README.md`
- `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md`
- `evidence/test-runs/2026-10-09-p2-041d/*`, this handoff

## Routes (OpenAPI paths have no `/v1`)

New:
- `POST /exceptions/{exceptionId}/resolution-proposals`: `exception_operator` only. Request `ResolutionProposalRequest {expectedVersion, proposedResolution, evidenceIds?}`. 201 `ResolutionProposalResponse {proposal: ResolutionProposal, audit}` (audit action `exception_resolution_proposal`). Responses 400/401/403/404/409/422. Idempotency-Key required. No event.
- `GET /exceptions/{exceptionId}/secondary-review`: exception read roles (`exception_operator`, `rcc_operator`, `school_admin`). 200 `SecondaryReviewState`. Responses 401/403/404.

Changed:
- `POST /exceptions/{exceptionId}/secondary-approvals`: the body is now `{expectedVersion, proposalId}` (plus optional empty `evidenceIds`). Server-owned fields, check order, separation (proposer, creator, owner), 404/409/422 codes.
- `POST /exceptions/{exceptionId}/resolve`: B1 gate text as built. 403 adds `RESOLVER_IS_APPROVER`, 409 adds `SECONDARY_APPROVAL_STALE` (both unreachable this wave). Roles unchanged. Missing `expectedVersion` stays 422 `VALIDATION`.
- `POST /batches`, `POST /batches/{batchId}/stage`, `POST /batches/{batchId}/authorize-exit`: 409 `VISIT_DISASSOCIATED`.
- `POST /sessions/{sessionId}/close`: notes that reconciliation is computed in the transaction and that close is atomic. Codes unchanged.

## Schemas

- `SecondaryApprovalRequest`: required `[expectedVersion, proposalId]`. Removed `proposedResolution` and `evidenceRevision`. `evidenceIds` kept (D1, empty only).
- `SecondaryApproval`: adds required `proposalId` (uuid) and `proposalRevision` (integer ≥ 1).
- New: `ResolutionProposalRequest`, `ResolutionProposal`, `ResolutionProposalResponse`, `SecondaryReviewProposal`, `SecondaryReviewProposalHistoryItem`, `SecondaryReviewApproval`, `SecondaryReviewState`. All have `additionalProperties: false`, and `authorizesResolution` is const false where present.
- `ExceptionCase` is unchanged (no B1 fields).

## Error code → status → route

| Code | Status | Route |
|---|---|---|
| `PROPOSAL_SERVER_OWNED` | 422 | secondary-approvals (`proposedResolution`, `proposerUserId`, `proposalDigest` in body) |
| `EVIDENCE_REVISION_SERVER_OWNED` | 422 | secondary-approvals (`evidenceRevision`); resolution-proposals (`evidenceRevision`, `revision`, `proposalDigest`) |
| `PROPOSAL_NOT_FOUND` | 404 | secondary-approvals |
| `PROPOSAL_SUPERSEDED` | 409 | secondary-approvals |
| `SECONDARY_APPROVAL_STALE` | 409 | resolve (B1 gate; unreachable this wave) |
| `RESOLVER_IS_APPROVER` | 403 | resolve (B1 gate; unreachable this wave) |
| `VISIT_DISASSOCIATED` | 409 | POST /batches, /batches/{id}/stage, /batches/{id}/authorize-exit |
| `RECONCILIATION_INCOMPLETE` | 409 | close (already contracted; as-built note added) |
| `SELF_APPROVAL_FORBIDDEN` | 403 | secondary-approvals (proposer, creator, or owner; takes precedence over `NO_ELIGIBLE_REVIEWER`) |
| `NO_ELIGIBLE_REVIEWER` | 409 | secondary-approvals (practically unreachable) |
| `VERSION_REQUIRED` | 409 | resolution-proposals (new), plus close, reopen, secondary-approvals, memberships |
| `SECONDARY_APPROVAL_INVALID` | 409 | resolve gate; secondary-approvals (stored digest mismatch) |
| `RESOLUTION_FORBIDDEN` | 422 | resolution-proposals (forbidden or non-string), resolve |

## Events

- `exception.secondary_approved` and `exception.resolved`: `sessionId` is `anyOf [uuid string, null]`. `''` fails the uuid format. Positive null and negative `''` payload fixtures are validated.
- **Drift found and aligned:** Backend's real `exception.resolved` payload (captured from a mismatched_tag_plate resolve) carries `clearsCustodyRestriction`, `confirmsPhysicalHandoff`, `authorizesExit`, `marksCollected` (all false). The `db97209` schema rejected it (`additionalProperties: false`). These restate approved C3 policy, so they were added as required `const: false`. This is a tightening, not a loosening. Backend's P2-042b test did not cover `exception.resolved`.
- `session.closed`, `session.reopened`, `exception.secondary_approved`: no drift (Backend's P2-042b test validates the real payloads against these schema files and still passes).
- `exception.secondary_approved` does not carry `proposalId`/`proposalRevision`. Not added (not requested; the digest binds them).
- No proposal event, no `exception.assigned` event, no owner-assign route.
- **Known gap (documented only, envelope unchanged):** the outbox does not store `schemaVersion`, `occurredAt`, `source`, `actorId`, or `correlationId`. A session-less event also has NULL `session_id`, while the envelope requires a non-empty `sessionId`, so the null fixtures are payload-only.

## B1 sanity check: no contradictions

- The approval is bound to the server-stored `proposalId`, revision, and digest (which covers the evidence revision). A new proposal supersedes the old one and invalidates all approvals.
- No self-approval. Separation covers the proposer, the case creator, and the current owner. That is stricter than "different person" and consistent with B1. The resolver cannot be the sole independent approver. No break-glass. Eligibility is re-checked at resolve.
- `custody_restriction` and `staff_disagreement` still have no executable resolution. Resolve returns 422 `RESOLUTION_NOT_ALLOWED` before the gate, so the gate codes are unreachable this wave. A proposal on those types can name any of the six spec resolutions; that only stores a proposal and authorizes nothing.

## Unchanged (verified)

Resolve stays exception_operator only. Memberships and close/reopen stay school_admin only. Oak seed untouched, no bay fields, no signal writes. Forbidden resolutions stay out of the enum. D1/E1 unchanged. Retain stays blocked and there is no retain route. Resolve's missing `expectedVersion` stays 422 `VALIDATION`. The validator enforces several of these.

## Tests

| Command | Result |
|---|---|
| `npm test -w @rideguard/contracts` | passed=59 failed=0 (was 47) |
| `npm test -w @rideguard/cloud-api` (worktree root) | 248 tests, 61 suites, 248 pass, 0 fail |
| Scratch: real propose/approve/review responses (sql.js and PGlite) vs new OpenAPI schemas | all PASS (`evidence/test-runs/2026-10-09-p2-041d/real-response-validation.txt`; scratch test files deleted, not committed) |

## Open items (not contracted; for Coordinator and Chandra)

1. Owner assignment on an existing case: pending Chandra decision.
2. Whether handoff and Enhanced reserve/commit should reject a disassociated visit (Backend P2-042d item 4). Only batch create, stage, and authorize-exit are contracted.
3. Outbox envelope gap: assemble the envelope in a publisher, or add columns.
4. Retain stays blocked (pending decision).
5. Pre-existing doc drift, not changed: resolve with a missing `reason` returns 422 `REASON_REQUIRED`, but the resolve 422 text says `VALIDATION`.
6. RCC: two realapi tests fail on the Backend branch until RCC adopts propose-then-approve (per Backend handoff). This needs a product change by RCC, now that the contract exists.
7. Pinning `evidenceRevision`/`proposalDigest` patterns (Backend suggestion) was not done; it was not requested.

## Follow-up (Coordinator ruling)

- Resolve with missing, non-string, or blank `reason` is frozen as 422 `REASON_REQUIRED`, matching `exceptionsService.requireReason`. Missing `expectedVersion` on resolve stays 422 `VALIDATION`. Contracts 59/59.
