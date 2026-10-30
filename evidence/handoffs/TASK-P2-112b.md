# TASK-P2-112b — QR validate: visitId format + neutral WRONG_SCOPE + visit-binding parity with reserve (NF-17)

- **Owner:** RG Backend. **Assigned by:** RG Coordinator (14:52 CDT; scope addition 15:03 CDT). Local only, synthetic only, no push, no merge.
- **Branch:** `task/P2-112b-qr-validate-visitid`, worktree `/workspace/rideguard-wt-backend-p2112b`.
- **Base:** main `d144108` (rebased from original base `b5c385d`; `services/` and `packages/` are identical across b5c385d / efce4fd / d144108).
- **Commits:** test-first `a2cc7ff` → fix `8fa757b` → scope test-first `4944c94` → scope fix `2feafeb` → negative control `31ad879` → evidence/handoff (tip).
- **Evidence:** `evidence/test-runs/2026-10-30-P2-112b/` (SUMMARY.txt has before/after tables, commands, CDT timestamps).

## What changed (services/cloud-api only)

`src/services/authorizationProtocolService.ts` — `validateQrPresentation`:

1. **visitId format.** After the existing missing-field 422, `if (!isUuid(body.visitId)) throw ApiError(422,'VALIDATION','visitId must be a uuid')`
   (reuses the existing `isUuid` helper). Runs before any DB read; the route stores no idempotency record for a 422.
   Repro: pg and PGlite returned **500 INTERNAL** for not-a-uuid / '123' / 300×'a' / uuid+junk / number; sql.js returned 200 WRONG_SCOPE.
   Empty string was already 422 ('opaqueToken and visitId required', unchanged). Nothing was written in any case, before or after.
2. **Visit binding = reserve's checks (NF-17).** New read-only predicate `validateVisitBindingOk()` calls the reserve helpers unchanged:
   `assertVisitStudentLink` (visit_student + student_dismissal for the session/student not bound to another visit),
   `assertVisitNotDisassociated`, and `assertDelegationDate(grant.school_date, session.school_date)`. It catches only
   `VISIT_MISMATCH` / `VISIT_DISASSOCIATED` / `DELEGATION_DATE_MISMATCH` and maps them to a refusal; any other error propagates.
   It runs **before** `recordDelegateVisitParty`, before lazy expiry and before every grant-state check.
3. **One neutral WRONG_SCOPE.** Every WRONG_SCOPE is `{valid:false, reasonCode:'WRONG_SCOPE', message:'Visit not found in school scope',
   delegationId:null, studentId:null, state:null, authorizationRevision:null, consumed:false}` — the existing visit-not-found text.
   Check 5 (grant missing / other school) and the P2-111 "student not on visit" check now use it (check-5 reword folded in;
   the interim wording 'Grant not found or not for this school' from 8fa757b is gone). Code and status are unchanged (200 WRONG_SCOPE).
4. **Order now:** visit in school → presentation (QR_UNKNOWN) → grant in school (WRONG_SCOPE) → binding (WRONG_SCOPE) → QR_EXPIRED →
   lazy expiry → GRANT_REVOKED / GRANT_EXPIRED / ALREADY_CONSUMED / GRANT_NOT_ACTIVE → creator eligibility → record party + audit.
   The separate P2-111 visit_student block is subsumed by the predicate.

Reserve, commit, handoff, roles, auth scope, migrations, seed and contracts: **not changed**.

## Behaviour changes to note

- **QR_EXPIRED moved after the binding check.** An expired pass presented at a wrong/disassociated/wrong-date visit, or whose grant
  is missing/other-school, now returns neutral WRONG_SCOPE instead of QR_EXPIRED (that is the OBS-8 no-echo requirement: QR_EXPIRED used to
  echo the delegationId). On the correct visit, outcomes are unchanged (controls: valid / GRANT_REVOKED / QR_EXPIRED all as before).
- **No existing test's expected code changed.** P2-111 and P2-004 assertions are unchanged and pass.
- **Upper-case UUID visitId:** before, pg/PGlite found the visit (valid:true) while sql.js did not (pre-existing driver divergence).
  After, all three return neutral WRONG_SCOPE (the format check accepts it; the visit/binding lookups then refuse it on every driver). Teacher clients send canonical lower-case ids.
  Flag only; not normalised here.
