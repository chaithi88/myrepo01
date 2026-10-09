# TASK-P2-054s: RG Security re-check of P2-048b

- Reviewed: main `a505fece8634a7dff10830d40f7bece8bb8f161c` (merge of `e8d52cf` impl + `39b4bab` handoff; first parent `c5a7522`).
- Branch: `task/P2-054s-security-recheck` (worktree `/workspace/rideguard-wt-security-p2054s`), cut from `a505fec`. Local only, not pushed.
- Evidence: `evidence/test-runs/2026-10-09-p2-054s-security-recheck/` (README lists every file, driver, re-run).
- Read-only review. No product code, seed, findings, RG-016 or SEC-004 edits. **RG-016 is NOT closed. SEC-004 is NOT closed. No G1.** Synthetic/local only.

## Result per item (every probe on sql.js AND PGlite; identical outcomes)

| # | Item | Result | Code / evidence |
|---|------|--------|-----------------|
| 1 | VISIT_DISASSOCIATED at handoff | **PASS** | `dismissalService.ts:213` fail-fast + `:264` in-tx guard (`applyTransition` `:143`). Probe `1:` STANDARD + ENHANCED, unlinked + pre-linked dismissal, same-key retry and userOakRcc: all 409, full snapshot unchanged, state stays `ready_for_pickup`, no release_commit_id. Race (disassociation injected between fail-fast and tx) => 409, dismissal unchanged. Clean-visit control 200. |
| 2 | reserve-release + commit-consumption; post-reserve disassociation; rejection writes nothing | **PASS** | `authorizationProtocolService.ts:302` + `:324` (tx) and `:442` (commit tx, before any write). Probe `2:` reserve 409 with nothing written (reservation/audit/outbox/idempotency/signal/delegation); reserve race 409, +0 reservations. Reserve OK -> disassociate -> commit 409 x3 (same key, retry, other actor); delegation `active` v1, reservation not committed/expiry unchanged, all counts unchanged. NOTE: same-key reserve replay after disassociation returns the stored reservation (no write); commit still 409. |
| 3 | No re-link | **PASS** | Probe `3:` visit stays `queued`/null vehicle+family, resolve re-link 409 INVALID_TRANSITION, batch 409 VISIT_DISASSOCIATED. P2-045s/P2-042f regress probe 29/29 both drivers (bypass sequence, batch create/stage/exit block). P2-048b diff has no `UPDATE vehicle_visit` / `visit_disassociation` writes. |
| 4 | Owner route `POST /v1/exceptions/:id/owner` (`register.ts:1613`, `exceptionsService.ts:1755`) | **PASS** (+ NOTE 4b) | 4a: userOakRcc, rcc_operator, pickup_staff, cover, teacher, verifier, guardians, classroom => 403 ROLE_DENIED; deactivated exop 403; Pine exop 404; Pine exop with Oak header 403 CROSS_SCHOOL_DENIED; nothing written. 4c: missing/null version 409 VERSION_REQUIRED, stale 409 STALE_VERSION, 0/string 422 VALIDATION, reason/extra keys/restrictionDetail/bay/no key rejected. 4d: audit has actor, before/after owner, school, recorded_at, reason, state_version; restriction sentinel absent from audit and outbox; outbox payload exactly the P2-048a fields. Idempotency: replay 200, one audit; different body 409 IDEMPOTENCY_CONFLICT. |
| 4b | Owner eligibility | **NOTE** | Guardian, deactivated, unknown, other-school, Pine-exop-with-Oak-guardian => 422 OWNER_NOT_ELIGIBLE. **Cover (pickup_staff only), classroom_staff, rcc_operator, enhanced_verifier are accepted** (`staffRolesAtSchool` `:648`, `STAFF_ROLES` `:54`). This matches the P2-048a contract ("active staff ... at that school") but not the brief's expectation that the cover user is rejected. Ownership grants nothing (item 5), but a pickup_staff owner satisfies the A2 "named owner" close check while being unable to act on the case. Policy decision for Coordinator/Chandra. |
| 5 | Ownership grants nothing | **PASS** on listed checks; **NEW-1** below | 5a: membership table and `/v1/me` unchanged; classroom_staff owner gets 403 on handoff, reserve, commit, batch, authorize-exit, resolve, propose, approve, reassign, memberships, close. 5b: new owner approve 403 SELF_APPROVAL_FORBIDDEN. 5c: approver made owner => resolve 409 SECONDARY_APPROVAL_INVALID. 5e: 36 resolves on the six types with resolver as owner (+ approvals for B1) => 422 RESOLUTION_NOT_ALLOWED / EVIDENCE_REQUIRED, none resolved. |
| 6 | userOakRcc / cover / seed | **PASS** | userOakRcc `[rcc_operator, pickup_staff]`, 1 row, 403 on owner route; cover `[pickup_staff]`, 1 row. `git diff c5a7522 a505fec` and `488df15 a505fec` on `seed.ts`, `ids.ts`, `database/`, `apps/rcc`: empty. |
| 7 | Gap (a): reserve without visitId | **Fail-closed later (accepted residual, fix recommended)** | see below |
| 8 | Gap (b): owner assignment on resolved case | **Accepted residual (fix recommended)** | see below |
| 9 | Regressions | **PASS** | Regress probe 29/29 both drivers; only diffs vs 4606f78 are the intended `i:`/`iv:` lines. Fixes a, b, c, f and original 10 items pass. sql-prep: 19 role/permission statements, 0 WHERE uses, P2-048b adds none. |

