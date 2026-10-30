# TASK-P2-111: QR validate must check that the pass's student is on the target visit

- Base: main `7129761`. Branch `task/P2-111-qr-validate-student-visit` (local only; not pushed or merged).
- Commits: `fe32993` (failing-first tests + pre-fix run), `3fc3dc8` (fix), `5dea21e` (P2-004 fixture + evidence), plus the handoff/teardown commit.
- Evidence: `evidence/test-runs/2026-10-30-p2-111/` (see `SUMMARY.txt`).

## (1) Validate path and reproduction

`validateQrPresentation` (`services/cloud-api/src/services/authorizationProtocolService.ts`) checks visit-in-school, token, expiry, grant school, grant state and creator eligibility, then `recordDelegateVisitParty` writes `visit_party` (source `qr_validate`) and audit `visit_party.qr_validate_record`. Before the fix it never checked `visit_student`, unlike reserve/commit (`assertVisitStudentLink` → 409 `VISIT_MISMATCH`).

Test: `services/cloud-api/test/qr-validate-student-visit-p2-111.test.ts` (sql.js, PGlite, TCP pg; pg fails loud, no fallback).

| Variant | Pre-fix (all 3 drivers) | Post-fix (all 3 drivers) |
|---|---|---|
| C control, visit [Jordan] | 200 valid, party +1, audit +1, not consumed | same |
| V1 same school, B's visit [Bob] | **200 valid, party +1, audit +1** | 200 valid:false WRONG_SCOPE, 0 writes |
| V2 no shared students [Alice, Bob] | **200 valid, party +1, audit +1** | WRONG_SCOPE, 0 writes |
| V2b visit with no students | **200 valid, party +1, audit +1** | WRONG_SCOPE, 0 writes |
| V3 multi-student [Jordan, Bob] | 200 valid, Jordan row only | same |
| V3b other student [Riley] | **200 valid, party +1, audit +1** | WRONG_SCOPE, 0 writes |
| X1 Oak verifier, Pine visit | WRONG_SCOPE, 0 writes | same |
| X2 Pine RCC, Oak pass | WRONG_SCOPE, 0 writes | same |

In every case: reservation 0, outbox 0, delegation `active/v1/unconsumed`, and one `idempotency_record` row (the route stores every 200 response, including all existing valid:false refusals). Pre-fix 12/24 failed; post-fix 24/24 per driver. Cross-school was already enforced at `authorizationProtocolService.ts:466-481` and `:522-533`. Pre-fix damage was limited to a false "valid" to staff plus a stray `visit_party` and audit row; reserve/commit already refused.

## Fix

The fix requires `visit_student(visit_id, grant.student_id)` and checks it before any write. A refusal returns `200 {valid:false, reasonCode:'WRONG_SCOPE', message:'Pass is not for a student on this visit'}` with no ids echoed and nothing consumed. No new API and no contract, role, migration or seed change.

**Contract flag (Architect):** the validate operation in `openapi.yaml` (1284-1357) does not list `VISIT_MISMATCH`, so I reused `WRONG_SCOPE`. It is the validate route's existing visit-scope reason, and teacher-web shows it as blocked, "nothing recorded". The contract should declare this case (as WRONG_SCOPE or as VISIT_MISMATCH) for validate.

**Fixture change:** `authorization-protocol-p2-004.test.ts`, test "validate leaves grant active when not yet committed". It validated a Riley pass on the Jordan-only `visitOakEnhanced`, so it depended on the bug. It now validates on a visit that carries Riley. The assertions are unchanged.

## Runs

- Full sql.js: 1113 pass, 1 skip, 0 fail.
- Full PGlite: 1113 pass, 1 skip, 0 fail.
- Focused TCP pg:
  - P2-111 + P2-110: 45/45
  - P2-101 NF-9/10/11: 18/18
  - P2-088: 31/31 and 3/3
- tsc: exit 0.
- Contracts: 213 PASS.
- Extra: the p2-108d replay journey on pg passed 10/10.

## (2) Riley Quinn has no `authorized_driver` row: known, documented, OPEN

- `openapi.yaml:1069-1076`: "The handoff also requires an active `authorized_driver` row for the dismissal's student at this school. The row is not matched to the committed party, and no API writes it (seed only). Missing → 403 `AUTHORIZATION_INVALID`. Whether this gate applies to a guardian party … is OPEN for Chandra."
- `evidence/handoffs/TASK-P2-097.md:101-105`: "only the seed writes it (`seed.ts:313-317`; no API)" and "OPEN for Chandra: keep the gate for a guardian party, or rely on D3 `guardianEligibility` alone."
- `evidence/handoffs/TASK-P2-091.md:105`: "PF-2 | Chandra (decision batch item 5) | — | OPEN; skipped, never a failure".
- `docs/delivery/OPEN_DECISIONS.md:68` (P2-109 item 5, UNANSWERED): "Walk-up guardian ID + authorized_driver / PF-2 | Keep both walk-up guardian ID and authorized_driver paths? | Keep both".
- The seed (`seed.ts:312-319`) writes rows only for Alice and Jordan. The current gate is `dismissalService.ts:573-577`. No document names Riley specifically: Riley's missing row is a consequence of this documented gap, not a separately tracked item.

No code was changed for item 2.
