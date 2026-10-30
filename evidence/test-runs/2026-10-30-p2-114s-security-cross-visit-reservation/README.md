# P2-114s — cross-visit reservation / same-date two-session release (RG Security)

Target: product e87e7be9 (tested). Main moved 9988b283 -> a062fb96; neither changes product code (diff-e87e7be9-9988b283.md).
Synthetic data only; throwaway pg 18.4 on 127.0.0.1:55883 (private /tmp binaries copy, unique rg_sec_p2114s_* DB per probe file,
masked guard logs pg-guard-leg1/2.jsonl, teardown logs pg-teardown-leg1/2.log). No product code changes. RG-016 / SEC-004 stay open; no production claims.

Probes (run sequentially: sqljs -> PGlite -> pg; `PROBES=<name> bash run.sh <driver>`):
- probe-p2114s.test.mts: QA P2-108f reproduction + reservation conflicts (cases 1, 2a, 2b, 2c, 3a-3d, G, P, M, races).
- probe-p2114s-guardian.test.mts: G1/G2/G3/STD guardian double release, GR guardian races, D delegate commit races, S stale visit_party. Reusable for the P2-115b recheck (header documents PROBE_ROOT / PROBE_EXPECT=fixed|baseline / PROBE_R2 / PROBE_R3 and invariants I1-I7).
- probe-p2114s-personas.test.mts: which seeded persona can create+start a second ACTIVE session on the seeded session's date (sqljs, throwaway).

## Results (identical on sqljs / PGlite / pg unless noted)

| Case | Result |
|---|---|
| 1 reproduce | Riley on VR (session SR) and VS (session SS), same date. One dismissal per session (UNIQUE(session_id, student_id)), each bound to its own visit; one row cannot bind both. validate VR valid, reserve VR 200, **validate VS 200 valid:true consumed=false**, writes visit_party(VS, same delegation, source=qr_validate, actor=verifier) + audit `visit_party.qr_validate_record` attributed to SS. |
| 2a VS first | reserve VS 200 while VR is reserved; commit VS 200; handoff VS 200; then commit VR 409 ALREADY_CONSUMED, handoff VR 403 AUTHORIZATION_INVALID. 1 commit / 1 release. |
| 2b VR first | commit VR 200, handoff VR 200; validate VS 200 valid:false ALREADY_CONSUMED; commit VS 409 ALREADY_CONSUMED; handoff VS 403 (x2). 1/1. |
| 2c same session, unbound dismissal | both reserve 200; commit VS 200, commit VR 409 ALREADY_CONSUMED; handoff VS 200, handoff VR 409 NOT_ASSOCIATED. 1/1. |
| 3a expiry | VR reserve ttl 200 ms; validate VS valid:true while live; after expiry VS reserve/commit/handoff 200; commit expired VR 409 RESERVATION_EXPIRED. No cancel route exists (expiry only). VS does NOT need VR to expire: reserve at VS is accepted even while VR is live (2a). |
| 3b close SS | close needs school_admin + reconciliationReportId (422 VALIDATION without it); not driven further (RG-016 flow). SS stays active. |
| 3c same Idempotency-Key across sessions | reserve: 409 IDEMPOTENCY_KEY_REUSE; commit: 409 IDEMPOTENCY_KEY_REUSE; handoff (target = dismissal id): VS 403 AUTHORIZATION_INVALID. |
| 3d audit | VS validate audited with session=SS, actor=verifier; reserve has no audit row; the delegation holds 2 reservation rows. |
| G/P other party | **delegate release at VR + guardian release at VS: 2 commits, 2 release_authorized** (fail-loud). P repeats it with sessions and visits made through the API. |
| G1 same guardian | full flow (arrival, reserve, commit, handoff, confirm-physical) all 200 at VR and VS -> **2 commits, 2 handed_over**. |
| G2 two different guardians | same -> 2 commits, 2 handed_over. |
| G3 delegate VR + guardian VS | same -> 2 commits, 2 handed_over. |
| STD Standard mode | two STANDARD sessions: handoff + confirm 200 at both -> **2 handed_over**. Standard does not use reservations. |
| GR guardian races | pg 24x2: 24/24 rounds double release; 12x3: 12/12 rounds triple release. sqljs/PGlite 6x2, 4x3: all rounds. No 5xx. |
| D delegate commit races (one delegation, 2 or 3 same-date sessions, all reserved, commits concurrent) | always exactly one 200 and no double consume (all drivers). On pg the loser code is sometimes 409 VISIT_MISMATCH instead of ALREADY_CONSUMED: 6/24 rounds (24x2) and 4/12 rounds (12x3). sqljs/PGlite always ALREADY_CONSUMED. 0 5xx. The strict I7 check flags those rounds. |
| races in probe-p2114s (VR commit+handoff vs VS reserve+commit+handoff) | pg 24x2 / 12x3: one release every round (VR), VS refused (reserve 409 VISIT_MISMATCH or commit 409 ALREADY_CONSUMED, handoff 403). |
| S stale (VR,Riley) visit_party row -> consumed delegation | validate 200 valid:false ALREADY_CONSUMED; delegate reserve 409 VISIT_MISMATCH; old reservation commit 409 ALREADY_CONSUMED; party-neutral reserve 409 VISIT_MISMATCH; party-neutral commit 409 VISIT_MISMATCH; verification 201 (harmless); handoff 403 AUTHORIZATION_INVALID (with and without delegationId); confirm-physical with VS commit 409 RELEASE_COMMIT_MISMATCH; **guardian arrival 409 VISIT_PARTY_CONFLICT** (a legitimate guardian is blocked at VR = liveness, not security); GET /v1/visits has no consumed/released leak. VR dismissal stays ready_for_pickup. |
| M malformed reservationId on the delegate commit | sqljs 404; **PGlite/pg 500 INTERNAL** for '' and 'not-a-uuid'. authorizationProtocolService.ts:870-876: isUuid guards the lock UPDATE but not the SELECT. |
| personas (throwaway, seeded state) | Seed has 1 active session (Oak@SEED_SCHOOL_DATE). Second active same-date session via API: OakRcc YES, OakAdmin YES, PineRcc YES (Pine only; Oak 403 CROSS_SCHOOL_DENIED); OakTeacher, OakVerifier, guardians, OakExceptionCover NO (403 ROLE_DENIED). |