- **Teacher-web (P2-112t)** appends the server message after its "Not valid for this visit" prefix; it will now always read
  "… — Visit not found in school scope" for WRONG_SCOPE. Teacher owner may want to drop the suffix for WRONG_SCOPE.

## Fixture changes (assertions unchanged) and why

The seed binds Jordan's `student_dismissal` (sessionOakEnhanced) to `visitOakEnhanced`. With validate now enforcing reserve's
dismissal binding, tests that present Jordan's pass at a **new** visit in that session must bind the dismissal to it, exactly as reserve already requires:
- `test/qr-validate-student-visit-p2-111.test.ts`: helper `bindJordan(visitId)`; C and V3 bind first.
- `test/qr-validate-visitid-format-p2-112b.test.ts` valid control binds first.
- `test/security-fixes-p2-086.test.ts` `qrArrived`: clears a stale, uncommitted dismissal binding left by the previous case
  (`UPDATE student_dismissal SET visit_id=NULL … AND release_commit_id IS NULL`). E2 failed without it
  (`validate-related-files-sqljs-pglite-attempt1.txt`); 34/34 after.

## New tests

- `test/qr-validate-visitid-format-p2-112b.test.ts` — 6 bad variants (422, no writes, idem +0, delegation active/v1/unconsumed) + controls + check5.
- `test/qr-validate-visit-binding-p2-112b.test.ts` — Security (a) dismissal bound elsewhere, (b) disassociated visit, (c) session date ≠ grant
  date (×2), O1 revoked/O2 expired on a wrong visit (no echo), OBS-7 neutral message; each refusal: 200 valid:false WRONG_SCOPE, neutral message,
  no UUID in body, consumed false, zero row changes across visit_party / audit_event / outbox_event / delegation / qr_presentation /
  release_reservation / student_dismissal / visit_disassociation, idem +1, same-key replay byte-identical with no writes. Controls on the bound visit.
- Both run on sql.js + PGlite, and TCP pg with `RG_TEST_TCP_PG=1` (fail loud).

## Results

| | sql.js | PGlite | TCP pg |
|---|---|---|---|
| visitId test, before (a2cc7ff) | 6/10 fail (5 variants 200 WRONG_SCOPE + check-5 msg) | 6/10 fail (5×500 + check-5) | 6/10 fail (5×500 + check-5) — 18/30 total |
| binding test, before (4944c94) | 8 fail | 8 fail | 8 fail — 24/84 (with P2-111 + visitId files) |
| negative control vs efce4fd src | 13 fail | 13 fail | 13 fail — 39/60 |
| after (2feafeb): binding+visitId+P2-111 | pass | pass | pass — 84/84 |
| full suite before (src=base + visitId test) | 1134 / 1121 pass / 12 fail / 1 skip | same | — |
| full suite after | 1154 / 1153 pass / 0 fail / 1 skip | same | — |
| focused pg after (each file ×3 drivers) | | | binding+visitId 60/60; P2-111+P2-004 34/34; P2-110+P2-086 72/72 |
| P2-108d delegate journey (real HTTP, pg) | | | 10/10 (D4 validate valid → D9 handed_over) |

tsc 0; contracts 219/219. Full "before" ran on old base b5c385d (identical src); its 12 failures are all the new visitId test.

## For the Architect (contract — not edited here)

- `422 VALIDATION` in ValidateQr is described only as "opaqueToken or visitId is missing"; it should add "visitId not a uuid"
  (schema already says `format: uuid`).
- The ValidateQr description's check order/messages (check 5 "Grant school/session mismatch", check 10 "Pass is not for a student on this visit")
  and the `studentNotOnVisit` example are stale: all WRONG_SCOPE now share "Visit not found in school scope", and the binding causes
  (dismissal bound elsewhere, visit disassociated, session date mismatch) are new WRONG_SCOPE causes evaluated before QR_EXPIRED / grant state.
  `validate-schemas.mjs:2367` asserts that description text, not server behaviour, so contracts still pass.

## References intentionally left unchanged

- `tests/security/qr-reservation-protocol.ts:116` (Security model; message not asserted).
- `apps/teacher-web/test/validate-reason-p2112t.test.ts` (client copy; message is an input).
- `evidence/handoffs/TASK-P2-097.md` (historical).

## Teardown

See `evidence/test-runs/2026-10-30-P2-112b/TEARDOWN.txt`.
