# P2-120g — terminal revision invariant and AU-3 audit coverage

Architect • 2026-11-20, America/Chicago (CT). Local synthetic only; Standard and Enhanced only.
Branch `task/P2-120g-revision-invariant-au3` from main **`7142e4f3`**. Contracts/docs only;
no product, Backend, Security, QA or Coordinator files changed; no push or remotes used.

Source read in full: `docs/security/P2-120f-ruling.md` (Security C1–C14).
This is a design, **not** closure of AR-1/2/3, AU-1/2/3, RG-016 or SEC-004.
AU-3 requirements below are **(b) NEW, ahead of Backend**, not existing runtime semantics.

## 1. INV-AR-TERMINAL (Security C2)

Recorded in ADR-013 (`DECISIONS.md`). After initialization, `delegation.authorization_revision`
may change only by increasing it **in the same atomic write that ends the grant in a terminal
state**. Terminal grants never become usable again. It need not bump for every terminal
transition: only revoke currently bumps it. Any live-grant bump (edit window, change delegate,
re-approve, etc.) **reopens P2-120f and needs Security re-review before landing**. Security's
condition then requires a client-observed revision (required for delegate verification, or
handoff compared to a client-observed value). This is not approval of a future feature.
Whether the request field must be required remains **OPEN for Chandra**.

### Writer inventory, read-only at `7142e4f3`

Searched tracked production TypeScript/SQL and schema/migrations for `authorization_revision`,
then all delegation INSERT/UPDATE statements (including locks). No supported-path violations found.

| Writer | Effect on delegation revision | Invariant result |
|---|---|---|
| `delegationService.ts:354–379` create | INSERT initializes `authorization_revision=1`, state active | Initialization, not a bump |
| `db/seed.ts:399–419` synthetic seed | INSERT initializes 1, active | Initialization, not a bump |
| `database/schema.sql:237`, `database/sqlite/schema.sqlite.sql:485` | DEFAULT 1 for delegation column | Initialization, not a bump |
| `delegationService.ts:507–510` revoke | **Sole revision UPDATE**: `authorization_revision + 1` and `state='revoked'` in the same statement; active/version CAS, one-row check | Holds (terminal) |
| `delegationService.ts:172` lazy expiry | state expired, version bumped, revision untouched | Holds |
| `authorizationProtocolService.ts:972–978` and `:1380` both commits | state consumed, version bumped, revision untouched | Holds |
| `delegationService.ts:462`, `claimPresentationService.ts:449` lock writes | `version=version`; no revision write | Holds |

All other persistence of a column with this name is **not a grant revision mutation**:
`verificationService.ts:70–85` inserts `driver_verification`; `db/seed.ts:384` seeds that table;
`authorizationProtocolService.ts:759` and `:1237` insert `release_reservation` snapshots;
`database/migrations/0004_p2_004_release_reservation.sql:13` / schema definitions declare those
snapshot columns. Reads/comparisons/DTO echoes are not writers.
`packages/domain/src/states/authorization.ts:26–29` has no outgoing transition from revoked,
expired or consumed. Return-to-class never reactivates a consumed grant.

**Violations found: none in production writers inspected.** Not a DB-enforced invariant:
there is no trigger forbidding arbitrary SQL updates. Security fixtures that mutate revision
in place (e.g. T3) intentionally model unsupported state and are not product features.
Backend owns C3's structural/behaviour regression test; a prose validator is not a substitute.

## 2. AU-3 inventory: what is missing versus already audited

Read-only findings at `7142e4f3`:

- `dismissalService.ts` `applyTransition:284–311`: guarded state/version UPDATE, but no
  generic audit. `authorizeRelease:564–654` uses an afterOk callback only to write visit and
  commit details; `confirmPhysicalHandoff:656–699` has no afterOk audit. Thus **neither handoff
  (authorize_release) nor physical confirmation is audited**, in either mode. The former
  records permission, not physical custody; never label it as physical handoff.
- `sessionService.ts` `startSession:109–152`: guarded active/version UPDATE, no audit,
  no transaction around it today. Creation **is** audited (`create_session:86–89`); do not
  add a second create event. Close and reopen already write `session_close` / `session_reopen` (outbox names are session.closed / session.reopened).
