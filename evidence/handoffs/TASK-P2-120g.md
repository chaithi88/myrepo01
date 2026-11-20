# TASK-P2-120g — numbered Backend implementation list (first)

1. **Carry forward C1/C5 (AR-1/2/3):** implement P2-120f server-derived revision. Raw
   `typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 2147483647`, never
   Number(v) coercion. Omitted stays the provisional optional contract; null is 422
   VALIDATION. Delegate sent mismatch is 409 STALE_AUTHORIZATION **last, after 403 binding**;
   store/echo grant revision, guardian 0. Refusals write nothing and store no idempotency
   record. Same-key corrected retry after a refusal is permitted (no record to conflict).
2. **C3 regression:** enforce ADR-013 **INV-AR-TERMINAL** in product tests: every UPDATE of
   delegation.authorization_revision must increase it only in the same write setting a
   terminal state; terminal grants never become live. Cover the sole current writer
   revoke (atomic +1/revoked); creation/seed initialization is not a bump. Any future live
   grant bump reopens P2-120f and requires Security re-review before landing.
3. **C11 canonical ids and C13 ordering:** fix existing delegation-route audit body.studentId
   source to the canonical scoped DB row. All new audit ids likewise come from actual DB
   rows, not request strings. Add `ORDER BY id` to expireOpenInvitations's overdue SELECT
   before per-row CAS (pg lock-order safety). No duplicate expiry event.
4. **AU-3 `dismissal.release_authorized`:** in authorizeRelease's applyTransition afterOk,
   audit only after state CAS changes === 1 and detail UPDATE changes === 1; same transaction.
   Before state/version; after state/version, canonical studentId/visitId/releaseCommitId,
   mode and actorRole. Real actor; reason `handoff_authorized`. This is permission, not
   physical custody. Standard and Enhanced both covered. Do not generically audit all
   applyTransition commands (hold/retain already audit).
5. **AU-3 `dismissal.physical_handoff_confirmed`:** confirmPhysicalHandoff afterOk audit,
   after CAS changes === 1; same transaction. Same keys as item 4; stored releaseCommitId,
   not the body. Real actor; reason `physical_handoff_confirmed`; release_authorized→handed_over.
6. **AU-3 `session.started`:** wrap guarded start UPDATE, audit and result re-read in one
   transaction; gate changes === 1; preserve existing loser codes. Before status/version;
   after status/version, schoolDate, mode, policyRevision, actorRole. Real actor; reason
   `session_started`. No second session-create audit (`create_session` exists).
7. **AU-3 `guardian_invitation.created`:** wrap create INSERT and audit in one transaction;
   gate INSERT changes === 1. Before null; after state/version/expiresAt/actorRole. Real actor;
   reason `invitation_created`. Reuse for importService.createPendingInvitation INSERT branch
   inside applyImport transaction with the real importing actor; no duplicate create action.
   No token, hash, contact, notes or permissions in audit.
8. **AU-3 `guardian_invitation.accepted`:** wrap accept CAS and audit in one transaction;
   gate changes === 1. Before/after state/version/accepted boolean, after actorRole. Record
   even if state remains pending_school_approval (accepted_at and version changed). Real
   accepting actor; reason `invitation_accepted`. Do not move pre-check expiry sweep inside
   this new mutation transaction.
9. **AU-3 `guardian_invitation.approved`:** existing decide transaction, invitation CAS
   changes === 1. Resolve current guardian relationship; if absent, INSERT with changes === 1.
   Audit once AFTER relationship resolution, same transaction; before state/version,
   after state/version, canonical relationshipId, relationshipCreated boolean, actorRole.
   Real approving actor; reason `invitation_approved`. Roll back all on any failure.
   No second relationship-created event needed. Keep accepted_at prerequisite and role gates.
10. **AU-3 `guardian_invitation.denied`:** existing decide transaction, CAS changes === 1,
    then audit. Before/after state/version, after actorRole. Real denying actor; constant
    reason `invitation_denied` — never copy optional body.reason or note. Keep current sweep placement.
11. **Import invitation edit (`guardian_invitation.updated`):** importService.createPendingInvitation
    UPDATE branch (:610) is also unaudited. In the existing applyImport transaction, lock/re-read
    the canonical invitation row for before/after; UPDATE changes === 1 then audit state/version,
    after actorRole; reason `invitation_updated`, real importing actor. No CSV/contact/note/
    permissions in payload. No new route or import policy/error semantics.
