# P2-120f — server-derived `authorizationRevision` (AR-1/2/3) and additive audit coverage (AU-1/AU-2)

**Owner:** Architect (RG). **Branch:** `task/P2-120f-authz-revision-audit` from main `89383f39` (contains `6d6d7da1`; confirmed with `git merge-base --is-ancestor`, and P2-120e `0740157b` and Backend P2-123e `617f41cd`). Contracts and docs only. Local only, no push. Backend implements after this.
**Recorded:** Thu 2026-11-12, work started ~6:45 PM CT, finished ~6:53 PM CT (America/Chicago).
**Inputs (read in full):** `evidence/handoffs/TASK-P2-125s2-security-authz-revision.md`; Security P2-125s final recheck `evidence/handoffs/TASK-P2-125s-security-recheck.md` (L27: "P2-120d ruling 1 AGREE … no audit row is written for the expiry"); Backend sources read-only at `89383f39` (`verificationService.ts`, `pickupPersonBinding.ts`, `delegationService.ts`, `authorizationProtocolService.ts`, `guardianService.ts`, `idempotency.ts`, `releaseCommit.ts`, `routes/register.ts`, `exceptionsService.ts` `listAuditEvents`); `database/schema.sql` L601–618; specs 03:41, 04:9, 05:15/18/24/26/42, 12:13, 18:19.

Product code, Backend, Security, QA and Coordinator files were **not** edited. `docs/delivery/OPEN_DECISIONS.md` is a Coordinator file: it is only flagged (see OPEN).

---

## A. `authorizationRevision` on `recordDriverVerification` (AR-1, AR-2, AR-3)

### A.1 Facts (code at `89383f39`; unchanged by P2-123e for this path)

- `verificationService.ts` stores `Number(body.authorizationRevision)` unvalidated in `driver_verification.authorization_revision` and echoes it. Missing / `null` / NaN → 400 `INVALID_VERIFICATION`.
- Security T6/T7/T8: forged 99 / 0 / -5 → 201 and stored; guardian path stores any value (AR-3); 1.5, 2^31, 2^53, `"Infinity"`, `"1e400"` → **500 on pg** (AR-2); `""`→0, `true`→1, `[7]`→7, `"7"`→7 coerced.
- Reserve and commit **already** compare the grant's `authorization_revision` (`releaseCommit.ts` `decideReserve` / `decideCommit`, 409 `STALE_AUTHORIZATION`); the party-neutral reserve ignores the value for a guardian and stores **0**; the handoff compares a delegate verification's revision with the committed reservation's (`openapi.yaml` handoff check 4; `dismissalService.ts` `boundDriverVerification`).
- The only writer that changes `delegation.authorization_revision` is revoke (`+1`), and it sets `state='revoked'` in the same UPDATE. A grant never returns to `active`. So every active or consumed grant has revision 1; the compare protects against *honest* staleness and makes the stored evidence trustworthy (Security severity: Low / Low / Info).

### A.2 Decisions

