# TASK-P2-042d: Security P2-042c B1/A2 gaps and RCC P2-044 gaps (Backend)

- Branch: `task/P2-042bd-events-and-b1-a2-fixes` (shared with P2-042b). Local only, not pushed, not merged.
- Worktree: `/workspace/rideguard-wt-backend-p2042b`
- Parent: `adac5e03b017986d522eb26ccdceaee6cf476004` (main with RCC P2-044; contains `1c4b32c` P2-041c and `0198d6f`)
- Commits:
  - `62ca5d7d30c5de4c06afd1f05f4bd5f11b55b36c` covers B1 proposal, separation, revision, ordering; A2 atomicity; disassociated visit; migration 0014
  - `88063bde86c62e072349e9cc42cb47a14cd52f20` covers the approval-state read, plus reconciliation, VERSION_REQUIRED, and P2-041c response tests
- Tip: the last handoff commit on the branch.

No new policy. No role change. userOakRcc unchanged. No exception_operator in Oak seed. retain_missing_student stays blocked. No staff routing through guardian-only endpoints. I did not build content filtering for obs d (known residual). Live demo, ports, seed, and migrations untouched. RG-016 open, SEC-004 open, G1 unchanged.

## Item status

| # | Item | Status |
|---|---|---|
| 1 | B1 proposal and separation (obs a) | **Fixed.** New `POST /v1/exceptions/{id}/resolution-proposals` stores the proposal (`exception_resolution_proposal`) with its proposer. It is `exception_operator` only, the role that may resolve; no new role is granted. Secondary approval now takes `proposalId`. If the approver sends `proposedResolution`, `proposerUserId`, or `proposalDigest`, the result is 422 `PROPOSAL_SERVER_OWNED`. An approver who is the proposer, case creator, or case owner gets 403 `SELF_APPROVAL_FORBIDDEN` (each case is tested with its own identity). At resolve, the gate re-checks proposer, creator, and current owner, and the resolver = approver case gets 403 `RESOLVER_IS_APPROVER`. If the approver later becomes owner, the approval stops counting. |
| 2 | B1 server-owned evidence revision (obs b) | **Fixed.** The revision is server-assigned per case (1, 2, …), with `evidenceRevision = r<n>:evidence:none` (the evidence set is always empty under D1). A new proposal increments it, supersedes the prior proposal, and sets `valid=0` / `invalidated_at` on its approvals. A client `evidenceRevision` gets 422 `EVIDENCE_REVISION_SERVER_OWNED` on both proposal and approval. A stale approval at resolve gets 409 `SECONDARY_APPROVAL_STALE`. Approving a superseded proposal gets 409 `PROPOSAL_SUPERSEDED`. A digest (exception, proposal id, proposer, resolution, revision, evidence revision) is checked, so an edited stored row is rejected. |
| 3 | A2 atomicity (obs f) | **Fixed.** `closeSession` and `reopenSession` now run precondition reads, writes, post-write integrity checks, and the outbox insert in one `db.transaction`. Forced-failure tests use DB triggers on sql.js and PGlite: a failing outbox write, a failing audit write, an integrity failure where a trigger changes the exception state during close, and an integrity failure where a trigger rewrites the closure report during reopen. Each returns 500. Session status and version, closure reports, the audit count, the outbox, and the case state are unchanged. Before the fix, 5 of these tests fail. |
| 4 | Disassociated visit (obs e) | **Fixed (eligibility only).** `createBatch` rejects a visit that has a `visit_disassociation` row and no vehicle or no family: 409 `VISIT_DISASSOCIATED`. As defense in depth, `stageBatch` and `authorizeBatchExit` reject a batch holding such a visit, so no signal command is written. The visit's state is not changed and nothing is auto-cancelled. **Not changed, and needs a decision:** the handoff path `POST /v1/dismissals/{id}/handoff` with that `visitId`, and the Enhanced reserve/commit path, still accept a disassociated visit. Should those reject it too, or may staff hand over to a visit they physically confirm? |
| 5 | Ordering (obs c) | **Fixed.** The separation check runs before eligibility. If the proposer is also the only eligible person, the result is 403 `SELF_APPROVAL_FORBIDDEN`, not 409. Tested both here and in the updated P2-042 test. `NO_ELIGIBLE_REVIEWER` remains for a non-conflicted caller when no independent reviewer exists (practically unreachable, since an eligible caller is one). |
| 6 | Approval state on read (RCC P2-044) | **Done as a separate read.** `GET /v1/exceptions/{id}/secondary-review` uses the same roles as exception read. It returns `currentProposal {proposalId, proposedResolution, proposerUserId, revision, evidenceRevision, proposalDigest, createdAt}`, `proposalHistory[]` (with `supersededAt`), and `approvals[] {approvalId, reviewerUserId, reviewerRole, proposalId, proposalRevision, evidenceRevision, approvedAt, boundToCurrentRevision, valid, invalidatedAt, reviewerStillEligible}`, plus `approvedForCurrentRevision` and `authorizesResolution:false`. It is not on GET detail or list items because the frozen `ExceptionCase` is `additionalProperties: false` and P2-041c defines no such fields. A test shows invalidation on a fresh read after a new proposal. |
| 7 | Reconciliation (RCC P2-044) | **Done: computed at close.** The contract (RG016 doc §A2: "reconciled on authoritative rows… `reconciliationReportId` is stored and is not proof… does not add a reconciliation-report resource") already implies this. Close checks every visit (`exited`/`cancelled`) and every batch (`closed`) itself, now inside the close transaction. Tests show that a client-typed id (the fixed one and random ones) cannot bypass an unreconciled visit or an open batch: 409 `RECONCILIATION_INCOMPLETE`, with no change. |
| 8 | Case owner assignment | **Blocked; missing decision.** `ownerUserId` can be set only at create. The contracts define an `owner` list filter (`unassigned`/`assigned`) and status `in_progress` when created with an owner. Nothing defines an assign/reassign route or **who may assign**: EXCEPTIONS_CONTRACTS.md, the RG016 doc (P2-041/041b/041c), OpenAPI, specs/07, and specs/18 were all checked. Decision needed: which roles (school_admin? exception_operator? rcc_operator?) may set or change `ownerUserId` on an existing case. Also: whether the new owner must hold a particular role, whether assignment moves `open` → `in_progress`, whether it bumps the version and invalidates a pending B1 approval (the owner is now in the separation set), and which audit action and event (no `exception.assigned` schema exists). Nothing was implemented. |

