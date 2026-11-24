# P2-125s5: Security ruling on raw-SQL audit writers outside the C10 runtime guard

RG Security, Mon 2026-11-23 CT (America/Chicago, UTC-6). Target: local main `a6827d11` (P2-123k-b). Control: `6de37649`. Local, synthetic data only. No production claim, and not G1.
Product code is identical at `09f76c63`, which is test-only on top of `a6827d11`.

## Question (Coordinator)
Backend applied the C10 runtime denylist only in `insertSuccessAuditEvent` (`services/cloud-api/src/util/auditEvent.ts:54-109`, AU-1/2/3). Backend left the raw-SQL emitters that snapshot table rows outside it, because `guardian_user_id` would trip it. Do they need a separate guard?

## Ruling: ACCEPT with conditions (local synthetic demo). Production is still NO-GO.
- **Do not put the 26-key runtime list on the legacy emitters as it stands.** `guardianUserId` and `guardian_user_id` are pseudonymous id references, and they carry custody-forensic value. They appear legitimately in `guardian_arrival_confirm`, `visit_party.qr_validate_record` and `visit_party.guardian_takeover` (W4 on 3 drivers). The P2-120f ban on them applies to the AU-1/2/3 payloads, which is Architect's catalog scope.
- **Today, no raw emitter writes a token, hash, nonce, QR payload, claim id or contact value into a payload key.** This was checked live across 70 audit-dump files: every fixed leg on 3 drivers, 27 action/event types, and 21,258 rows (`evidence/.../p2123k-b-recheck/static/raw-emitter-live-inventory.{md,json}`). A "core" denylist would refuse 0 of the rows written today (W4 PASS on 3 drivers). The core list is the 26 keys minus `guardianUserId`, `guardian_user_id` and `permissions`.
- **The real gap is shape, not key names.** One emitter snapshots `SELECT *`, so any column added later lands in audit automatically: **NF-27**. The denylist is exact-match only, so near-miss keys pass it. Examples are `guardianEmail`, `phoneNumber`, `token`, `qrToken` and `revokeReason`: 26 of 26 near-miss keys pass (C10 probe N, 3 drivers). An explicit per-emitter column allowlist is therefore the primary control, and a denylist is defence in depth.

### Conditions
1. **NF-27 (Low): fix before production. Not a blocker for the local synthetic demo.** Replace the `SELECT *` snapshot in return-to-class with an explicit allowlist.
2. **R-RAW-1 (recommendation, before production).** Route every raw `audit_event` and `outbox_event` writer through one helper that applies the core denylist (26 minus id-reference keys), recursively, to `before_state`, `after_state` and `payload`. Keep the full 26 for AU-1/2/3.
3. **R-RAW-2 (recommendation, before production).** Add a schema/emitter regression test that pins each emitter's key set: one allowlist fixture per action/event type. A new key, including one arriving through a schema change, must fail CI. Seed the fixture from `raw-emitter-live-inventory.json`.
4. **Free-text columns are a separate, policy-owned class.** These are values Chandra decides on, not keys: `audit_event.reason` from return-to-class, `hold_batch`, hold/retain and `session_reopen` "Other: …", exception reasons and the delegation revoke reason (C9). They also include the outbox `reason`/`cancelReason` on `pickup-plan-change.cancelled` and the exception outbox `reason`. Retention and purge are absent (OPEN), and Q-AUD-READ/C9 is OPEN. **NF-28** (driver-verification `evidenceReference`) is the one free-text sink that has no format, length or custody-text guard at all.