## Invariants (e87e7be9, file:line)
- Single-use grant: authorizationProtocolService.ts:961-967 CAS `UPDATE delegation SET state='consumed' ... WHERE id=? AND version=? AND state='active'`; :970-984 confirm read -> ALREADY_CONSUMED/GRANT_REVOKED; :989-997 guarded `release_reservation ... WHERE release_commit_id IS NULL` + unique catch; decideCommit :900. Party-neutral twin :1341-1349, :1362-1365.
- resolveRecordedParty requires delegation state 'active' (:174-206, check :203). This is why pg losers sometimes report VISIT_MISMATCH.
- Handoff authority: dismissalService.ts:427-470 findCommittedConsumption (:445 `d.state='consumed' AND d.consumption_release_commit_id = r.release_commit_id`; :462 commit not bound to another dismissal); refusal :416.
- NOT enforced per student/date: schema.sql:291 dismissal_session UNIQUE(school_id, school_date, id) (includes id, so it enforces nothing); :372 release_reservation_one_commit_per_visit_student is per (session, student, visit); :392 student_dismissal UNIQUE(session_id, student_id) (INV-01 is per session: docs/source-package/specs/13_Test_Strategy_and_Acceptance.md:11); :395 one_handoff per session; visitService.ts:564-576 DISMISSAL_EXISTS per session; authorizationProtocolService.ts:1034-1047 assertNoCommitForVisitStudent per session+visit; :308 partyHasLiveReservation per visit; reserveRelease (:688) has no check for another live reservation of the same delegation; validateQrPresentation (:507) has no cross-visit live-reservation check.
- Session create/start: sessionService.ts:43-97 (insert :72-77), :100-135 (UPDATE :128). No check for an existing active session on the date. Roles: auth/roles.ts:19-22 SESSION_MUTATION_ROLES = school_admin, rcc_operator; register.ts:152-154, :184-186. Standard handoff authorizes on mode alone: dismissalService.ts:569.