P2-041c alignment:
- `VERSION_REQUIRED` 409 on close, reopen, and secondary approvals: implemented and tested.
- `reopened` status: implemented and tested; the real response is validated against `Session`.
- `sessionId` null: fixed in P2-042b; the real response is validated against `ExceptionCase`, and `''` is rejected.
- Contracts suite: 47/47.

## Migration 0014 (additive; not applied to the live demo, DevOps applies)

`database/migrations/0014_p2_042d_b1_resolution_proposal.sql`:

```sql
CREATE TABLE IF NOT EXISTS exception_resolution_proposal (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES tenant(id),
  school_id           UUID NOT NULL REFERENCES school(id),
  exception_id        UUID NOT NULL REFERENCES exception_case(id),
  proposer_user_id    TEXT NOT NULL,
  proposed_resolution TEXT NOT NULL,
  evidence_ids_json   TEXT NOT NULL DEFAULT '[]',
  revision            INTEGER NOT NULL,
  evidence_revision   TEXT NOT NULL,
  proposal_digest     TEXT NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  superseded_at       TIMESTAMPTZ,
  audit_id            UUID
);
CREATE UNIQUE INDEX IF NOT EXISTS exception_resolution_proposal_revision
  ON exception_resolution_proposal (exception_id, revision);
ALTER TABLE exception_secondary_approval ADD COLUMN IF NOT EXISTS proposal_id UUID;
ALTER TABLE exception_secondary_approval ADD COLUMN IF NOT EXISTS proposal_revision INTEGER;
```

- Parity: `database/schema.sql` and `database/sqlite/schema.sqlite.sql`. PGlite loads 0014.
- The test checks there are no DROP, UPDATE, DELETE, RENAME, or ALTER COLUMN statements and no NOT NULL on added columns, that every CREATE uses IF NOT EXISTS, and that the migration applies twice onto a pre-0014 DB with existing rows unchanged.
- On the preserved demo, P2-042 approvals made before 0014 have `proposal_id` NULL. They will never satisfy the gate and show `valid:false` on the read, so a new proposal and approval are required.

## Tests (worktree root)

| Command | Result |
|---|---|
| `cd services/cloud-api && node --import tsx --test test/b1-a2-fixes-p2-042d.test.ts` | 52 tests, 13 suites (sql.js + PGlite), 52 pass, 0 fail |
| `cd services/cloud-api && node --import tsx --test test/event-payloads-p2-042b.test.ts` | 12/12 |
| `cd services/cloud-api && npm test` | 248 tests, 61 suites, 248 pass, 0 fail |
| `cd services/cloud-api && npx tsc -p tsconfig.json --noEmit` | exit 0 |
| `cd packages/contracts && npm test` | passed=47 failed=0 |
| packages/domain | not touched |

