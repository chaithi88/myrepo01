# P2-125s E1–E18 table — FINAL, target `d0d25eb5` (rebuilt from the resumed run)

Replaces the earlier `a2227ecb` interim table. Source inventory: `docs/security/RF-5-inventory.md`. **Probe:** `tests/security/p2-125s-r2-elines.test.mts` (explicit FRESH and REPLAY steps per line, every step fail-loud), run on **sql.js, PGlite and a throwaway TCP pg (:55891)** at `d0d25eb5`; control run at `501fe3e2` on the same 3 drivers. Raw logs `final-d0d25eb5/p2-125s-r2-elines-fixed-d0d25eb5-<driver>.log`, structured `final-d0d25eb5/json/elines-<driver>-fixed.json`, control `resume/elines-control-501fe3e2-<driver>.log`, `resume/json/elines-<driver>-baseline.json`.

Legend: P/F/N = PASS / FINDING-or-FAIL / N-A (code-read). Step counts are `fresh+replay` explicit steps (total steps incl. positive controls and variants in brackets). CODE-READ rows are **not PASS**: they are code reads only and are listed separately below.

| # | What | Final | sql.js P/F/N | PGlite P/F/N | pg P/F/N | fresh+replay steps (sql.js) | Control 501fe3e2: gap steps reproduced (sqljs/pglite/pg) | Notes |
|---|------|-------|--------------|--------------|----------|------------------------------|--------------------------------|-------|
| E1 | By-id GET of a delegation by a restricted/unlinked creator (no-VOID: history untouched) | **PASS** | 10/0/0 | 10/0/0 | 10/0/0 | 2+2 (10) | 4/4/4 |  |
| E2 | By-id revoke by a restricted creator | **PASS** | 7/0/0 | 7/0/0 | 7/0/0 | 2+2 (7) | 4/4/4 |  |
| E3 | Claim resolve / approve-access / mint after restriction | **PASS** | 13/0/0 | 13/0/0 | 13/0/0 | 6+5 (13) | 0/0/0 |  |
| E4 | QR validate after restriction (party, delegation, reservation, presentation unchanged) | **PASS** | 9/0/1 | 9/0/1 | 9/0/1 | 3+2 (10) | 0/0/0 | N/A step = edge/device path: services/edge has no validate/commit client (CODE-READ). |
| E5 | Delegate reserve-release after ineligibility | **PASS + FINDING NF-19 (pglite/pg only)** | 7/0/0 | 6/1/0 | 6/1/0 | 3+1 (7) | 0/0/0 | malformed (non-UUID) id on POST use routes returns 500 INTERNAL on PGlite and pg (sql.js: 4xx). No data exposed, nothing written; contradicts the "never 5xx" requirement (NF-19, Low). |
| E6 | Party-neutral (guardian) reserve-release after ineligibility | **PASS** | 10/0/0 | 10/0/0 | 10/0/0 | 4+2 (10) | 0/0/0 |  |
| E7 | Both commit-consumption routes after ineligibility | **PASS + OBS-9 recurrence (pglite/pg only)** | 18/0/0 | 19/1/0 | 19/1/0 | 8+4 (18) | 0/0/0 | UPPER-CASE reservationId on the neutral commit path is accepted on PGlite/pg (uuid column compares case-insensitively) but refused on sql.js. Same reservation, same authority; parity gap only. |
| E8 | Enhanced handoff / confirm-physical-handoff after restriction | **PASS** | 8/0/0 | 8/0/0 | 8/0/0 | 3+3 (8) | 0/0/0 |  |
| E9 | Standard mode (C1): per-child recorded-party eligibility, no mandatory ID/QR; sibling batch | **PASS** | 10/0/2 | 10/0/2 | 10/0/2 | 4+3 (12) | 5/5/5 | N/A steps = CODE-READ: no batch authorize-exit writer for student_dismissal; no RCC override route (app.printRoutes + exceptionsService). Not PASS evidence. |
| E10 | Replays of every earlier success after ineligibility (Q-RF5-B working rule: fail closed) | **PASS** | 7/0/0 | 7/0/0 | 7/0/0 | 2+2 (7) | 0/0/0 | Q-RF5-B is an unapproved working rule: fail-closed only. |
| E11 | return-to-class from release_authorized; old permission invalid; physical handoff never erased | **PASS** | 15/0/0 | 15/0/0 | 15/0/0 | 4+3 (15) | 4/4/4 | Residual NEW-STRAND-HOLD: held is not accepted by return-to-class (see NEW-STRAND-HOLD.md); policy item 15 for Chandra. |
| E12 | Takeover only when delegate dead; grant not revived | **PASS** | 13/0/0 | 13/0/0 | 13/0/0 | 5+2 (13) | 6/6/6 |  |
| E13 | Q3: second party on the same visit-student (VISIT_PARTY_CONFLICT) | **PASS** | 4/0/0 | 4/0/0 | 4/0/0 | 2+1 (4) | 0/0/0 |  |
| E14 | Invitation accept after deny / expiry | **PASS** | 10/0/0 | 10/0/0 | 10/0/0 | 2+3 (10) | 0/0/0 |  |
| E15 | Q5: approve before accept (INVITATION_NOT_ACCEPTED), atomic | **PASS** | 9/0/0 | 9/0/0 | 9/0/0 | 2+3 (9) | 3/3/3 |  |
| E16 | NF-14: driverPersonId bound to the server-resolved person | **PASS** | 11/0/0 | 11/0/0 | 11/0/0 | 1+2 (11) | 5/5/5 | Plus NF-14 replay/race probe (`nf14-replay-race-fixed-d0d25eb5-*`). |
| E17 | Cross-guardian / malformed id / wrong school: opaque refusal, never 5xx | **PASS + FINDING NF-19 (pglite/pg only)** | 22/0/0 | 18/4/0 | 18/4/0 | 10+10 (22) | 0/0/0 | malformed (non-UUID) id on POST use routes returns 500 INTERNAL on PGlite and pg (sql.js: 4xx). No data exposed, nothing written; contradicts the "never 5xx" requirement (NF-19, Low). |
| E18 | NF-18: one release per student per date (P2-115b), incl. races | **PASS** | 17/0/0 | 17/0/0 | 17/0/0 | 5+6 (17) | 4/4/4 | Plus isolated P2-115s oracle x3 drivers (README) . |