12. **Shared AU-3 rules / C8:** use existing audit_event helper/conventions: outcome success,
    aggregate post-change state_version, scoped tenant/school, app-clock recorded_at,
    session_id for session/dismissals, null for invitations, real authenticated actor_id.
    Existing policy revision where applicable, no fabricated policy or correlation ids.
    Payload allowlists and constant reasons as catalogued. A failed audit INSERT rolls
    back the change. Replays, refusals, zero-row guards, duplicate inserts and
    already_committed do not emit audit rows. Independent successful lazy-expiry bookkeeping
    may still emit its existing expiry event on a later-refused request; not a refusal audit.
13. **No invitation revoke implementation exists** at base; add no route, event or fixture
    writer. guardianService's other mutations are exhausted by create/accept/approve/deny
    and the already-audited expiry. rejectSelfLink always refuses and is not an event.
14. **Tests (Backend, all three drivers; concurrent races on pg):** one event with exact
    payload/real actor per successful new transition; count zero on each loser/refusal/replay;
    inject audit failure and assert mutation rolls back; approval insert and audit atomic,
    existing-relationship branch emits relationshipCreated:false with canonical id; accept
    while already pending_school still audits on first acceptance only. Race approve/deny/
    expiry and confirm/hold/RTC; canonical case-variant input never pollutes audit ids; two
    concurrent sweeps ordered by id; import invitation create/edit audits atomic, same real
    importing actor, no CSV/note/permissions leakage. Verify no duplicate existing P2-123j events. AR tests:
    null, -0, parsed 1e400, {}, all P2-120f invalid cases → 422 (zero pg 500); 1.0 valid;
    omitted derives revision after rollout; actual sent value compares; revoke still 403
    before mismatch 409. C7/C14 Security rechecks remain separate, not closed here.
15. **Do not implement policy:** authorizationRevision requiredness, Q-AUD-READ redaction,
    retention, refusal audits (Q-C) are **OPEN for Chandra**. No read-role, error, retention,
    deletion or purge change. No outbox event. Teacher owns C4 fallback removal after Backend
    ships AR-1/2/3; clients should omit, not send null/default. Runtime omission is still 400
    at this base, so deploy Backend first.

## Delivery / scope

Architect, local synthetic only; no push. Branch `task/P2-120g-revision-invariant-au3` from
**`7142e4f3`**. Product, Backend, Security, QA and Coordinator files untouched.
Source `docs/security/P2-120f-ruling.md` read in full. Ruling and full C1–C14 disposition:
`docs/architecture/P2-120g_REVISION_INVARIANT_AU3.md`.

**Architect conditions addressed:** C2 invariant in ADR-013 + complete production writer
inventory (none violating); C10 full forbidden-key expansion in both catalogs and validators;
C12 AU-3 design for eight events (Medium proposal approval; Low rest, with existing partial
row evidence explicitly noted); import create/edit included after discovering those writers). C4/C6 client guidance documented in OpenAPI and README.
**Not implemented:** C1/C3/C5/C8/C11/C13 belong to Backend; C4/C6 client/runtime changes belong
to Teacher/Backend; C7/C14 rechecks belong to Security; C9 policy belongs to Chandra. Each is
carried forward above; not a finding closure.

## Invariant verification

Grant revisions: delegationService create initializes 1, seed initializes 1, schema defaults 1;
sole UPDATE is delegationService revoke: +1 and revoked in the same active/version CAS write.
Expiry and both consume paths leave revision unchanged. Lock writes change no revision.
Other writes to a column of that name are verification/reservation snapshots, not grant edits.
No terminal-to-live production transition, no live-grant bump found. No database trigger enforces
it against arbitrary SQL; C3 test is Backend's. Full file:line inventory in architecture doc.

## Event list (8 new, no duplication)

- dismissal.release_authorized
- dismissal.physical_handoff_confirmed
- session.started
- guardian_invitation.created
- guardian_invitation.accepted
- guardian_invitation.approved (with relationship link/created flag)
- guardian_invitation.denied
- guardian_invitation.updated (import edit; import create reuses guardian_invitation.created)

The six P2-120f catalog events (including guardian_invitation.expired) stay as built, not duplicated.
No invitation revoke transition in production (test-only SQL is not a product capability).
Catalog: `packages/contracts/audit/audit-events.p2-120g.json`.

## Verification / limits

Contract tests: see result below. No product/QA/Security suites or DB experiments run. Static
inventory at base only; cannot rule out direct SQL, fixtureReplay SQL or future dynamic writers.
No claims of Security closure. No retention/delete/purge change (Chandra decision 3,
2026-11-07, as recorded by Coordinator). Requiredness, Q-AUD-READ, retention and Q-C remain OPEN.

## Contract test result

`npm test --workspace @rideguard/contracts`: **258 passed, 0 failed** (baseline 255/0;
three new run blocks: invariant/conditions, omit/null guidance, AU-3 catalog/denylist).
`git diff --check` clean. Contract validators do not execute product transaction code.
