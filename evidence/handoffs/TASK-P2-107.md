# TASK-P2-107 — NF-16 invitation approve/deny is check-then-write (Backend)

Branch `task/P2-107-invitation-approve-atomic` (worktree `/workspace/rideguard-wt-backend-p2107`), based on `42594c7`
(P2-105 tip `4dac2df` + REBASE-READY) on main `6e95e91`. Local only, nothing pushed or merged.

## Commits
| SHA | What |
|---|---|
| `59ecc33` | Failing-first tests `services/cloud-api/test/invitation-decide-atomic-p2-107.test.ts` (sqljs, PGlite, TCP pg; fail-loud) + pre-fix run |
| `17d3c27` | Fix: `decideInvitation` approve/deny = one conditional transition gated on row count |
| `0d5349f` | Failing-first X3 (accept lazy-expired between check and write) + pre-fix run |
| `25f4509` | Accept gate: `acceptInvitation` = one conditional transition gated on row count (**scope extra, flagged**) |
| evidence commit | `evidence/test-runs/2026-10-30-p2-107/` + this handoff |

## Fix
`guardianService.ts` `decideInvitation` (now :628+): the up-front checks and their order are unchanged (404, 403s,
INVITATION_EXPIRED, INVITATION_NOT_OPEN, VERSION_CONFLICT). The write is now, in one `db.transaction`:
`UPDATE guardian_invitation SET state, decided_at, decided_by_user_id, version WHERE id=? AND school_id=? AND version=?
AND state IN (open states) AND (expires_at IS NULL OR expires_at > now)`. If `changes !== 1` the request lost; it re-reads
the row and throws the same frozen code the checks would have thrown (`throwLostInvitationTransition`, :609-626).
For approve, the relationship is inserted in the same tx only by the winner, and only if no current relationship for
(school, guardian, student) exists. A unique violation (23505 / `UNIQUE constraint failed`) is mapped to the same
loser 409 path, so it can't surface as a 5xx. On pg the UPDATE takes the row lock and re-evaluates the WHERE after a
concurrent commit, so exactly one of approve/deny/expire wins.

`acceptInvitation` (:496+, commit `25f4509`) had the same unchecked UPDATE (Security X3: 200 with an expired body).
It now adds `state IN (open) AND expires_at > now` to its WHERE and gates on row count → 409 `INVITATION_TOKEN_CONSUMED` /
`INVITATION_EXPIRED` / `INVITATION_NOT_OPEN` (all already in the accept contract). It's a separate commit so it can be dropped if
the Coordinator wants it out of P2-107.

Lazy expire (`expireOpenInvitations`, :348) was already conditional (`state IN open AND expires_at <= now`), so it can't
flip an approved or denied invitation. Test L1 covers this on all drivers; it passed both before and after the fix. No change.

Audit: approve/deny/accept routes write no `audit_event` rows today (checked). Losers write nothing (the tx rolls back and
there's no idempotency record for a thrown request), so nothing changes there.

## Before / after (per driver)
See `evidence/test-runs/2026-10-30-p2-107/SUMMARY.txt`. New tests: pre-fix 11/30 pass (sqljs 5/10, PGlite 5/10, pg 1/10);
post-fix 33/33. Security's unchanged P2-106s probe: pre 26/2, 26/2, 24/4 → post 28/0 on all three drivers. pg race stats
post-fix: 5xx=0, no duplicate or orphan relationships, no relationship on a denied or expired invite, exactly one 200 per round.
Full sql.js 1075/0/1 skip, full PGlite 1075/0/1 skip, focused 3-driver 99/99, P2-014 pg 15/15, P2-002 pg 13/13, tsc 0, contracts 206/0.

## Proposals (not done)
1. **Partial unique index** (migration, Architect/DB call):
   `CREATE UNIQUE INDEX guardian_student_relationship_one_current ON guardian_student_relationship (school_id, guardian_user_id, student_id) WHERE effective_to IS NULL;`
   The existing key includes `effective_from`, so two inserts in different milliseconds are both allowed. The fix prevents
   that through the invitation row lock plus the in-tx existence check. The index would be a belt-and-braces DB guarantee.
   Check for existing duplicates before adding it.
2. **Contract wording drift** (Architect, contract not edited): `openapi.yaml` approveInvitation (~:1883-1894),
   denyInvitation (~:1946-1957) and acceptInvitation (~:2008-2018) cite `guardianService.ts` line numbers from `3186fb1`
   (e.g. `:612-626`) that no longer match. Suggest adding: "The same 409 codes are also returned when a concurrent
   request (lazy expiry, another decision, or another accept) changes the invitation after the checks; exactly one
   concurrent transition succeeds; never 5xx." No new codes are needed.