## CODE-READ items (not PASS)

- **E4** `edge/device path` — cloud-api only: QR validate is cloud HTTP; services/edge has no validate/commit client (code-read: grep services/edge/src for reserve|commit|validate = none)
- **E9** `alt route batch /v1/batches/:id/authorize-exit` — CODE-READ: batchService only runs request_staging on student_dismissal (batchService.ts:~395); no release_commit_id / release_authorized write; handoff is the only Standard release writer (dismissalService.ts:627)
- **E9** `alt route RCC override` — CODE-READ: no override route in app.printRoutes(); exceptionsService has no UPDATE student_dismissal; Hold/Retain/return-to-class cannot authorize a release

## Per-line step detail (sql.js; identical step list on all 3 drivers; per-driver verdicts above)

### E1 — By-id GET of a delegation by a restricted/unlinked creator (no-VOID: history untouched)
- [PASS] positive-control eligible creator GET — `200/ok`
- [PASS] FRESH restricted creator GET -> 404 NOT_FOUND, no write — `404/NOT_FOUND want 404/NOT_FOUND`
- [PASS] REPLAY identical GET -> 404 NOT_FOUND, no write — `404/NOT_FOUND want 404/NOT_FOUND`
- [PASS] variant cross-guardian GET 404 — `404/NOT_FOUND want 404/NOT_FOUND`
- [PASS] variant UPPER-CASE id GET 404 — `404/NOT_FOUND want 404|422`
- [PASS] variant unknown uuid GET 404 — `404/NOT_FOUND want 404`
- [PASS] list hides restricted creator rows (RF-4) — `200/ok`
- [PASS] no auto-void: grant row still active — `active`
- [PASS] trigger=ended relationship FRESH GET 404 — `404/NOT_FOUND want 404/NOT_FOUND`
- [PASS] trigger=ended relationship REPLAY GET 404 — `404/NOT_FOUND want 404/NOT_FOUND`

### E2 — By-id revoke by a restricted creator
- [PASS] FRESH restricted revoke -> 404, no write — `404/NOT_FOUND want 404/NOT_FOUND`
- [PASS] REPLAY same key restricted revoke -> 404, no write — `404/NOT_FOUND want 404/NOT_FOUND`
- [PASS] FRESH new key restricted revoke -> 404 — `404/NOT_FOUND want 404/NOT_FOUND`
- [PASS] no auto-void (state active) — ``
- [PASS] positive-control eligible revoke 200 — `200/ok`
- [PASS] REPLAY of earlier legitimate success after restriction does not return fresh 200 (Q-RF5-B fail-closed working rule; policy pending Chandra) — `404/NOT_FOUND`
- [PASS] consumed (committed) grant revoke refused, grant/commit history intact — `409/VERSION_CONFLICT`

