# DEMO_SCRIPT draft — d448ce9f + migration 0020 (P2-131 dispositions / reconciliation / close)

Status: LIVE now serves d448ce9f + 0020 (cutover Sat Dec 19 2026, 02:52 CST, after Chandra's own yes at 02:48 CST).
No fresh live session date has been created.
Every step below writes (session create/start, dispositions, close). NONE were run on live: Chandra's approval excluded live session writes.
Run them on live only if Chandra authorizes demo writes on live.
Steps verified on the COPY (disposable PG 55433 / API 14000) on Fri Dec 18 2026, 21:15–21:17 CST, are marked [COPY PASS].

Access: localhost only, from this computer's desktop browser. Not reachable from Chandra's own device; never a public URL.
RCC http://127.0.0.1:5173 · Teacher http://127.0.0.1:3002 (/pickup, /classroom) · Parent http://127.0.0.1:3003 · delegate-web http://127.0.0.1:3004

## Rules

- Do not touch historical session bbbb2222-2222-4222-8222-222222222201 (2026-09-25). Do not click RCC "Open / start session" for it.
  Jordan bbbb2222-…221 (ready_for_pickup v1) is reserved for Chandra's guardian journey.
- Use a NEW synthetic session date (rehearsal used 2026-12-21). Never a date that already has a session.
- Lower-case ids. Unique Idempotency-Key per write. No concurrent double-submits. Synthetic reasons only.
- Recorded ids only; placeholders such as guardian-avery-synthetic are rejected (422 DRIVER_PERSON_MISMATCH).

## Recorded ids

- Oak school 22222222-2222-4222-8222-222222222201
- RCC operator 33333333-3333-4333-8333-333333333301 · classroom staff 33333333-3333-4333-8333-333333333302
- school admin 33333333-3333-4333-8333-333333333304 · pickup staff 33333333-3333-4333-8333-3333333333a6
- Avery Quinn (guardian of Jordan and Riley) 33333333-3333-4333-8333-333333333306
- Alice 44444444-…4401 · Bob 44444444-…4402 · Jordan 44444444-4444-4444-8444-444444444404 · Riley 44444444-4444-4444-8444-444444444405
- Quinn vehicle 66666666-6666-4666-8666-666666666601

## Flow (API form; UI equivalents in RCC / Teacher / Parent)

1. RCC: POST /v1/sessions {"schoolId":"22222222-2222-4222-8222-222222222201","schoolDate":"<new date>","mode":"STANDARD","policyRevision":1} → 201. [COPY PASS]
2. RCC: POST /v1/sessions/<sid>/start {"expectedVersion":1} → 200; roster provisioned as expected. GET /v1/dismissals?sessionId=<sid>. [COPY PASS]
3. Avery: POST /v1/pickup-plans/44444444-4444-4444-8444-444444444405/change-requests {"schoolDate":"<new date>","toMethod":"walker"} → 201 applied. [COPY PASS]
4. school_admin: POST /v1/dismissals/<Riley dismissal>/dismiss-other-method {"expectedVersion":<v>,"method":"walker","reasonCode":"school_record"} → 200, otherMethod walker. [COPY PASS]
5. school_admin: POST /v1/dismissals/<Alice>/mark-absent {"expectedVersion":<v>,"reasonCode":"school_record"} → 200; then /revert {"expectedVersion":<v>,"reasonCode":"recorded_in_error"} → 200 expected; mark absent again. [COPY PASS]
6. Show refusals: Bob bus with no plan → 409 METHOD_MISMATCH. [COPY PASS]
7. Reconciliation: school_admin POST /v1/sessions/<sid>/close {"expectedVersion":<v>,"reconciliationReportId":"<uuid>","unresolvedCaseAcknowledgements":[]}
   → 409 DISPOSITION_INCOMPLETE lists remaining students; after dispositions, 409 RECONCILIATION_INCOMPLETE lists open visits/batches. [COPY PASS]
8. Resolve: RCC POST /v1/visits/<vid>/cancel {"expectedVersion":<v>,"reasonCode":"all_students_non_car"}; RCC POST /v1/batches/<bid>/discard {"expectedVersion":<v>}. [COPY PASS]
9. Close again → 200, closure report with disposition counts. [COPY PASS]
10. Parent Today for the new date shows Riley as walker. [COPY PASS]

Known gap: classroom_staff …02 gets 403 CLASSROOM_DENIED (staff_classroom_assignment empty), so Teacher acknowledge-staging / ready
cannot be shown on this DB. RCC batch staging (POST /v1/batches/<bid>/stage) moves a student to staging_requested.