## NEW-1 (medium): owner self-reassignment launders owner/approver separation

The gates read only the **current** owner (`separationIds` `exceptionsService.ts:1230`). An
exception_operator who owns a B1 case can reassign ownership to someone else through the new
route (self as actor), then approve the proposal; an independent resolver then resolves.
Probe `5d:` (both drivers): owner approve 403 -> self-reassign away 200 -> ex-owner approve 201
-> RESOLVER resolve **200**. Before P2-048b the owner was fixed at create, so this path is new.
Suggested fix: invalidate pending approvals on owner change (P2-048a open question 5), and/or
treat anyone who owned the case at or after proposal time as ineligible to approve; optionally
forbid an owner reassigning their own case.

## Gap (a): reservation without visitId

- Who can call: pickup_staff only (`RELEASE_COMMIT_ROLES`). Guardians, classroom, verifier => 403. Delegates have no account and delegate-web does not call reserve/commit.
- Probe `7:` (both drivers): visit disassociated; reserve **with** it 409; reserve **without** visitId (or `null`) 200; commit 200, delegation `consumed`; `release_reservation.visit_id` null, so nothing ties this consumption to the disassociated visit.
- The student is still not released by this: the dismissal handoff with the disassociated visit is 409; with a clean visit in the Enhanced session 403 DRIVER_VERIFICATION_REQUIRED; confirm-physical-handoff with the delegation's commit id 409 RELEASE_COMMIT_MISMATCH.
- Related: reserve accepts **any** clean visit in the session (an unrelated visit with no vehicle/family => reserve 200, commit 200). visitId is not bound to the student, family, or vehicle, so the reserve/commit check only covers what the caller supplies.
- Rating: **fail-closed later** at `/dismissals/{id}/handoff` (not a release bypass). Accepted residual: a one-time delegation can be consumed against a disassociated observation with no visit link.
- Fix: for Enhanced mode, require visitId at reserve (or resolve it server-side from the validated presentation / driver_verification), check the visit belongs to the student's session and family or verified driver, and refuse commit when `reservation.visit_id` is null.

## Gap (b): owner assignment on a resolved case

- Probe `8:` (both drivers): assign on a resolved case 200; state stays `resolved`, resolution unchanged, version +1, audit + `exception.owner_assigned` event written. Visit and disassociation rows unchanged. Re-resolve and propose 409 ALREADY_RESOLVED; new owner gains no roles.
- B1 resolved case: approval rows unchanged, but `GET secondary-review` `approvedForCurrentRevision` flips true -> false after making the approver owner (read-model only; nothing reopens).
- Closed session: assigning an owner to a case in a closed session is accepted; the closure report is unchanged and session stays closed.
- Rating: **accepted residual**. It cannot reopen, change the resolution, or grant anything; impact is post-hoc rewriting of accountability and a confusing review read.
- Fix: 409 (e.g. `CASE_TERMINAL`/`ALREADY_RESOLVED`) on resolved/closed cases, and probably on cases whose session is closed.

## Other observations

- PGlite returns idempotent replay bodies with jsonb key order; content is equal (deepEqual passes). Driver-only, no impact.
- Deactivated exop caller is 403 CROSS_SCHOOL_DENIED (actor resolution), not ROLE_DENIED. Fine.
- Exop self-assign as owner is accepted (no rule against it).

## Tests

| Run | Result |
|-----|--------|
| `npm test` (sql.js) | 334/334 |
| `CLOUD_DB_DRIVER=pglite npm test` | 334/334 |
| `test/disassoc-owner-p2-048b.test.ts` | 40/40 (20 per driver) |
| `tsc --noEmit` | exit 0 |
| P2-054s probe | 15/15 sql.js, 15/15 PGlite |
| P2-042f regress probe | 29/29 sql.js, 29/29 PGlite |
| RCC | not run: P2-048b does not touch `apps/rcc` |

RG-016 and SEC-004 remain open. `docs/security/findings/SEC-004.md` unchanged. No G1.