`test/session-close-resolution-p2-042.test.ts` B1 block was updated to the propose-then-approve flow. Its NO_ELIGIBLE_REVIEWER case now expects 403 `SELF_APPROVAL_FORBIDDEN` (obs c). Outputs are in `evidence/test-runs/2026-10-09-p2-042bd/`.

## Architect follow-ups (contract not edited)

1. **`SecondaryApprovalRequest`** still requires `proposedResolution` and `evidenceRevision`. The server now rejects both and requires `proposalId` (Security obs a/b). The `SecondaryApproval` response adds `proposalId` and `proposalRevision`.
2. **New routes:**
   - `POST /exceptions/{id}/resolution-proposals` (request `{expectedVersion, proposedResolution, evidenceIds?}`; 201 `{proposal, audit}`)
   - `GET /exceptions/{id}/secondary-review` (fields above)
   - Alternatively, add a `secondaryReview` object to `ExceptionCase`.
3. **New codes:**
   - 422 `PROPOSAL_SERVER_OWNED`, 422 `EVIDENCE_REVISION_SERVER_OWNED`
   - 404 `PROPOSAL_NOT_FOUND`, 409 `PROPOSAL_SUPERSEDED`
   - 409 `SECONDARY_APPROVAL_STALE`, 403 `RESOLVER_IS_APPROVER`
   - 409 `VISIT_DISASSOCIATED` (POST /batches, /stage, /authorize-exit)
   - `SELF_APPROVAL_FORBIDDEN` now also covers case creator and owner, and takes precedence over `NO_ELIGIBLE_REVIEWER`. The doc text "caller is the proposer and another eligible reviewer exists" needs updating.
4. **No event schema** for a resolution proposal. None is emitted (audit row `exception_resolution_proposal` only).
5. **Item 8** decision as above.
6. **Item 4:** should handoff and reserve/commit reject a disassociated visit?

## RCC real-API check on `adac5e0` (RCC P2-044 merged)

`npx vitest run realapi --root apps/rcc --reporter=verbose` gives 6 tests: 4 pass, 2 fail (`evidence/test-runs/2026-10-09-p2-042bd/rcc-realapi.txt`). The full RCC suite, `cd apps/rcc && npx vitest run`, gives 16 files and 112 tests: 110 pass, 2 fail (the same two). The cloud-api exports that test imports are unchanged (`buildApp`, `openCloudDb`, `seedSyntheticFixture`, `IDS`).

Both failures come from the P2-042d B1 server change (Security obs a/b/c). They are not test-only assertions: the request body is built by RCC product code. `apps/rcc/src/lib/secondaryApproval.ts` `planSecondaryApproval` sends `{expectedVersion, proposedResolution, evidenceRevision: 'evidence:none', evidenceIds}`, and `CloudApiClient.approveSecondary` posts it. The server now returns 422 `PROPOSAL_SERVER_OWNED` for that body. **No apps/rcc file was changed.** For RG RCC (product change needed, after Architect contracts it):

1. Add a propose step: `POST /v1/exceptions/{id}/resolution-proposals` `{expectedVersion, proposedResolution}` (exception_operator only).
2. Approve with `{expectedVersion, proposalId}`. Never send `proposedResolution`, `evidenceRevision`, `proposalDigest`, or `proposerUserId`.
3. Read approval state from `GET /v1/exceptions/{id}/secondary-review`.
4. Test expectations:
   - "a changed proposal by another eligible person": the change is now a new proposal by an exception_operator; school_admin cannot propose.
   - "shows NO_ELIGIBLE_REVIEWER" (proposer is the only eligible person) now returns 403 `SELF_APPROVAL_FORBIDDEN` (obs c ordering).
   - Approver = case creator or owner is also 403.
   - Server codes to explain: `PROPOSAL_SERVER_OWNED`, `EVIDENCE_REVISION_SERVER_OWNED`, `PROPOSAL_SUPERSEDED`, `SECONDARY_APPROVAL_STALE`, `RESOLVER_IS_APPROVER`.

Close/reopen, VERSION_REQUIRED, reconciliation-at-close, disassociation, and harness tests pass unchanged.

Re-run on `adac5e0`: cloud-api `npm test` 248/248 (61 suites); `tsc --noEmit` exit 0; contracts 47/47.
