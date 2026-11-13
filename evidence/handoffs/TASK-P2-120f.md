# TASK-P2-120f — server-derived `authorizationRevision` + additive audit coverage (contracts/docs only)

**Owner:** Architect. **Branch:** `task/P2-120f-authz-revision-audit` from main `89383f39` (contains `6d6d7da1`, P2-120e `0740157b`, Backend P2-123e `617f41cd`). Local only; no push. Recorded Thu 2026-11-12 CT.
Ruling and rationale: `docs/architecture/P2-120f_AUTHZ_REVISION_AND_AUDIT_COVERAGE.md`. Catalog: `packages/contracts/audit/audit-events.p2-120f.json`. Contract text: `packages/contracts/openapi/openapi.yaml` (`recordDriverVerification`, `createDelegation`, `revokeDelegation`, `reserveDelegationRelease`, `commitDelegationConsumption`, `DriverVerificationRequest`).

## Backend implementation list (in order)

**Part 1 — `authorizationRevision` on `POST /v1/visits/:visitId/driver-verifications` (AR-1/2/3)**

1. **Validate (pre-DB, replaces the 400 revision check).** After 400 `INVALID_VERIFICATION` (`driverPersonId` / `approvedMethod`) and before 409 `VERSION_CONFLICT`: if `authorizationRevision` is present (including `null`), it must be a JSON number with `Number.isInteger` and `1 <= n <= 2147483647`; else **422 `VALIDATION`** ("authorizationRevision must be an integer from 1 to 2147483647"). Strings (`"7"`, `""`), booleans, arrays, `null`, 1.5, `Infinity`, 0, negatives, 2^31 and above all refuse. Nothing written; no idempotency record. Omitted is valid (no longer 400). Applies to every party type.
2. **Return the matched party.** `pickupPersonBinding.assertDriverPersonBound` returns `{ personId, delegationId | null }` for the matched, eligible party (the P2-120e consumed-live-commit rule is unchanged and runs first). Replay (`register.ts`) keeps calling it for the binding check only.
3. **Compare, last refusal.** In the same transaction, after step 2 (so after `lockVisitParty`, 422 `DRIVER_PERSON_MISMATCH` and 403 `AUTHORIZATION_INVALID`): for a delegate party, `SELECT authorization_revision FROM delegation WHERE id=? AND school_id=? AND tenant_id=? AND student_id=?`. If a revision was sent and `!==` the grant's: **409 `STALE_AUTHORIZATION`**, message "Authorization revision mismatch" (do not echo the current value); nothing written. If omitted: no comparison.
4. **Store the server value.** Insert `driver_verification.authorization_revision` = the grant's revision (delegate) or **0** (guardian; the sent value is ignored). The 201 `authorizationRevision` echoes the stored value. `person_ref` unchanged.
5. **No other change** to route order, role gate, idempotency (refusals still store no record, because `completeIdempotent` runs only after 201), or the handoff compare (`boundDriverVerification` still requires equality with the committed reservation's revision for a delegate; for guardians it is not compared).
6. *(Optional, additive, low)* `driver_verification.recorded` `after_state` = `{"personRef","partyType","authorizationRevision"}`.

**Part 2 — additive `audit_event` (AU-1, AU-2); all written in the same transaction as the state change; none for refusals (Q-C OPEN)**

7. **NF22 first (prerequisite for 8).** `revokeDelegation`: `UPDATE delegation SET state='revoked', version=?, authorization_revision=authorization_revision+1 WHERE id=? AND version=? AND state='active'` and require `changes === 1`; otherwise re-read and answer `already_committed` (`staffAlertRecommended: true`) or 409 `VERSION_CONFLICT`. (Behaviour per Security NF22; outcome wording is Backend/Coordinator's.)
8. **`delegation.revoked`**: only after 7 confirms one row changed: INSERT `audit_event` (`action='delegation.revoked'`, `entity_type='delegation'`, `entity_id`=delegation id, `actor_id`=revoking guardian, `reason`=the request `reason` (already required, trimmed, 1..500), `state_version`=new version, `before_state`=`{"state":"active","version":v,"authorizationRevision":n}`, `after_state`=`{"state":"revoked","version":v+1,"authorizationRevision":n+1,"actorRole":"guardian"}`, `outcome='success'`, `recorded_at` app clock). Not for the `already_committed` 200 and not for refusals.
9. **`delegation.created`**: inside the existing `createDelegation` `db.transaction`, after the claim insert: `actor_id`=creator, `reason` NULL, `state_version` 1, `before_state` NULL, `after_state`=`{"state":"active","version":1,"authorizationRevision":1,"studentId","schoolDate","windowStart","windowEnd","actorRole"}`. **Never** include `delegate_name`, `delegate_contact`, the claim token, its hash, or the claim id.
10. **`delegation.expired`**: in `lazyExpireDelegation`, wrap the existing CAS UPDATE and an audit INSERT in `db.transaction` (joins the caller's transaction when there is one); INSERT only when the UPDATE `changes === 1`. `actor_id='system-lazy-expire'` (never the claim holder or reader), `tenant_id`/`school_id` from the grant row, `reason='window_end_passed'`, `state_version`=new version, `before_state`=`{"state":"active","version":v}`, `after_state`=`{"state":"expired","version":v+1,"windowEnd":<iso>,"detectedAt":<iso now>}`. A refused request that rolls back its transaction (for example revoke 409) rolls the audit row back with the flip (as the flip already rolls back).
11. **Delegation-route `release.reserve` / `release.commit`**: reuse the existing `auditRelease` helper and shape (`entity_type='release_reservation'`, `entity_id`=reservation id, `reason=actor_role=<roles>`, `state_version` 1 / 2, `session_id`). Reserve: inside the existing write `db.transaction` after the INSERT (`partyType:'delegate'`, `visitPartyId` from `assertEnhancedVisitBinding`, `studentId`, `visitId`, `delegationId`, `route:'delegation'`). Commit: inside the commit transaction after the guarded `release_reservation` UPDATE succeeds (`releaseCommitId`, `delegationVersion` = the new grant version, same keys + `route:'delegation'`). Replays and lost races write nothing. The party-route payload is unchanged.
12. **`guardian_invitation.expired`**: rewrite `expireOpenInvitations` as one `db.transaction`: SELECT `id, version, state, expires_at` of overdue open invitations (school-scoped), then per row `UPDATE guardian_invitation SET state='expired', version=version+1 WHERE id=? AND version=? AND state IN ('proposed','pending_guardian_approval','pending_school_approval')` and INSERT the audit row only when `changes === 1`: `actor_id='system-lazy-expire'`, `reason='expires_at_passed'`, `state_version`=new version, `before_state`=`{"state":<from>,"version":v}`, `after_state`=`{"state":"expired","version":v+1,"expiresAt":<iso>,"detectedAt":<iso now>}`, `entity_type='guardian_invitation'`. **Never** include `note`, `permissions`, `accept_token_hash` or `guardian_user_id`. Keep today's sweep placement (approve in-tx; deny / accept pre-check).
13. **Interim read redaction (OPEN, recommended default):** `GET /v1/audit-events` returns `reason: null` for `delegation.revoked` rows unless the caller has `school_admin`. Response-only; stored row complete. Remove or relax only on a Chandra/Coordinator decision (Q-AUD-READ).
14. **Do not add:** retention, deletion, purge, cleanup jobs or migration DELETEs (Chandra decision 3, 2026-11-07, as recorded by Coordinator); refusal audit rows; outbox events; new `audit_event` columns; an `expired_at` column.

**Tests Backend should add (all three drivers; races on pg)**

- AR: omitted → 201 stores grant's revision; sent equal → 201; sent 2 / 99 on a delegate → 409 `STALE_AUTHORIZATION`, `driver_verification` and `audit_event` counts unchanged, no idempotency record, a retry with a corrected body and new key succeeds; 0, -5, 1.5, 2^31, 2^53, `"Infinity"`, `"1e400"`, `""`, `true`, `[7]`, `null`, `"7"` → 422 `VALIDATION` (no 500 on pg), nothing written; guardian party with 12345 → 201 stored **0**, echoed 0; guardian with `"abc"` → 422; revoked grant + stale or current revision → 403 `AUTHORIZATION_INVALID` (not 409); consumed + live commit + revision 1 → 201 (P2-120e regression); order: 422 before 409 `VERSION_CONFLICT`; 422 `DRIVER_PERSON_MISMATCH` before 409 `STALE_AUTHORIZATION`; same key + different revision → 409 `IDEMPOTENCY_KEY_REUSE`; exact replay → stored 201. Security `p2-125s2-authz-revision.test.mts` T6 / T7 / T8 flip FINDING → PASS; T1–T5, T9, T10 stay PASS.
- AU: one row per event with the exact keys above; no secret keys (assert absence of the catalog's `forbiddenPayloadKeys` in `before_state`, `after_state`, `reason`); revoke `reason` stored; NF22 race (pg, 120 pairs): a revoke that loses writes **no** `delegation.revoked`; lazy-expiry: first read writes one `delegation.expired`, second read none, 10 concurrent readers exactly one, a refused revoke on an overdue grant leaves zero rows (flip and audit rolled back), invitation sweep writes one row per overdue invitation and none on a second sweep; replays of create / reserve / commit write no second row; refused requests write no audit row. Security A1 / A2 FINDING → PASS.

## Contract changes (this task)

- **OpenAPI:** `recordDriverVerification` description (P2-120f block with field, 422 / 409 codes, guardian = 0, check order, no-write and idempotency rules), new 409 and 422 responses with examples, P2-120e block relabelled **(a) as built (Backend P2-123e, `617f41cd`)**; `DriverVerificationRequest.authorizationRevision` optional, `integer`, `minimum: 1`, `maximum: 2147483647`; (a)-as-built `STALE_AUTHORIZATION` notes on `reserveVisitRelease`, `reserveDelegationRelease`, `commitDelegationConsumption`; (b) NEW audit notes on `createDelegation`, `revokeDelegation`, `reserveDelegationRelease`, `commitDelegationConsumption`; changelog line.
- **ADR-013 (`DECISIONS.md`):** new error-code list including `STALE_AUTHORIZATION` and `VALIDATION` (P2-120f).
- **Fixtures:** `stale-authorization.error.json`, `validation-authorization-revision.error.json`, `driver-verification-request.revision-{omitted,sent}.json`, and 8 `…revision-{zero,negative,float,over-int32,string,null,bool,array}.invalid.json`.
- **Catalog:** `packages/contracts/audit/audit-events.p2-120f.json` (6 events).
- **Validators:** 2 new `run()` blocks in `validate-schemas.mjs` (AR contract; AU catalog and doc).
- **Docs:** `P2-120f_AUTHZ_REVISION_AND_AUDIT_COVERAGE.md` (new); P2-120d wording corrected + amendment; P2-120e one-paragraph update; `ARCHITECTURE_STATUS.md` entry.

## Chosen fields and codes

Compared field: **`delegation.authorization_revision`** (not `version`). Mismatch: **409 `STALE_AUTHORIZATION`** (existing reserve/commit code). Non-integer / out of `1..2147483647`: **422 `VALIDATION`** (existing field-validation code; not the 400 `INVALID_VERIFICATION`). Guardian: ignore sent value, store and echo **0** (existing party-reserve convention; not OPEN).

## P2-120d / P2-120e wording (part 3)

No sentence literally claimed the lazy expiry is audited. Corrected the two phrases that implied it: P2-120d Ruling 1 "history is preserved" and "(actor `system-lazy-expire`)". Now stated: **as built the state change and version bump are recorded on the delegation row and no `audit_event` is written**; P2-120f §B is the proposed future coverage. P2-120e needed only a one-line update.

## OPEN

- **Q-C** refusal auditing (and 200 `already_committed` revoke): Chandra via Coordinator; interim not audited.
- **Q-AUD-READ** who may read the new rows / revoke reason: interim redaction (item 13).
- **Q-INV-AUDIT** (observation): no invitation transition is audited at all as built; only expiry designed here.
- **Q-VH1** unchanged.
- Coordinator file `docs/delivery/OPEN_DECISIONS.md` L125 could cross-reference "no `audit_event` as built"; not edited.

## Could not verify

Suites not run; races reasoned from code and Security's pg results. `RunResult.changes` verified for sql.js (`getRowsModified`) and the existing party commit; pg / PGlite adapters not re-read. `VersionedRequest` requires `expectedVersion` in the schema while the server treats it optional (pre-existing; unchanged; fixtures include it).
