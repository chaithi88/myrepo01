# TASK-P2-084 — Guardian list reads scoped by eligibility (Security RF-4, P2-083s)

- **Base:** main `4c272ce` (latest at the time of the handoff; it contains P2-083 `019955a`). Work started on `c221b35` and was rebased onto `06ac5ea` and then `4c272ce`. The move from 06ac5ea to 4c272ce changed only `docs/delivery/tasks.csv` and `evidence/status/DAILY_STATUS.md`.
- **P2-083a contracts:** **included**: `62f6067` merged at `1e53459`, with P2-083s `6026a86` merged at `06ac5ea`. P2-083a is consistent with this change. It documents RELATIONSHIP_DENIED for the single plan reads, PICKUP_RESTRICTED for writes, a null-only guardian restrictionRef, restricted links omitted, and the 'See office' hint as PROPOSED only. It adds nothing to `listPickupPlans` / `listDelegations` responses, so no code or shape alignment was needed.
- **Impl:** `75731c9` (originally `113c6ac` on c221b35, then `3ccba93` on 06ac5ea). The evidence commit follows. Branch `task/P2-084-pickup-plans-eligibility`, local only. No migration, no seed change, no contract or app change. RG-016 and SEC-004 stay open.
- Security source: `evidence/handoffs/TASK-P2-083s-security-recheck.md` (commit `6026a86`, now on main via `06ac5ea`), row 2d / RF-4, plus the listDelegations NOTE.

## Change
- New read-only helper `eligibleStudentIds(db, schoolId, guardianUserId, now)` in guardianService.ts returns the guardian's students for which the **shared `guardianEligibility`** is `'eligible'` (≥1 active row and no active row restricted).
- **GET /v1/pickup-plans (`listPickupPlans`):** scoped to `eligibleStudentIds`.
  - Unfiltered list: plans of restricted or expired-only students are **silently omitted**; other children are still listed.
  - `?studentId=` for a non-eligible student → **403 `RELATIONSHIP_REQUIRED`**, this route's existing no-link code, unchanged. Restricted is indistinguishable from no link, with no detail.
- **GET /v1/delegations (`listDelegations`):** visibility scoped to `eligibleStudentIds`; rows for other students are skipped before lazy expiry, so the list writes nothing for them. **Visibility only:** no delegation is voided or changed.

## Behaviour choices (explained)
1. **Code for `?studentId`.** I kept `RELATIONSHIP_REQUIRED` (what the route already returns for an unlinked student and what Security's RF-4 suggests) rather than switching to `RELATIONSHIP_DENIED` (the single-read `GET /pickup-plans/{studentId}` code). This matches the single read's *behaviour* (opaque 403, restricted = no link) without changing the existing unlinked code on this route. The contract's `listPickupPlans` 403 names no code (P2-083a does not touch it). → Architect item 1.
2. **Unfiltered list omits silently**, consistent with RF-1 (restricted child omitted from /relationships and /parent/today).
3. **Restricted guardian and own existing delegations:** hidden from the **list**. **GET /v1/delegations/{id}** and **POST .../revoke** are creator-scoped and unchanged, so the guardian can still read and revoke (cancel) their own delegation by id. Revoke only reduces authority; it is kept as is (the contract says nothing on restriction for revoke). Release is still refused at reserve/commit (P2-082).

## Client impact (no app code changed)
parent-web `listPickupPlans` / `listDelegations` get fewer rows for a restricted or expired-only child. The shapes are unchanged. A `?studentId` call for such a child returns 403 (GuardianApiError). A restricted guardian's own delegation no longer shows in the parent-web list, even though it still exists and can be revoked by id. The UI has no way to reach it except through a stored id.

## Architect items
1. Unify guardian 403 codes: `RELATIONSHIP_REQUIRED` (list ?studentId, delegation create) vs `RELATIONSHIP_DENIED` (single plan reads). Name the code for `listPickupPlans` 403.
2. Restricted guardian's own delegations: hidden from the list but readable and revocable by id. Should the list show them (e.g. revoke-only), or should GET-by-id also be gated? Q2/Q3 (Chandra).
3. Carry-overs from P2-083: the 'See office' hint (PROPOSED in P2-083a) and voiding of existing delegations remain open.

## Tests `services/cloud-api/test/list-eligibility-p2-084.test.ts` — 6 per driver (12)
- unrestricted control (2 children, ?studentId 200)
- multi-student: restricted Jordan hidden, Riley listed, ?studentId=Jordan 403 opaque, nothing written
- restricted via a second active row → hidden
- expired-only → empty / 403; expired + active → listed
- delegations: restricted child's delegation omitted, other kept; nothing written; row not voided; GET-by-id 200 and revoke 200 (unchanged)
- delegations: expired-only → empty; expired + active → visible

| Run | sql.js (CLOUD_DB_DRIVER unset) | PGlite |
|---|---|---|
| New tests pre-fix on base c221b35 (src stashed) | 5 fail / 6 | 5 fail / 6 (10 total; only the control passed) |
| Full cloud-api npm test (final tip) | 723/723 pass | 723/723 pass |

The final runs were on `3ccba93` (impl on 06ac5ea). Its code tree is identical to the final impl on 4c272ce; only board/status files differ. tsc (cloud-api): exit 0. packages/contracts test: 150 passed (includes the P2-083a validators), exit 0. parent-web unit tests: 29/30. The known setup failure in `planChangeCancel.test.ts` (`@rideguard/api-client` not resolvable from the shared symlinked node_modules; same as P2-083 and the base) is unrelated.
An earlier run on `113c6ac` (pre-rebase) had one file-level timeout per driver: `deactivated-owner-reviewer-p2-050e` on sql.js and `dismissal-hold-detail-p2-050b` on PGlite. Their subtests had passed, but the process ended with no exit code. The cause was not confirmed; it looks environmental (box load). Both files passed in the final run; the earlier outputs were overwritten.
Outputs: `evidence/test-runs/2026-10-15-p2-084/*.txt`.