## Emitter inventory at a6827d11 (every INSERT INTO audit_event / outbox_event in services/cloud-api/src)
| # | file:line | action / event | snapshot shape | id-ref keys | free text | live (3 drv) |
|---|---|---|---|---|---|---|
| G | util/auditEvent.ts:89 (`insertSuccessAuditEvent`) | AU-1/2/3 (12 actions: delegation.created/expired/revoked, dismissal.release_authorized/physical_handoff_confirmed, session.started, guardian_invitation.created/accepted/approved/denied/expired/updated) | explicit objects, **C10 26-key runtime guard** | none (forbidden) | none | yes |
| 1 | services/dismissalService.ts:150 (`insertDismissalAudit`, callers :827, :921) | hold_dismissal, retain_dismissal | no before/after | – | reason (operational hold/retain text) | yes |
| 2 | services/dismissalService.ts:984 | dismissal_return_to_class | **before_state = JSON.stringify(SELECT * FROM student_dismissal)** (getDismissalScoped :219-222); after explicit | held/retain_responsible_staff_id | reason (client); row columns hold_reason, retain_safe_disposition | yes, **NF-27** |
| 3 | services/visitService.ts:706 | visit_disassociate_observation | scalar state strings | – | – | static only |
| 4 | services/guardianArrivalService.ts:204 | guardian_arrival_confirm | explicit {visitId, studentId, guardianUserId, actorRole, source} | guardianUserId | – | yes |
| 5 | services/guardianArrivalService.ts:425 | visit_party.guardian_takeover | before/after = `loadParty` **explicit 9-column SELECT** (:138-143) | guardian_user_id, actor_id | constant reason | yes, drift column NOT copied (W2) |
| 6-9 | services/exceptionsService.ts:1097, :1639, :1884, :2099 | exception_resolve / _resolution_proposal / _secondary_approval / _owner_assign | scalar status or owner-id strings | owner user ids | reason, `${proposedResolution} ${evidenceRevision}` | 2 of 4 live (pg) |
| 10 | services/exceptionsService.ts:2647 | assign_role (membership) | scalar role strings | – | reason | yes (pg) |
| 11 | services/authorizationProtocolService.ts:388 (`auditVisitParty`) | visit_party.qr_validate_record / _replace | explicit objects | guardianUserId (null), delegationId | `actor_role=` | record: yes; replace: static |
| 12 | services/authorizationProtocolService.ts:1097 (`auditRelease`) | release.reserve / release.commit | explicit objects | delegationId | `actor_role=` | yes |
| 13 | services/verificationService.ts:107 | driver_verification.recorded | no before/after | – | **reason = client evidenceReference verbatim** | yes, **NF-28** |
| 14 | services/batchService.ts:674 | hold_batch | none | – | reason (client) | static only |
| 15 | services/sessionService.ts:87 | create_session | none | – | – | yes |
| 16 | services/sessionService.ts:698 | session_close | none | – | – | static only |
| 17 | services/sessionService.ts:878 | session_reopen | constants 'closed'/'reopened' | – | auditReason ("Other: …" free text, :820) | static only |
| O1 | services/sessionService.ts:1011/:1029 (`insertSessionOutbox`, callers :741, :919) | session closed / reopened | explicit payload object | – | – | static only |
| O2 | services/pickupPlanService.ts:299/:316 | pickup-plan-change.cancelled | explicit payload object | requestedByUserId, actorId | **reason, cancelReason** | static only |
| O3 | services/exceptionsService.ts:2682/:2700 (`insertOutbox`, callers :969, :1114, :1902, :2117) | exception.* | explicit payload objects | owner/reviewer/proposer ids | reason | created, secondary_approved: yes (pg) |

Every emitter apart from #2 builds an explicit object or scalar, so a schema change cannot leak into it silently. Only #2 is a true whole-row snapshot. #5 is a whole-row snapshot of an explicit projection, which makes it safe against schema drift.

### Schema check (database/schema.sql plus migrations 0002-0019; no new migration at a6827d11)
- `student_dismissal` (schema.sql:376-393, 0013, 0015) has 14 columns: ids, state, version and release_commit_id, plus the free-text `hold_reason` and `retain_safe_disposition` and the enum `hold_disposition`. It has no token, hash or contact column today. A future column, for example a contact or note column, would be copied automatically.
- `visit_party` (schema.sql:324-340, 0017) has ids, recorded_at, actor_role and source. It has no secret or contact column, and the emitter reads only an explicit list.