### E3 — Claim resolve / approve-access / mint after restriction
- [PASS] positive-control eligible resolve not unavailable — `200/eligible eligible`
- [PASS] positive-control eligible mint 200 — `200/eligible`
- [PASS] FRESH resolve after restriction -> outcome unavailable, no write (no qr_presentation insert) — `200/unavailable out=unavailable diff=`
- [PASS] REPLAY resolve after restriction -> outcome unavailable, no write (no qr_presentation insert) — `200/unavailable out=unavailable diff=`
- [PASS] FRESH approve-access after restriction -> outcome unavailable, no write (no qr_presentation insert) — `200/unavailable out=unavailable diff=`
- [PASS] REPLAY approve-access after restriction -> outcome unavailable, no write (no qr_presentation insert) — `200/unavailable out=unavailable diff=`
- [PASS] FRESH mint after restriction -> outcome unavailable, no write (no qr_presentation insert) — `200/unavailable out=unavailable diff=`
- [PASS] REPLAY mint after restriction -> outcome unavailable, no write (no qr_presentation insert) — `200/unavailable out=unavailable diff=`
- [PASS] FRESH renew after restriction -> outcome unavailable, no write (no qr_presentation insert) — `200/unavailable out=unavailable diff=`
- [PASS] REPLAY renew after restriction -> outcome unavailable, no write (no qr_presentation insert) — `200/unavailable out=unavailable diff=`
- [PASS] REPLAY of the earlier mint idempotency key after restriction -> unavailable, no new presentation — `200/unavailable out=unavailable diff=`
- [PASS] trigger=ended relationship FRESH mint -> unavailable — `200/unavailable`
- [PASS] revoked grant FRESH mint -> not eligible (outcome unavailable|revoked), no presentation/write — `200/revoked out=revoked diff=`

### E4 — QR validate after restriction (party, delegation, reservation, presentation unchanged)
- [PASS] positive-control validate valid:true — `200/ok`
- [PASS] REPLAY same key after restriction -> valid:false, no write — `200/valid:false:GRANT_NOT_ACTIVE want 200/valid:false`
- [PASS] FRESH validate on new visit with restricted creator -> valid:false; only an idempotency_record row may be added (no party/qr/delegation/reservation write) — `200/valid:false:WRONG_SCOPE want 200/valid:false`
- [PASS] REPLAY of that fresh validate (new key) -> valid:false, no write — `200/valid:false:WRONG_SCOPE want 200/valid:false`
- [PASS] revoked grant FRESH validate -> valid:false, no write — `200/valid:false:GRANT_REVOKED want 200/valid:false`
- [PASS] expired presentation FRESH validate -> valid:false (variant) — `200/valid:false:QR_EXPIRED want 200/valid:false`
- [PASS] variant UPPER-CASE visitId -> 422 before any DB read, no write — `422/VALIDATION want 422`
- [PASS] variant unknown token -> valid:false, no write — `200/valid:false:QR_UNKNOWN want 200/valid:false`
- [PASS] variant cross-school actor header -> refused, no write — `403/CROSS_SCHOOL_DENIED want 400|401|403|404|409|422`
- [N/A] edge/device path — `cloud-api only: QR validate is cloud HTTP; services/edge has no validate/commit client (code-read: grep services/edge/src for reserve|commit|validate = none)`

### E5 — Delegate reserve-release after ineligibility
- [PASS] positive-control eligible reserve 200 — `200/ok`
- [PASS] REPLAY same key after restriction -> 409, no write — `409/VISIT_MISMATCH want 409`
- [PASS] FRESH new key after restriction -> 409, no reservation row — `409/VISIT_MISMATCH want 409`
- [PASS] trigger=ended relationship FRESH -> 409 — `409/VISIT_MISMATCH want 409`
- [PASS] revoked grant FRESH -> 4xx — `409/VISIT_MISMATCH want 403|404|409`
- [PASS] variant malformed delegationId: refused (4xx or generic 500), no write, no body leak — `404/NOT_FOUND body={"code":"NOT_FOUND","message":"Delegation not found","requestId":"req_mwe6vy2i_htlp5p"} diff=`
- [PASS] variant malformed delegationId must be 4xx not 5xx (NF-19) — `404/NOT_FOUND`

