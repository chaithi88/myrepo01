# NEW-STRAND-HOLD — FINAL measurement on `d0d25eb5` (control `501fe3e2`), 3 drivers

> Supersedes the code-read draft. Everything below is **measured** by `tests/security/p2-125s-r2-strand.test.mts` (sql.js, PGlite, throwaway pg :55891; 8 tests, all pass on every driver). Logs: `final-d0d25eb5/strand-fixed-d0d25eb5-<driver>.log`, JSON `final-d0d25eb5/json/strand-<driver>-fixed.json`. Control: `resume/strand-baseline-control501fe3e2-<driver>.log`. Local synthetic only.

## Plain answer

**Does Retain fully recover a committed-then-held student? NO.**

Retain is an exit from `held`, not a recovery. It moves the dismissal to `dismissed_other_method`, which is terminal in the domain machine (`packages/domain/src/states/studentDismissal.ts:58`, `dismissed_other_method: {}`) and means "not collected by car pickup". After Retain the student cannot be released by car again on that school date:

| Measured after commit → hold → Retain (guardian and delegate, committed-only and committed+`release_authorized`: 4 variants, 3 drivers) | Result |
|---|---|
| dismissal state | `dismissed_other_method` |
| fresh reserve-release for the student | **409 STUDENT_UNAVAILABLE**, nothing written (all 4 variants, 3 drivers) |
| fresh visit for the student in the same session | 409 DISMISSAL_EXISTS (one dismissal row per session+student) |
| second operational session for the same date | refused: 409 SESSION_DATE_ACTIVE (migration 0019 + `assertOperationalSlot`) |
| every other dismissal route from `held` (return-to-class, ready, acknowledge-staging, handoff, confirm-physical-handoff, second hold) | each refused 4xx (409 INVALID_TRANSITION / 403 DRIVER_VERIFICATION_REQUIRED / 409 RELEASE_COMMIT_MISMATCH or 403 NOT_AUTHORIZED); student stays `held`; **no table written by any refusal** |

## What happens to the consumed grant and the release-commit record

- **Delegate grant:** stays `consumed`, `consumption_release_commit_id` unchanged by Hold and by Retain (measured before/after). It is single-use: it cannot be re-reserved or re-committed (`GRANT_NOT_ACTIVE` / `VISIT_MISMATCH` after the party is taken over).
- **Release-commit record (`release_reservation.release_commit_id`):** **kept** (still set, `invalidated_release_commit_id` NULL) after Hold and after Retain. Only return-to-class (from `release_authorized`) nulls it and writes `invalidated_release_commit_id` / `invalidated_at`.
- **Does studentDateRelease block the fresh release?** It only compares OTHER sessions of the same school date (`studentDateRelease.ts:44-62`, `session_id <> ?`). Inside the one session the block comes from `STUDENT_UNAVAILABLE` / the single dismissal row, not from studentDateRelease. Cross-session check measured on a **legacy staging** (private DB drops the 0019 index and a second session is activated by DB write; via the API a second operational session is refused): a fresh guardian arrival and reserve in the second session succeed (200), the **commit is refused 409 ALREADY_CONSUMED** because the held student's commit record is still counted. So the kept commit record does block a fresh release elsewhere on that date, as designed for "one release per student per date" (NF-18).

## The supported recovery exists only BEFORE hold (control case, measured)

committed + `release_authorized` → return-to-class (200, state `expected`) → old reservation: `release_commit_id` NULL, `invalidated_release_commit_id` = old commit (history kept) → re-stage (probe stages `ready_for_pickup` by DB write because `request_staging` has no direct route, only `/v1/batches/:id/stage`; `acknowledge-staging` / `ready` from `expected` are refused 409) → fresh reserve 200, commit 200, old verification refused at handoff both before and after the new commit (403 DRIVER_VERIFICATION_REQUIRED), fresh verify + handoff + confirm → **exactly one `handed_over`**. studentDateRelease does not block this because the invalidated reservation is no longer committed.
Q-RTC1 (fail-closed only): after return-to-class the same consumed delegate cannot re-reserve (409 VISIT_MISMATCH) or verify (403 AUTHORIZATION_INVALID), no write. No new authority is created. Not decided; Q-RTC1 stays an unapproved working rule.

## Where the gap is in code

- Domain machine **allows** `held → expected` (`return_to_classroom`, `studentDismissal.ts:55`).
- The service refuses it: `dismissalService.ts:904` `if(row.state!=='release_authorized') throw 409 INVALID_TRANSITION 'Only electronic release authorization can be returned to class'`.
- Hold does not touch the commit; Retain does not either.

## Control `501fe3e2`

No return-to-class route exists (recovery step N/A). Hold → Retain behaves the same (student not recovered; fresh reserve 409 ALREADY_CONSUMED / VISIT_MISMATCH). The second operational session on the same date **starts** at control (200; no 0019), refused at `d0d25eb5`.

## Policy residual for Chandra (item 15) — Security does not decide

NEW-STRAND-HOLD stays **OPEN as a policy residual** (Medium, availability): a student who is held after the guardian/delegate was committed cannot go back to a car release; the only exit is Retain (office/other-method pickup). Options: (a) accept Retain as the only exit (today); (b) allow return-to-class from `held` with the same commit invalidation, reason and responsible-staff rules as the `release_authorized` path (the domain already allows the transition; a service guard change plus races re-run would be needed). Security asks that any (b) change invalidate the commit and old verifications atomically and re-run the return-vs-confirm and return-vs-commit-replay races (see NF-20).