- Every `guardianService.ts` writer: create INSERT (`:497–515`), accept CAS (`:599–620`),
  approve/deny CAS (`:762–773`), approval relationship INSERT (`:788–802`), expiry CAS +
  `guardian_invitation.expired` (`:349–400`). Only **expiry** is audited as built (P2-123j).
  No other `audit_event` or outbox publication exists in this service. `rejectSelfLink:835`
  always refuses and changes nothing, so no event. Lists and eligibility are reads (apart
  from the already-audited lazy sweep).
- **Invitation revoke does not exist in production code**, not merely as a missing HTTP
  route. `revoked` is a schema/read state; the test
  `services/cloud-api/test/invitation-accept-required-p2-123a.test.ts:144–147` uses a direct
  conditional SQL fixture writer. Generic delegation revoke is not invitation revoke.
  Therefore no `guardian_invitation.revoked` event, new transition or route is invented.
- Already covered by P2-123j: `delegation.created`, `delegation.revoked`, `delegation.expired`,
  delegation-route `release.reserve` / `release.commit`, `guardian_invitation.expired`.
  Party-route release audits, hold/retain, return-to-class, session create/close/reopen are
  also already audited. AU-3 adds none of those again.

Additional production invitation writers found outside guardianService: `importService.ts`
`createPendingInvitation:591–638`, called within `applyImport`'s transaction (`:836`, `:915`).
It INSERTs a pending invitation (unaudited, reuse `guardian_invitation.created`), or UPDATEs
an existing open invitation's permissions/note/version (`:610`, unaudited, no state change).
Include **guardian_invitation.updated** for that version/authority-data edit; no payload data
from permissions/note, only state/version and actorRole. No generic import audit exists in this
service. `db/seed.ts:263` is synthetic bootstrap, not a user lifecycle request; not retro-audited.

### Approval accountability / C12 severity

Confirm **Medium proposal for unaudited approval**, Low proposal for the other AU-3 actions,
not a Security finding closure or unilateral change to its register. Approval is authority-changing:
it can create `guardian_student_relationship`. That relationship has source and effective_from,
but no approving actor reference; the invitation's `decided_by_user_id`, `decided_at`, state and
version do carry partial actor/time evidence. Thus it would be inaccurate to say there is **no**
actor/time record at all. There is **no separate audit_event/outbox authority-change record** in
this path. New `guardian_invitation.approved` links the canonical relationship id and records
whether this approval inserted it or found a current one; no second relationship-created event
is needed. Approval remains gated on accepted_at and its existing role checks, unchanged.

## 3. AU-3 catalog (b NEW)

Machine-readable shapes: `packages/contracts/audit/audit-events.p2-120g.json` (8 new events).
All use existing `audit_event`, outcome **success**, real authenticated `actor.actorId`,
canonical ids read from scoped DB rows (Security C11), state_version = the post-change version,
app-clock recorded_at, tenant/school from the scoped aggregate, and session_id for session or
dismissal events (null for invitations). Use existing session policy_revision where present;
otherwise leave it null, not a fabricated policy revision. request_id remains null unless
an existing trusted request-correlation id is available; never use the request body, token or
Idempotency-Key. No new column or outbox event. before_state / after_state are allowlisted JSON,
not `JSON.stringify(row)` or a request-body dump. actorRole = existing authenticated roles only.