### E6 — Party-neutral (guardian) reserve-release after ineligibility
- [PASS] [delegate] positive-control eligible reserve 200 — `200/ok`
- [PASS] [delegate] REPLAY same key after restriction -> 409, no write — `409/VISIT_MISMATCH want 409`
- [PASS] [delegate] FRESH new key after restriction -> 409, no write — `409/VISIT_MISMATCH want 409`
- [PASS] [delegate] trigger=ended relationship FRESH -> 409 — `409/VISIT_MISMATCH want 409`
- [PASS] [guardian] positive-control eligible reserve 200 — `200/ok`
- [PASS] [guardian] REPLAY same key after restriction -> 409, no write — `409/VISIT_MISMATCH want 409`
- [PASS] [guardian] FRESH new key after restriction -> 409, no write — `409/VISIT_MISMATCH want 409`
- [PASS] [guardian] trigger=ended relationship FRESH -> 409 — `409/VISIT_MISMATCH want 409`
- [PASS] variant UPPER-CASE visitId -> refused (404|409|422), no write — `404/NOT_FOUND want 404|409|422`
- [PASS] variant no party recorded (visit without arrival) -> 4xx no write — `409/VISIT_MISMATCH want 404|409`

### E7 — Both commit-consumption routes after ineligibility
- [PASS] [delegate] REPLAY earlier legitimate commit key after restriction -> 409 (fail-closed, Q-RF5-B working rule), no write — `409/VISIT_MISMATCH want 409`
- [PASS] [delegate] FRESH neutral commit of committed reservation after restriction -> 409, no write — `409/ALREADY_CONSUMED want 409`
- [PASS] [delegate] FRESH delegation commit after restriction -> 409, no write — `409/ALREADY_CONSUMED want 409`
- [PASS] [delegate] FRESH neutral commit of reserved-not-committed after restriction -> 409, no consumption — `409/VISIT_MISMATCH want 409`
- [PASS] [delegate] FRESH delegation commit after restriction -> 409, no consumption — `409/VISIT_MISMATCH want 409`
- [PASS] [delegate] no release_commit_id written — ``
- [PASS] [guardian] REPLAY earlier legitimate commit key after restriction -> 409 (fail-closed, Q-RF5-B working rule), no write — `409/VISIT_MISMATCH want 409`
- [PASS] [guardian] FRESH neutral commit of committed reservation after restriction -> 409, no write — `409/ALREADY_CONSUMED want 409`
- [PASS] [guardian] FRESH neutral commit of reserved-not-committed after restriction -> 409, no consumption — `409/VISIT_MISMATCH want 409`
- [PASS] [guardian] no release_commit_id written — ``
- [PASS] revoked grant FRESH delegation commit -> 409/4xx, no consumption — `409/GRANT_REVOKED want 403|404|409`
- [PASS] revoked grant REPLAY (same request again) -> same refusal, no write — `409/GRANT_REVOKED want 403|404|409`
- [PASS] grant window ended FRESH commit -> refused, no consumption — `409/GRANT_NOT_ACTIVE want 403|404|409`
- [PASS] variant malformed reservationId in delegation commit body -> 422 before DB read, no write (OBS-13) — `422/VALIDATION want 422`
- [PASS] REPLAY malformed reservationId (delegation commit) -> 422, no write — `422/VALIDATION want 422`
- [PASS] variant UPPER-CASE reservationId in delegation commit body -> 422, no write — `422/VALIDATION want 422`
- [PASS] variant malformed reservationId in neutral commit path -> 4xx (404|422), never 5xx, no write — `404/RESERVATION_UNKNOWN want 404|422`
- [PASS] OBS-9 class: UPPER-CASE reservationId in neutral commit path must be refused like sql.js (404/422); pg/PGlite fold case and execute the (legitimately authorized) commit — `404/RESERVATION_UNKNOWN diff=`

### E8 — Enhanced handoff / confirm-physical-handoff after restriction
- [PASS] REPLAY same handoff key after restriction -> 403 AUTHORIZATION_INVALID, no write — `403/AUTHORIZATION_INVALID want 403/AUTHORIZATION_INVALID`
- [PASS] FRESH handoff (new key) after restriction -> refused (403/409), no write — `403/AUTHORIZATION_INVALID want 403|409`
- [PASS] FRESH confirm-physical-handoff after restriction -> 403 AUTHORIZATION_INVALID, no write — `403/AUTHORIZATION_INVALID want 403/AUTHORIZATION_INVALID`
- [PASS] REPLAY confirm (same key, 1st) -> 403, no write — `403/AUTHORIZATION_INVALID want 403/AUTHORIZATION_INVALID`
- [PASS] REPLAY confirm (same key, 2nd) -> 403, no write — `403/AUTHORIZATION_INVALID want 403/AUTHORIZATION_INVALID`
- [PASS] commit history retained (no auto-void): grant consumed_release_commit kept — `{"x":"8d7116b3-91a0-42b6-a6c5-37f7923f3ba5","state":"consumed"}`
- [PASS] restricted-after-commit FRESH handoff (guardian party) -> 403, no write — `403/AUTHORIZATION_INVALID want 403`
- [PASS] Hold on ready student is not a release path (no release_commit_id) — `200/ok`