## Live evidence (P2-125s5 raw-row probe `tests/security/p2-125s5/p2-125s5-rawrow.test.mts`, a6827d11, 2026-11-23 20:38 CST)
| check | sql.js | PGlite | pg |
|---|---|---|---|
| W1 return-to-class before_state today: ids, states, versions and nulls only (14 keys; hold_reason etc. null) | PASS | PASS | PASS |
| W1 drift: a column added to student_dismissal in the throwaway db (`s5_guardian_email`) is copied into audit | copied (NF-27) | copied | copied |
| W1 free text set on the row (hold_reason, retain_safe_disposition) is copied into audit | copied (NF-27) | copied | copied |
| W1 the C10 26-key guard would catch `s5_guardian_email` | no (near-miss) | no | no |
| W2 takeover: explicit columns, drift column on visit_party NOT copied, no core-denylist key | PASS | PASS | PASS |
| W2 the 26-key guard would refuse the takeover snapshot (guardian_user_id) | yes (Backend's reason confirmed) | yes | yes |
| W3 evidenceReference with email- and phone-like text stored verbatim in audit_event.reason | yes (NF-28) | yes | yes |
| W4 the 26-key guard would refuse these audit actions written today | guardian_arrival_confirm, qr_validate_record, guardian_takeover (all on guardianUserId / guardian_user_id) | same | same |
| W4 the core guard (26 minus id-ref keys) would refuse | none: PASS | none: PASS | none: PASS |
Logs: `evidence/test-runs/2026-11-20-p2-125s5-security-p2123k-b-recheck/fixed/p2-125s5-rawrow-kb-a6827d11-{sqljs,pglite,pg}.log`. The control 6de37649 run cannot load the probe because `FORBIDDEN_AUDIT_PAYLOAD_KEYS` is absent there, so the static review covers the control: #2 and #13 are unchanged since before k-b.

## Findings raised
### NF-27: return-to-class audit snapshots the whole student_dismissal row (Low; latent privacy and schema-drift)
- **Workflow:** RCC/classroom return-to-class after electronic release authorization (`POST /v1/dismissals/:id/return-to-class`).
- **Where:** `services/cloud-api/src/services/dismissalService.ts:984` (`JSON.stringify(row)`, where `row` comes from `getDismissalScoped`, `SELECT *` at :219-222).
- **Impact:** every current and future `student_dismissal` column is written into an immutable audit row that has no retention or purge. That includes the free-text `hold_reason` and `retain_safe_disposition`, and anything a later migration adds. The C10 runtime guard does not cover it, and an exact-match denylist would not catch near-miss names anyway. No sensitive value is written today (W1 PASS).
- **Fix:** take the before_state from an explicit allowlist, `{id, session_id, student_id, visit_id, state, version, release_commit_id}`. Free text and staff ids are excluded unless Architect lists them. Add an emitter key-set regression test (R-RAW-2).
- **Evidence:** the W1 drift rows above on 3 drivers. Regression oracle: the rawrow probe NF-27 line must flip to PASS.

### NF-28: driver-verification evidenceReference is stored verbatim in audit_event.reason (Low; privacy)
- **Workflow:** Enhanced driver verification (`POST /v1/visits/:visitId/driver-verifications`).
- **Where:** `services/cloud-api/src/services/verificationService.ts:107-121` (reason = `body.evidenceReference ?? null`). The route has no format, length or custody-text guard: `routes/register.ts:400-430` versus `assertRequestTextMaxLength` / `assertNoCustodyText` on the other reason fields. The value is also echoed in the response (:130). OpenAPI declares it as a bare `{ type: string }` (openapi.yaml:5772).
- **Impact:** staff can type ID-document numbers, phone numbers or e-mail addresses. These land in audit, which has no retention or purge and is readable by audit readers under the open Q-AUD-READ. Severity goes up if Q-AUD-READ grants broad read.
- **Fix (security-conservative options; the contract choice belongs to Architect and Chandra):** (a) constrain evidenceReference to an opaque reference format (for example `^[A-Za-z0-9_-]{1,64}$`) and refuse anything else with 422 VALIDATION; or (b) apply `assertRequestTextMaxLength` and `assertNoCustodyText`, and store only a fixed marker in audit.reason. Either way, do not echo the value back.
- **Evidence:** W3 on 3 drivers, and `driver_verification.recorded` reason classes email and syntheticMarker in the live inventory.

## Remaining OPEN (unchanged)
C9 / Q-AUD-READ (rcc_operator can read the free-text revoke reason: s4-audit FINDING on 3 drivers), audit retention and purge (none exist), SEC-004, RG-016.