| # | Decision | Reasoning |
|---|----------|-----------|
| 1 | **Field compared: `delegation.authorization_revision`**, not `delegation.version`. | It is the field the spec names (04:9, 05:15/24, 03:41, 18:19), the one reserve, commit and handoff already use, and Security's fix text. `version` is the optimistic-lock counter (it also bumps on lazy expiry and consume) and is a different contract (`expectedVersion` on revoke). |
| 2 | Input becomes **optional** (`DriverVerificationRequest.required` drops `authorizationRevision`); when sent it is an **integer `1..2147483647`**. | Mirrors the party-neutral reserve (optional; compared only for a delegate; omitted = the grant's own). `minimum: 1` matches `ReserveReleaseRequest`; `maximum` is the pg `INTEGER` bound that removes the 500. |
| 3 | **Non-integer or out of range → 422 `VALIDATION`**, nothing written, no idempotency record. | `VALIDATION` is the existing field-validation code (400 is for body parse problems, 422 for field validation, `openapi.yaml` info P2-048i; also used on reserve `authorizationRevision` not an integer, and on `expectedVersion` not an integer ≥ 1, P2-041c). **Not** 400 `INVALID_VERIFICATION`: that code stays only for missing `driverPersonId` / `approvedMethod` (unchanged, as built). Covers string, `""`, boolean, array, object, `null`, 1.5, `Infinity`, 0, negative, > int32. This **replaces** the as-built 400 for a missing / NaN revision, so it is **(b) NEW**. |
| 4 | **Delegate party:** compare the sent value to the matched grant's `authorization_revision`; mismatch → **409 `STALE_AUTHORIZATION`** (message "Authorization revision mismatch", the reserve/commit message; the current revision is not echoed), nothing written. Omitted → no comparison. **Stored and echoed value = the grant's revision**, never the client's. | Security's fix. 409 (state-dependent), not 422 (not body-shape), as with reserve/commit. |
| 5 | **Guardian party:** the sent value is validated (3) and **ignored**; stored and echoed as **0**. **Not OPEN.** | A guardian has no grant, so no natural revision. The established, as-built convention is 0 (party-neutral reserve stores 0 for a guardian, `openapi.yaml` "Ignored for a guardian party (stored 0)"). Handoff does not compare a guardian verification's revision. Anything richer (e.g. a relationship version) would be new product policy; not invented. |
| 6 | `STALE_AUTHORIZATION` is checked **last** among the refusals (after `AUTHORIZATION_INVALID`). | A revoked grant (revision 2) must keep returning 403 `AUTHORIZATION_INVALID` (Security T4); a stale compare must not mask it or reveal revision state to a caller that fails binding. |

### A.3 Exact check order (route, as built + new)

1. 401 / 403 `CROSS_SCHOOL_DENIED`, 403 `ROLE_DENIED` (`VERIFICATION_WRITE_ROLES`); `assertNoBayFields`.
2. 400 `IDEMPOTENCY_KEY_MISSING`.
3. `beginIdempotent`: same key + different body → 409 `IDEMPOTENCY_KEY_REUSE` (the body hash includes `authorizationRevision` as sent; Security T9). Exact replay → re-runs **only** `assertDriverPersonBound` (so a revoked or no-longer-live grant gives 403 `AUTHORIZATION_INVALID`), then returns the stored 201. The revision compare is **not** re-run on replay: the only revision change (revoke) also ends the grant, which the binding check already refuses.
4. 404 visit / session (`getVisitScoped` / `getSessionScoped`).
5. 403 `ENHANCED_ONLY`.
6. 400 `INVALID_VERIFICATION` (`driverPersonId` / `approvedMethod` missing).
7. **422 `VALIDATION` (`authorizationRevision`, NEW)** — pure body check, no DB.
8. 409 `VERSION_CONFLICT` (`expectedVersion` vs the visit version).
9. **In the transaction:** `lockVisitParty` for each visit child (sorted by student id).
10. 422 `DRIVER_PERSON_MISMATCH` (no recorded party resolves to the claimed id).
11. 403 `AUTHORIZATION_INVALID` (matched party ineligible, including P2-120e consumed-without-live-commit, as built since `617f41cd`).
12. **409 `STALE_AUTHORIZATION` (NEW, last refusal):** only for a delegate party and a sent value; reads the matched grant's `authorization_revision` in this transaction after step 9.
13. Insert `driver_verification` (revision stored = grant's, or 0 for a guardian) and the `audit_event` `driver_verification.recorded`.

**Refusals (7, 8, 10, 11, 12) write nothing and store no idempotency record**: `completeIdempotent` runs only after the 201 (`register.ts` verification route). Steps 9–13 are one transaction; a throw rolls back. No existing idempotency rule for this route changes.

**Race note (not a new risk).** A verification that commits just before a concurrent revoke is a legitimate pre-revoke observation; handoff re-checks eligibility and revision. No extra delegation row lock is required for this item (NF22 and NF23 are separate Backend tasks).

### A.4 What Backend must change (summary; full list in `evidence/handoffs/TASK-P2-120f.md`)

`pickupPersonBinding.assertDriverPersonBound` must return the matched party's `delegation_id` (today it returns only the id string) so the revision is read for **that** grant inside the transaction. Optional enrichment (recommended, additive, low): `driver_verification.recorded` `after_state` `{"personRef","partyType","authorizationRevision"}` so an auditor can tell a delegate from a guardian verification (P2-120e noted the row carries no grant context).

---

## B. Additive `audit_event` coverage (AU-1 Low, AU-2 Medium)

### B.1 Facts

- **Gap, as built:** `delegationService.ts` and `guardianService.ts` contain **no** `audit_event` write. Delegation create, revoke, lazy expiry and the **delegation-route** `reserve-release` / `commit-consumption` write **no `audit_event`** (Security A2). The party-neutral reserve / commit write `release.reserve` / `release.commit` (P2-088 D8: audit only, no outbox).
- **Lazy expiry, as built:** the state change (`active → expired`) and `version + 1` are recorded **on the `delegation` row only**. **No `audit_event` is written** for the expiry, no outbox event, no `expired_at` / `updated_at` column. `system-lazy-expire` is only the `actorId` handed to `transitionAuthorization`. Invitation expiry (`guardianService.expireOpenInvitations`, one school-wide bulk `UPDATE … version = version + 1`) is likewise unaudited.
- **The revoke `reason`** is already **contracted as required** (`RevokeDelegationRequest.required: [reason]`, `minLength: 1`, `maxLength: 500`) and validated (`delegationService.ts` 422 `VALIDATION`), then **discarded**: it is in no table.
- **`audit_event` is in OpenAPI** as `GET /audit-events` (`listAuditEvents`, `openapi.yaml` ~L4963; roles `school_admin`, `exception_operator`, `rcc_operator`; server returns only `outcome = 'success'` rows; returns `actorId`, `reason`, `beforeState`, `afterState` as strings). The **table has no schema in OpenAPI**; the table DDL is `database/schema.sql` L601–618 (columns `tenant_id, school_id, actor_id, action, entity_type, entity_id, reason, state_version, policy_revision, request_id, outcome, recorded_at, before_state, after_state, session_id`). **No column is added.**
- **Conventions followed (existing, `auditRelease` and peers):** `action` = `entity.verb` snake_case (`release.reserve`, `driver_verification.recorded`, `session.reopened`, `visit_party.guardian_takeover`); `outcome` `'success'`; `state_version` = the row's version **after** the write; `before_state` / `after_state` = compact JSON of ids, states, versions, dates; `reason` = free text or `actor_role=<roles>`; `recorded_at` from the app clock; `request_id` unset (no writer sets it today); written in the **same transaction** as the state change.
- **Spec basis:** 12:13 "record actor, scope, reason, state version, policy revision, request ID, and outcome"; 05:42 "retain decision reasons and versions". No spec text names expiry specifically (Security §3).

### B.2 Event list

All events: table `audit_event`; `outcome = 'success'`; same transaction as the state change; written **only if the state change actually happened** (row count = 1). **Payloads carry no secrets:** never an accept / claim / opaque token or hash, never `delegate_name` / `delegate_contact`, never `guardian_user_id`, invitation `note`, or `permissions`. Ids, states, versions and timestamps only (the same level as the existing `release.*` rows). Machine-readable catalog: `packages/contracts/audit/audit-events.p2-120f.json` (validated).

| # | `action` | Gap | `entity_type` / `entity_id` | Actor (`actor_id`) | `reason` | `state_version` | `before_state` → `after_state` (JSON keys) | Written when |
|---|---|---|---|---|---|---|---|---|
| 1 | `delegation.created` | AU-2 | `delegation` / delegation id | the creating guardian (`actor.actorId`) | null | `1` | null → `state`, `version`, `authorizationRevision`, `studentId`, `schoolDate`, `windowStart`, `windowEnd`, `actorRole` | in the `createDelegation` transaction with the delegation + claim inserts; an idempotent replay writes none (the P2-110 key-taken rollback also rolls it back) |
| 2 | `delegation.revoked` | AU-2 | `delegation` / delegation id | the revoking guardian (`actor.actorId`) | **the request `reason`** (required, trimmed, 1..500; free text) | new delegation `version` | `state`, `version`, `authorizationRevision` → same keys + `actorRole` (`active`→`revoked`, revision `n`→`n+1`) | in the revoke transaction **only when the revoking UPDATE changed exactly one row** (see NF22 below); not for the 200 `already_committed` answer; not for refusals |
| 3 | `delegation.expired` | AU-1 | `delegation` / delegation id | **`system-lazy-expire`** (system / clock actor; the id already used in the state-machine call; **never** the claim holder or the reader who triggered it: public claim routes are unauthenticated by possession) | `window_end_passed` | new `version` | `state`, `version` → `state`, `version`, `windowEnd`, `detectedAt` | in `lazyExpireDelegation`, **only when the CAS UPDATE (`WHERE state='active' AND version=?`) changed exactly one row**; the UPDATE and the audit INSERT run in one `db.transaction` (joins the caller's transaction when there is one) |
| 4 | `release.reserve` | AU-2 | `release_reservation` / reservation id | the staff actor | `actor_role=<roles>` | `1` | null → `reservationId`, `partyType` (`delegate`), `visitPartyId`, `studentId`, `visitId`, `delegationId`, `route: delegation` | in the delegation-route reserve write transaction after the reservation INSERT; replay and the lost idempotency race write none |
| 5 | `release.commit` | AU-2 | `release_reservation` / reservation id | the staff actor | `actor_role=<roles>` | `2` | null → `reservationId`, `releaseCommitId`, `partyType`, `visitPartyId`, `studentId`, `visitId`, `delegationId`, `delegationVersion`, `route: delegation` | in the delegation-route commit transaction after the guarded reservation UPDATE; replay and any lost race / guard failure write none (whole transaction rolls back) |
| 6 | `guardian_invitation.expired` | AU-1 | `guardian_invitation` / invitation id | **`system-lazy-expire`** | `expires_at_passed` | new invitation `version` | `state`, `version` → `state`, `version`, `expiresAt`, `detectedAt` | in `expireOpenInvitations`, per invitation, only when its CAS UPDATE changed one row; one row per invitation ever (`expired` is terminal) |

Rows 4 and 5 deliberately reuse the **existing** action names and the party route's payload shape (plus `route` and `delegationId`), so one query on `release.reserve` / `release.commit` covers both routes. The party route's own payload is unchanged.

**Rules that apply to every event**

- **Same transaction, atomic with the change.** If the state change rolls back, the audit row rolls back with it. Consequence for lazy expiry: the audit row exists **iff** the flip persisted. On the revoke path the flip is inside the revoke transaction, so a refused revoke (409) rolls back both, as it does today for the flip.
- **`recorded_at` of an expiry row is the detection time** ("first touch after the window / `expires_at`"), not `window_end`. `windowEnd` / `expiresAt` in `after_state` give the real boundary. No `expired_at` column is added (not needed; a later schema change is Backend/Architect's if wanted).
- **Row count gates the write** (`RunResult.changes === 1`), so a CAS loser and an idempotent second read write **nothing**. Exactly one expiry row per grant even with 10 concurrent readers (Security B4/A5).
- **Invitation sweep needs row identity.** `expireOpenInvitations` is a single bulk UPDATE with no per-row result. Required portable form (sql.js has no `RETURNING`): `SELECT id, version, state, expires_at … WHERE school_id=? AND state IN (open states) AND expires_at <= ?`, then for each row `UPDATE guardian_invitation SET state='expired', version=version+1 WHERE id=? AND version=? AND state IN (open states)` and audit only on `changes === 1`, all inside one `db.transaction`. Each overdue invitation is audited once, by whichever request first sweeps it; a single admin list call can therefore write N rows (bounded by the overdue count, once ever per row).
- **The existing sweep placement stays as built** (P2-120c): approve sweeps inside its write transaction (a refusal rolls the sweep and its audit rows back); deny / accept pre-check sweeps are not rolled back on a 409 and keep their audit rows (the flip persisted, so its row persists).
- **No outbox event.** P2-088 D8 settled on audit only; the unused `delegation-created` / `delegation-revoked` event schemas stay unemitted. Not changed here.
- **NF22 dependency (revoke).** `revokeDelegation` ignores the row count of its UPDATE; on pg a revoke that loses to a racing commit still answers `200 confirmed` (Security NF22, Medium). Auditing `delegation.revoked` **without** the NF22 fix would record a revocation that never happened. The revoke audit is therefore written **only after** the UPDATE is confirmed to have changed exactly one row (`AND state = 'active'`). The NF22 fix itself (Backend; 200 `already_committed` with `staffAlertRecommended: true` or 409) is not decided here; this ruling only states the dependency.
- **No retention, deletion or purge.** Per *Chandra decision 3, 2026-11-07, as recorded by Coordinator* (AUD-R: preserving audit history APPROVED; no retention / auto-deletion until a proposal is approved; do not purge existing records). These events are append-only inserts; no job, migration DELETE, or cleanup is added. Duration, access and delete-versus-archive stay with `P2-122a_AUDR_RETENTION_PROPOSAL.md`.
- **Refused requests are not audited** (see OPEN Q-C). The existing 409 / 403 refusal paths keep writing nothing; `GET /audit-events` returns only `outcome = 'success'` rows today.

### B.3 Read exposure of the new rows (affects the design)

`GET /audit-events` already returns every `success` audit row in the school to `school_admin`, `exception_operator` and `rcc_operator`, including `reason`, `beforeState`, `afterState` and `actorId`. So the new rows become readable by those roles automatically, and the **revoke reason is client free text (≤ 500 chars)** that may carry family detail. P2-122a §2.2 recommends narrower access (school_admin-only export; `rcc_operator` limited to session-operational actions) but nothing is decided. **Recommended interim (OPEN, Q-AUD-READ; implement ONLY if Coordinator or Chandra confirms):** on `GET /audit-events`, return `reason: null` for `delegation.revoked` rows unless the caller has `school_admin`. It would change the as-built response of an existing read route, so it is **not** part of the default Backend list. **Default fail-safe with no new policy: Backend does not touch `/audit-events`** (the new rows are then visible to the same three read roles as every other success row). If confirmed, the redaction is response-only: the stored row is complete and nothing is deleted. `actorId = system-lazy-expire` is a plain string and valid under `ServerAudit.actorId` (`minLength: 1`).

---

## C. P2-120d / P2-120e wording

**Finding:** no sentence in `P2-120d_QA_P2-126_RULINGS.md` or `P2-120e_CONSUMED_VERIFICATION_RULING.md` literally says the lazy expiry is audited. Two phrases invited that reading and were corrected: P2-120d Ruling 1 "history is preserved" (now: the row is kept, **not** that the flip is audited) and "(actor `system-lazy-expire`)" (now: only the state-machine actor id). **As built, the state change and version bump are recorded on the delegation row, and no `audit_event` is written.** An amendment section points here as the proposed future coverage. Ruling 1's verdict (permitted bookkeeping, no revival, no Backend fix required for O2-expired) is unchanged. P2-120e: a one-line update records that Backend implemented it (`617f41cd`) and that it did not touch lazy expiry. OpenAPI `recordDriverVerification` P2-120e block is relabelled **(a) as built**.

---

## OPEN (do not decide without the owner)

| ID | Question | Owner | Interim |
|----|----------|-------|---------|
| **Q-C** (historic "AUD-R / Q-C", `OPEN_DECISIONS.md` L49/L66) | Write audit rows for **refused** reserve / commit / handoff / revoke / verification? The `Rec: Yes` in the 2026-10-30 table is a recommendation, not a decision (Chandra decision 3 is about retention). Also whether the 200 `already_committed` revoke answer is audited. | Chandra via Coordinator | **Not audited** (as built). Fail-safe: refusals write nothing, and `GET /audit-events` shows only `success`. |
| **Q-AUD-READ** | Who may read the new rows, especially the revoke `reason` free text (`GET /audit-events` today: `school_admin`, `exception_operator`, `rcc_operator`). Belongs with the AUD-R access proposal (P2-122a §2.2). | Chandra via Coordinator | Backend does not touch `/audit-events`; optional redaction of `delegation.revoked.reason` for non-`school_admin` only if confirmed (B.3). |
| **Q-INV-AUDIT** (observation, not asked) | `guardianService.ts` writes no `audit_event` for **any** invitation transition (issue, accept, approve, deny). Only invitation **expiry** is designed here. | Coordinator / Architect (follow-up) | None; out of this task. |
| **Q-VH1** (P2-120e) | Verification after physical handoff / on other dead grants. Unchanged. | Chandra | As built. |
| Coordinator file | `docs/delivery/OPEN_DECISIONS.md` L125 ("clock-driven lazy expiry writes … permitted bookkeeping") is correct but silent on audit; Coordinator may add "no `audit_event` as built; coverage proposed in P2-120f". Not edited here. | Coordinator | — |

Not decided and not changed: roles, as-built semantics other than the two **(b) NEW** items (A: server-derived revision with 422 / 409; B: new audit rows), NF22, NF23, WR-1..6, outbox events, `expired_at` column.

## Could not verify

- No Backend or QA suite was run (read-only inspection at `89383f39`; Architect scope). Race behaviour (concurrent lazy expiry, revoke vs commit) is reasoned from the code and from Security's pg results, not executed here.
- `RunResult.changes` is relied on from `db/client.ts` (sql.js `getRowsModified`, and the party commit already uses `guarded.changes`); the pg and PGlite adapters were not separately re-read for this field.
- `DriverVerificationRequest` extends `VersionedRequest`, whose schema **requires** `expectedVersion`, while the server treats it as optional (`body.expectedVersion !== undefined`). That pre-existing mismatch is **not** changed here (it is outside AR-1/2/3); the new request fixtures include `expectedVersion: 1` so they validate.