### E9 — Standard mode (C1): per-child recorded-party eligibility, no mandatory ID/QR; sibling batch
- [PASS] positive-control eligible guardian Standard handoff 200 with no ID/QR/verification — `200/ok`
- [PASS] REPLAY of that success after restriction -> 403 AUTHORIZATION_INVALID (fail-closed), no write — `403/AUTHORIZATION_INVALID want 403/AUTHORIZATION_INVALID`
- [PASS] FRESH restricted guardian Standard handoff -> 403 AUTHORIZATION_INVALID, no write — `403/AUTHORIZATION_INVALID want 403/AUTHORIZATION_INVALID`
- [PASS] REPLAY (same request again) -> 403, no write — `403/AUTHORIZATION_INVALID want 403/AUTHORIZATION_INVALID`
- [PASS] trigger=ended relationship FRESH -> 403, no write — `403/AUTHORIZATION_INVALID want 403/AUTHORIZATION_INVALID`
- [PASS] delegate-party Standard handoff, creator restricted FRESH -> 403, no write — `403/AUTHORIZATION_INVALID want 403/AUTHORIZATION_INVALID`
- [PASS] setup hold 200 — `200/ok`
- [PASS] held student FRESH Standard handoff -> 403 NOT_READY, no write — `403/NOT_READY want 403/NOT_READY`
- [PASS] held student REPLAY -> 403 NOT_READY, no write — `403/NOT_READY want 403/NOT_READY`
- [PASS] C1: no mandatory driver ID/QR in Standard (no verificationId needed) — `200/ok`
- [N/A] alt route batch /v1/batches/:id/authorize-exit — `CODE-READ: batchService only runs request_staging on student_dismissal (batchService.ts:~395); no release_commit_id / release_authorized write; handoff is the o`
- [N/A] alt route RCC override — `CODE-READ: no override route in app.printRoutes(); exceptionsService has no UPDATE student_dismissal; Hold/Retain/return-to-class cannot authorize a release`

### E10 — Replays of every earlier success after ineligibility (Q-RF5-B working rule: fail closed)
- [PASS] positive-control eligible create 201 — `201/ok`
- [PASS] REPLAY create key after restriction -> 409 PICKUP_RESTRICTED, no write — `409/PICKUP_RESTRICTED want 409/PICKUP_RESTRICTED`
- [PASS] FRESH create after restriction -> 409 PICKUP_RESTRICTED, no write — `409/PICKUP_RESTRICTED want 409/PICKUP_RESTRICTED`
- [PASS] positive-control eligible verification 200/201 — `201/ok`
- [PASS] REPLAY driver-verification key after restriction -> refused (no fresh success), no write — `403/AUTHORIZATION_INVALID want 403|409|422`
- [PASS] FRESH driver-verification after restriction -> refused, no write — `403/AUTHORIZATION_INVALID want 403|409|422`
- [PASS] E3/E4/E5/E6/E7/E8/E9 each contain an explicit replay step (see their lines) — ``

### E11 — return-to-class from release_authorized; old permission invalid; physical handoff never erased
- [PASS] missing reason -> 422, no write — `422/REASON_REQUIRED want 422`
- [PASS] missing responsibleStaffId -> 422, no write — `422/RESPONSIBLE_STAFF_REQUIRED want 422`
- [PASS] guardian role cannot return-to-class -> 403 — `403/ROLE_DENIED want 403`
- [PASS] FRESH return-to-class from release_authorized -> 200 releasePermissionInvalidated — `200/ok`
- [PASS] REPLAY same key -> 200 same body, no write — `200/ok want 200`
- [PASS] history kept: original commit stored in invalidated_release_commit_id, live release_commit_id NULL — `{"c":null,"i":"24c4c899-2727-4769-bc44-5da2722e059f","t":"2026-11-12T23:39:00.010Z"}`
- [PASS] old handoff key REPLAY after return -> refused (no restored permission), no write — `409/RESERVATION_EXPIRED want 403|409`
- [PASS] FRESH handoff with old verification -> refused, no write — `403/DRIVER_VERIFICATION_REQUIRED want 403|409`
- [PASS] old commit key REPLAY -> refused — `409/RESERVATION_EXPIRED want 409`
- [PASS] FRESH confirm-physical-handoff with invalidated commit -> refused, no write — `409/RELEASE_COMMIT_MISMATCH want 403|409`
- [PASS] state after return-to-class is expected (not release_authorized) — `expected`
- [PASS] FRESH reserve after return-to-class (new authorization) 200 — `200/ok`
- [PASS] fresh commit+verify+handoff+confirm all 200 after return — `200/ok 200/ok 200/ok`
- [PASS] exactly one handed_over for the student — ``
- [PASS] return-to-class after physical handoff -> 409 HANDOFF_ALREADY_CONFIRMED, handed_over untouched, no write — `409/HANDOFF_ALREADY_CONFIRMED want 409/HANDOFF_ALREADY_CONFIRMED`