| Action | Entity | Before → after payload keys (in addition to envelope) | Constant reason / gate and location |
|---|---|---|---|
| `dismissal.release_authorized` | student_dismissal | state, version → state, version, studentId, visitId, releaseCommitId, mode, actorRole | `handoff_authorized`; applyTransition CAS **changes === 1**, then detail UPDATE **changes === 1**, then audit inside same transaction. State ready_for_pickup → release_authorized. Not a physical handoff. |
| `dismissal.physical_handoff_confirmed` | student_dismissal | state, version → state, version, studentId, visitId, releaseCommitId, mode, actorRole | `physical_handoff_confirmed`; applyTransition CAS **changes === 1**, then audit in same transaction. State release_authorized → handed_over. Commit id from the stored row, never body. |
| `session.started` | dismissal_session | status, version → status, version, schoolDate, mode, policyRevision, actorRole | `session_started`; startSession existing UPDATE **changes === 1**, wrap UPDATE + audit + returned-row re-read in one transaction. Preserve INVALID_STATE / STALE_VERSION / SESSION_DATE_ACTIVE semantics. draft/ready → active. |
| `guardian_invitation.created` | guardian_invitation | null → state, version, expiresAt, actorRole | `invitation_created`; create INSERT **changes === 1**, audit in same new/joined transaction; reuse for import INSERT inside applyImport. Initial state proposed / pending_guardian_approval / pending_school_approval and version 1, as built. |
| `guardian_invitation.accepted` | guardian_invitation | state, version, accepted(false) → state, version, accepted(true), actorRole | `invitation_accepted`; accept CAS **changes === 1**, audit in same new/joined transaction. Proposed/pending_guardian → pending_school; pending_school may stay pending_school but accepted_at and version change, so still audit once. |
| `guardian_invitation.approved` | guardian_invitation | state, version → state, version, relationshipId, relationshipCreated, actorRole | `invitation_approved`; existing decide CAS **changes === 1**, resolve relationship, insert if absent (**INSERT changes === 1**), audit once **after** relationship result in the same transaction. Open → active. relationshipCreated boolean; existing current relationship id otherwise. |
| `guardian_invitation.denied` | guardian_invitation | state, version → state, version, actorRole | `invitation_denied`; existing decide CAS **changes === 1**, audit in same transaction. Open → denied. Do **not** copy optional body.reason (free text) into this new event. |
| `guardian_invitation.updated` | guardian_invitation | state, version → state, version, actorRole | `invitation_updated`; import existing-open branch UPDATE **changes === 1**, same applyImport transaction, real importing actor. Row lock/re-read for canonical before/after; do not invent new import error semantics. Neither note nor permissions content is copied. |

### Transaction, race and privacy rules

1. Every new audit INSERT is atomic with its change. Audit insertion failure rolls back the
   mutation (fail-closed); no success without its required audit. Creation is an INSERT,
   so the one-row gate applies to INSERT result, not a nonexistent UPDATE.
2. A failed row-count guard is not success. Re-read/throw using the existing loser code,
   never invent a new role/error policy for AU-3. No audit on zero rows, duplicate insert,
   replay or refusal; a later relationship insert failure rolls back approve and its audit.
3. Wrap create/accept/start where they are not transactional today. Reuse applyTransition's
   afterOk hook for dismissal auditing, not a second independent transaction. Its inTx row
   is the before-state; audit after both the CAS and detail writes. Confirm needs an afterOk
   hook. No unconditional generic audit of every applyTransition command (would duplicate hold/retain).
4. Existing lazy-sweep placement remains unchanged: keep accept/deny pre-check sweep outside
   the new main mutation transaction; approve's in-tx sweep stays there. A refused main
   action can still leave a **successful expiry** audit when that separate flip persisted;
   this is not a refusal audit. Same-row sweep rollback rolls back its audit as today.
5. Real actors only for these eight events, including the accepting guardian (authenticated
   actor, not a token or token hash) and deciding staff. No `system-lazy-expire` actor here;
   the existing expiry event keeps its clock actor. Claim holder possession is not an actor.
6. Payloads and constant reasons contain **no tokens, hashes, contact details, notes**, raw
   request keys, names, permissions or free text. Do not copy invitation/body reason/note, CSV rows, import filename or permissions.
   Canonical relationship/invitation/dismissal/session ids are permitted; invited guardian
   user id need not be duplicated (canonical actor_id for accept is already required).
7. Security C10 forbiddenPayloadKeys are added to **both** catalogs: email, phone, address,
   nonceHash/nonce_hash, qrPayload, claimId/claim_id, acceptTokenHash, delegateDisplayName.
   Validators enforce the entire shared denylist against catalog payload key declarations,
   with casing/snake normalization and nested negative probes; existing denylist retained.
   This is contract validation, not a runtime sanitizer or proof arbitrary text is safe.
8. C11: never copy ids from `body.studentId`, path spelling, or other client strings to the
   audit row. Use canonical values from the DB rows actually mutated/resolved, and actor
   from authentication. C13: invitation sweep SELECT **ORDER BY id** before per-row CAS
   (existing P2-123j at this base lacks ordering); Backend must add it, not Architect.
9. No new read roles, redaction, retention, deletion, purge or cleanup. Chandra decision 3,
   2026-11-07, as recorded by Coordinator: history preserved, no auto-deletion until approved.
   Existing GET /audit-events scope/access continues; Q-AUD-READ is OPEN. Before any non-local
   use, Security C9 requires the retention/access decision and appropriate UI privacy guidance.