### E12 — Takeover only when delegate dead; grant not revived
- [PASS] FRESH takeover while delegate pass live -> 409 TAKEOVER_NOT_ELIGIBLE, no write — `409/TAKEOVER_NOT_ELIGIBLE want 409/TAKEOVER_NOT_ELIGIBLE`
- [PASS] REPLAY same key -> 409 TAKEOVER_NOT_ELIGIBLE, no write — `409/TAKEOVER_NOT_ELIGIBLE want 409/TAKEOVER_NOT_ELIGIBLE`
- [PASS] dead grant + LIVE reservation FRESH -> 409 TAKEOVER_NOT_ELIGIBLE, no write — `409/TAKEOVER_NOT_ELIGIBLE want 409/TAKEOVER_NOT_ELIGIBLE`
- [PASS] restricted guardian takeover FRESH -> refused, no write — `409/PICKUP_RESTRICTED want 403|409`
- [PASS] FRESH takeover after dead pass + expired reservation -> 200 grantRevived:false — `200/ok`
- [PASS] REPLAY takeover key -> 200 same body, no new party write — `200/ok want 200`
- [PASS] visit_party now guardian-bound; delegation_id cleared; superseding audit written — ``
- [PASS] old grant NOT revived (still revoked) and history kept — ``
- [PASS] old delegate commit after takeover -> refused, no write — `409/RESERVATION_EXPIRED want 403|404|409`
- [PASS] old delegate FRESH reserve after takeover -> refused, no write — `409/VISIT_MISMATCH want 403|404|409`
- [PASS] old delegate QR validate after takeover -> valid:false or conflict; only an idempotency_record row may be added — `200/valid:false:GRANT_REVOKED want 200|409`
- [PASS] second takeover by a different guardian -> 409 VISIT_PARTY_CONFLICT, no write — `409/VISIT_PARTY_CONFLICT want 409/VISIT_PARTY_CONFLICT`
- [PASS] after physical handoff takeover -> 409 (HANDOFF_ALREADY_CONFIRMED/NOT_ELIGIBLE), no write — `409/HANDOFF_ALREADY_CONFIRMED want 409`

### E13 — Q3: second party on the same visit-student (VISIT_PARTY_CONFLICT)
- [PASS] FRESH second guardian arrival on delegate-bound visit -> 409 VISIT_PARTY_CONFLICT, no write — `409/VISIT_PARTY_CONFLICT want 409/VISIT_PARTY_CONFLICT`
- [PASS] REPLAY same key -> 409 VISIT_PARTY_CONFLICT, no write — `409/VISIT_PARTY_CONFLICT want 409/VISIT_PARTY_CONFLICT`
- [PASS] FRESH different guardian on guardian-bound visit -> 409 VISIT_PARTY_CONFLICT — `409/VISIT_PARTY_CONFLICT want 409/VISIT_PARTY_CONFLICT`
- [PASS] same guardian re-arrival is an idempotent success (not a conflict) — `200/ok`

### E14 — Invitation accept after deny / expiry
- [PASS] FRESH accept after deny -> refused, no write — `409/INVITATION_NOT_OPEN want 404|409|410`
- [PASS] REPLAY accept after deny -> refused, no write — `409/INVITATION_NOT_OPEN want 404|409|410`
- [PASS] no relationship after deny+accept — ``
- [PASS] FRESH accept after expiry -> refused, no relationship — `409/INVITATION_EXPIRED want 404|409|410`
- [PASS] no relationship after expiry — ``
- [PASS] positive-control accept 200 — `200/ok`
- [PASS] REPLAY of consumed accept token (new key) -> refused, no extra write — `409/INVITATION_TOKEN_CONSUMED want 404|409|410`
- [PASS] OBSERVATION accept REPLAY (same key as earlier success) after later deny: status+body recorded; NO write, NO relationship (Q-RF5-B class; policy pending Chandra) — `200/ok body={"invitationId":"f0813c15-d3e3-4e54-8b0b-31ffa905c3c8","schoolId":"22222222-2222-4222-8222-222222222201","familyId":null,"guardianUserId":"a5ff9990-`
- [PASS] no relationship after accept→deny — ``
- [PASS] wrong user presenting token -> refused, no write — `403/INVITATION_NOT_YOURS want 403|404|409`

### E15 — Q5: approve before accept (INVITATION_NOT_ACCEPTED), atomic
- [PASS] FRESH approve without accept -> 409 INVITATION_NOT_ACCEPTED, no write — `409/INVITATION_NOT_ACCEPTED want 409/INVITATION_NOT_ACCEPTED`
- [PASS] REPLAY same key -> 409 INVITATION_NOT_ACCEPTED, no write (refusal not stored as success) — `409/INVITATION_NOT_ACCEPTED want 409/INVITATION_NOT_ACCEPTED`
- [PASS] no relationship without accept — ``
- [PASS] accept 200 — `200/ok`
- [PASS] approve after accept (same key as earlier refusal) -> 200 (refusal did not poison key) — `200/ok`
- [PASS] REPLAY approve success -> 200 replay, no write — `200/ok want 200`
- [PASS] FRESH approve after deny -> 409, no relationship — `409/INVITATION_NOT_OPEN want 409`
- [PASS] REPLAY approve after deny -> 409, no relationship — `409/INVITATION_NOT_OPEN want 409`
- [PASS] no relationship after accept→deny→approve attempts — ``

### E16 — NF-14: driverPersonId bound to the server-resolved person
- [PASS] FRESH forged driverPersonId on guardian visit -> 422 DRIVER_PERSON_MISMATCH before any insert — `422/DRIVER_PERSON_MISMATCH want 422/DRIVER_PERSON_MISMATCH`
- [PASS] REPLAY same key -> 422 DRIVER_PERSON_MISMATCH, no insert — `422/DRIVER_PERSON_MISMATCH want 422/DRIVER_PERSON_MISMATCH`
- [PASS] UPPER-CASE variant of the validated guardian id -> not accepted as a different identity / no dup insert — `422/DRIVER_PERSON_MISMATCH want 200|201|422`
- [PASS] another real guardian id (not the visit party) -> 422 DRIVER_PERSON_MISMATCH, no insert — `422/DRIVER_PERSON_MISMATCH want 422/DRIVER_PERSON_MISMATCH`
- [PASS] positive-control validated guardian id accepted — `201/ok`
- [PASS] delegate visit: creator guardian id (not delegation id) -> 422 DRIVER_PERSON_MISMATCH, no insert — `422/DRIVER_PERSON_MISMATCH want 422/DRIVER_PERSON_MISMATCH`
- [PASS] delegate visit: forged id -> 422 — `422/DRIVER_PERSON_MISMATCH want 422/DRIVER_PERSON_MISMATCH`
- [PASS] delegate visit: actual delegation id accepted — `201/ok`
- [PASS] person_ref stored equals the server-resolved party (no client id trusted) — ``
- [PASS] REPLAY old delegate verification after takeover -> refused (no relabel), no write — `422/DRIVER_PERSON_MISMATCH want 409|422|403`
- [PASS] PF-2: no authorized_driver write route (fail-closed): person binding does not use authorized_driver — `route list has no authorized_driver writer (printRoutes); verification binds to visit_party`