## 4. Client guidance (Security C4/C6)

OpenAPI `recordDriverVerification`, its request-field description and contracts README now
say clients should **omit authorizationRevision rather than send null or a guessed default**
(e.g. `?? 1`). Actual observed revision input remains supported and compared as contracted.
Explicit **null is 422 VALIDATION**, not omission; no error semantics change. Keep strict raw
number validation (C5), including parsed `1e400` (Infinity), -0, strings, empty strings,
objects and arrays; 1.0 parses as integer 1 and is valid. Backend tests must exercise these.

At `7142e4f3` runtime still requires the field (400 INVALID_VERIFICATION on omission):
AR-1/2/3 remain ahead of Backend. Do not switch Teacher to omit ahead of Backend. Teacher
owns removing guessed fallbacks (both verification and party-reserve patterns noted by C4);
no client/product code was edited. No change to reserve-route field semantics here.
Whether authorizationRevision is required remains **OPEN for Chandra**; optional is the
current provisional contract, not a new policy decision by Architect.

## 5. Security conditions disposition (all C1–C14)

| Condition | Architect action / remaining owner |
|---|---|
| C1 Backend derive/compare/echo | P2-120f rule preserved; carry forward last-refusal 409 after binding 403, guardian 0, no writes on refusal. Backend implementation pending, not claimed addressed in runtime. |
| **C2 Architect invariant** | **Addressed** in ADR-013 INV-AR-TERMINAL, writer inventory above, re-review trigger explicit. |
| C3 Backend regression | Required in Backend list: structural/behaviour test for every grant revision UPDATE ending terminal; not implemented (product test ownership). |
| C4 Teacher fallback | **Architect guidance addressed** in OpenAPI and README; Teacher code/fallback removal pending, no permission to edit product. |
| C5 Backend raw validation | Strict typeof number + Number.isInteger + int32 bounds reaffirmed; include -0, parsed 1e400 and {} tests. No coercion; runtime fix remains Backend. |
| C6 Backend/Teacher null | **Documentation addressed**: omit key, null is 422; existing null-invalid fixture retained. Backend/Teacher rollout pending. |
| C7 Security recheck | Not done: Security owns T6/T7/T8 all drivers, zero pg 500; AR findings remain OPEN. |
| C8 Backend exact audit | Required one-row gates, same-tx, no replay/refusal/already_committed rows retained and applied to AU-3. Existing AU1/2 not duplicated. Recheck is not Architect's. |
| C9 Chandra policy | **Flagged OPEN**, no redaction/role decision. Local synthetic acceptable per ruling; before non-local use obtain AUD-R/Q-AUD-READ and parent UI guidance not to include personal details. |
| **C10 Architect denylist** | **Addressed**: both catalogs extended with all specified keys, validators enforce them plus nested/case variants. |
| C11 Backend canonical ids | Design and Backend list explicitly require canonical DB values, including existing delegation reserve body.studentId gap. Not patched in product. |
| **C12 Architect AU-3** | **Addressed**: complete guardian writer inventory, eight new event designs including approval + relationship, no duplicate expiry, no invented revoke; Medium/Low severity proposal with partial row evidence explicitly acknowledged. |
| C13 Backend sweep order | Carry-forward ORDER BY id requirement in Backend list. Not implemented (Backend file restriction). |
| C14 Security P2-123j recheck | Not done: Security owns pg concurrency / all-driver recheck; cannot infer closure from inspection. |

## 6. OPEN / not decided

- Chandra: **required authorizationRevision**, **Q-AUD-READ revoke-reason redaction**, **retention**,
  **Q-C refusal audits**. No settings, error, role or deletion change decided here.
- Invitation revoke: no production transition/route; future design requires its own approval,
  actor and atomic audit event. Direct SQL fixtures do not grant that approval.
- Q-VH1, Q-RF5-A/B, PF-2 guardian-on-foot, P2-076-Q1/Q2/Q4, custody, QR bypass and delegate-without-QR
  remain unapproved/open as before. No GPS, geofence or hardware bypass.

## 7. Verification limits

Only contract tests run; no DB, acceptance, Backend or Security suites executed. Inventory is
static at `7142e4f3`, not a proof against direct SQL, fixtureReplay SQL, future dynamic writers or
unsupported admin operations. No finding is closed by this docs-only commit. Contract validator
checks descriptions and catalogs, not transactional implementation. No external action taken.