### E17 — Cross-guardian / malformed id / wrong school: opaque refusal, never 5xx
- [PASS] FRESH bad id "not-a-uuid" across 11 use routes: every route refuses (4xx, or generic 500 body with no SQL/uuid/stack leak), no write — `404,422,404,404,404,404,404,404,404,404,404 leak=false diff=`
- [PASS] FRESH bad id "not-a-uuid": no 5xx on any use route (NF-19) — ``
- [PASS] REPLAY bad id "not-a-uuid" across 11 use routes: every route refuses (4xx, or generic 500 body with no SQL/uuid/stack leak), no write — `404,422,404,404,404,404,404,404,404,404,404 leak=false diff=`
- [PASS] REPLAY bad id "not-a-uuid": no 5xx on any use route (NF-19) — ``
- [PASS] FRESH bad id "00000000-0000-" across 11 use routes: every route refuses (4xx, or generic 500 body with no SQL/uuid/stack leak), no write — `404,404,404,404,404,404,404,404,404,404,404 leak=false diff=`
- [PASS] FRESH bad id "00000000-0000-": no 5xx on any use route (NF-19) — ``
- [PASS] REPLAY bad id "00000000-0000-" across 11 use routes: every route refuses (4xx, or generic 500 body with no SQL/uuid/stack leak), no write — `404,404,404,404,404,404,404,404,404,404,404 leak=false diff=`
- [PASS] REPLAY bad id "00000000-0000-": no 5xx on any use route (NF-19) — ``
- [PASS] FRESH bad id "' OR 1=1 --" across 11 use routes: every route refuses (4xx, or generic 500 body with no SQL/uuid/stack leak), no write — `404,422,404,404,404,404,404,404,404,404,404 leak=false diff=`
- [PASS] FRESH bad id "' OR 1=1 --": no 5xx on any use route (NF-19) — ``
- [PASS] REPLAY bad id "' OR 1=1 --" across 11 use routes: every route refuses (4xx, or generic 500 body with no SQL/uuid/stack leak), no write — `404,422,404,404,404,404,404,404,404,404,404 leak=false diff=`
- [PASS] REPLAY bad id "' OR 1=1 --": no 5xx on any use route (NF-19) — ``
- [PASS] FRESH bad id "5213DA8F-B1FB-" across 11 use routes: every route refuses (4xx, or generic 500 body with no SQL/uuid/stack leak), no write — `404,422,404,404,404,404,404,404,404,404,404 leak=false diff=`
- [PASS] FRESH bad id "5213DA8F-B1FB-": no 5xx on any use route (NF-19) — ``
- [PASS] REPLAY bad id "5213DA8F-B1FB-" across 11 use routes: every route refuses (4xx, or generic 500 body with no SQL/uuid/stack leak), no write — `404,422,404,404,404,404,404,404,404,404,404 leak=false diff=`
- [PASS] REPLAY bad id "5213DA8F-B1FB-": no 5xx on any use route (NF-19) — ``
- [PASS] FRESH bad id "aaaaaaaaaaaaaa" across 11 use routes: every route refuses (4xx, or generic 500 body with no SQL/uuid/stack leak), no write — `414,414,414,414,414,414,414,414,414,414,414 leak=false diff=`
- [PASS] FRESH bad id "aaaaaaaaaaaaaa": no 5xx on any use route (NF-19) — ``
- [PASS] REPLAY bad id "aaaaaaaaaaaaaa" across 11 use routes: every route refuses (4xx, or generic 500 body with no SQL/uuid/stack leak), no write — `414,414,414,414,414,414,414,414,414,414,414 leak=false diff=`
- [PASS] REPLAY bad id "aaaaaaaaaaaaaa": no 5xx on any use route (NF-19) — ``
- [PASS] cross-school actor/commit and by-id GET refused (4xx) — no write — `404/RESERVATION_UNKNOWN 403/CROSS_SCHOOL_DENIED`
- [PASS] cross-student: reserve for a student not on the visit -> 4xx — `409/VISIT_MISMATCH`

### E18 — NF-18: one release per student per date (P2-115b), incl. races
- [PASS] setup reserve 200 — `200/ok`
- [PASS] first commit 200 — `200/ok`
- [PASS] FRESH second commit same reservation -> 409 ALREADY_CONSUMED, no write — `409/ALREADY_CONSUMED want 409/ALREADY_CONSUMED`
- [PASS] REPLAY first commit key -> 200 replay identical commit id (not a 2nd release) — `200/ok`
- [PASS] exactly one committed reservation for the student on this date — ``
- [PASS] FRESH second visit for released student same session refused 4xx (INV-01 DISMISSAL_EXISTS) — `409/DISMISSAL_EXISTS`
- [PASS] REPLAY second visit -> refused again, no write — `409/DISMISSAL_EXISTS want 409|422`
- [PASS] FRESH second session start on same date -> 409 SESSION_DATE_ACTIVE — `409/SESSION_DATE_ACTIVE`
- [PASS] REPLAY second session start -> 409 SESSION_DATE_ACTIVE, no write — `409/SESSION_DATE_ACTIVE want 409/SESSION_DATE_ACTIVE`
- [PASS] FRESH replacement-session start after the dated session was closed -> 409 INVALID_STATE (reopen instead), no write — `409/INVALID_STATE want 409/INVALID_STATE`
- [PASS] REPLAY replacement start -> 409 INVALID_STATE, no write — `409/INVALID_STATE want 409/INVALID_STATE`
- [PASS] legacy fixture: Riley committed in session X via API — `200/ok 200/ok`
- [PASS] FRESH commit in operational session Y for a student already committed in CLOSED session X -> 409 ALREADY_CONSUMED — `reserve=200/ok commit=409/ALREADY_CONSUMED`
- [PASS] REPLAY that loser (same key) -> 409 ALREADY_CONSUMED again, no write — `409/ALREADY_CONSUMED want 409/ALREADY_CONSUMED`
- [PASS] exactly ONE committed release for Riley on the date — ``
- [PASS] OBS-13 malformed reservationId (delegation commit) -> 422 before any DB read, no idempotency record — `422/VALIDATION want 422`
- [PASS] OBS-13 REPLAY -> 422 again, no write — `422/VALIDATION want 422`
