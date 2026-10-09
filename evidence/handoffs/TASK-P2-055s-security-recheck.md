# TASK-P2-055s: independent security re-check of the NEW-1 fix (P2-048d) and P2-050b E1 (RG Security)

- Reviewed: main **`9c37e96c78a01d37c88a9fb361a498e047bf6ac2`**. It contains P2-048d (`acfd45e`), P2-050b (`42d1918`, merge `b8abe87`, migration 0015) and RCC P2-048c (`4d5fa5a`, `b3f22ac`).
- Branch: `task/P2-055s-security-recheck`, worktree `/workspace/rideguard-wt-security-p2055s`. Local only: not pushed, no PR.
- Evidence: `evidence/test-runs/2026-10-09-p2-055s-security-recheck/` (see README).
- **RG-016 is NOT closed. SEC-004 is NOT closed (`docs/security/findings/SEC-004.md` unchanged). There is no G1.** No findings were edited and no product code was changed. Synthetic and local only.
- Every probe was run on **both** sql.js and PGlite.

## Verdicts

| # | Item | Verdict |
|---|------|---------|
| 1 | NEW-1 exact repro | **PASS** |
| 2 | Backend edge cases 1-7 (P2-048d handoff) | **PASS** (all 7) |
| 3a | Owner left before a later proposal | **PASS** (policy recorded) |
| 3b | Ownership bounce A→B→A→B across proposals | **PASS** |
| 3c | Approve, then become owner, then give it up | **PASS** |
| 3d | Owner-history source and spoofing | **PASS** |
| 3e | Concurrency: owner change vs approval | **PASS** for separation. **NOTE NEW-2** (version-guard TOCTOU, low) |
| 3f | Original separation rules | **PASS** |
| 4 | E1 look at P2-050b | **FAIL**: 4a custody keys accepted; 4b guardian/device_adapter read reasons (**NEW-3**). No restriction_detail leak. Length cap is a NOTE |
| 5 | Migration 0015 additive | **PASS** |
| 6 | RCC P2-048c | **PASS** |
| 7 | Regressions | **PASS** |

## Item 1: NEW-1 exact repro (PASS)

`exceptionsService.ts`:
- `separationIds` (1247-1257) now adds `ownersSinceProposal` (1275-1327).
- The approval pre-check is at 1649-1650.
- The in-transaction re-check is at 1680-1684.
- The resolve gate is at 1189-1199.

Probe `1`, both drivers:
- Case owned by A, a proposal by PROP, then A reassigns to B. The reassignment was done by A and, separately, by ADMIN.
- A's approval is **403 SELF_APPROVAL_FORBIDDEN** ("a case owner at or after the time the proposal was created").
- 0 approval rows were written, the version is unchanged (3→3), and the audit/outbox/idempotency/approval counts are unchanged.
- An independent RESOLVER resolve is **409 SECONDARY_APPROVAL_REQUIRED**, and the case stays in_progress.
- A forged pre-fix-style approval row by A (inserted directly) is not counted: resolve is **409 SECONDARY_APPROVAL_INVALID**, and secondary-review shows `reviewerStillEligible:false` and `authorizesResolution:false`.
- In the P2-054s regression, the old `5d` laundering line now gets 403 instead of 201.

## Item 2: Backend EC1-7 (PASS, verified independently)

- **EC1:** owner at proposal time reassigns, then approves → 403 SELF_APPROVAL_FORBIDDEN.
- **EC2:** REV approves (201), becomes owner, then moves ownership to C.
  - Resolve → 409 SECONDARY_APPROVAL_INVALID, and the read shows `reviewerStillEligible:false`.
  - A REV re-approval → 403.
  - A fresh approval by D → 201, and resolve → 200.
- **EC3/EC6:** A owned the case only before the proposal → approve 201, resolve 200.
- **EC4:** a new proposal resets the window.
  - A on P1 after the reassignment → 403.
  - D on the superseded P1 → 409 PROPOSAL_SUPERSEDED.
  - A on P2 → 201.
  - The current owner B on P2 → 403.
- **EC5:**
  - A create-time owner with no assignment audit → 403.
  - Legacy rows (`state_version` NULL) fall back to timestamps: an assignment after the proposal → 403; a **tie** → 403 (conservative); before the proposal → 201.
- **EC7:** a past owner acting as resolver is not restricted → 200 (as stated in the handoff).

## Item 3: own edge cases

- **(a)** Intended policy (handoff EC6, and the rule "owner at the time of the proposal or after"): someone who owned the case only before the current proposal may approve it.
  - Actual: A leaves after P1, so A is refused on P1 (403).
  - A new P2 is created after A left, and A is allowed on P2 (201). This matches the policy.
  - Note for Chandra: by policy, an owner can step away and then approve the next proposal.
- **(b)** Bounce A→B→A→B after P1.
  - On P1: A 403, B 403, C 201.
  - P2 is created while B owns the case: A 201, B 403.
  - Then B→A→B after P2: A's P2 approval no longer counts (resolve 409 SECONDARY_APPROVAL_INVALID).
  - C approves P2 (201), and resolve → 200.
- **(c)** C approves, becomes owner, then gives ownership up.
  - Resolve → 409 SECONDARY_APPROVAL_INVALID.
  - The stored row keeps `valid=1`: it is not invalidated, only excluded at the gate, as documented.
- **(d)** Owner-history source.
  - History comes from `audit_event` rows with `action='exception_owner_assign' AND outcome='success'`, scoped by `school_id` and `entity_id`, plus `exception_case.owner_user_id` (1285-1306).
  - The only writer of that action is `assignExceptionOwner` (1928-1930, a fixed literal). No route writes an audit action taken from the client; verificationService's dynamic insert uses the fixed `driver_verification.recorded`.
  - The only `owner_user_id` writers are create (835) and assign (1910).
  - Client fields: `ownerHistory`, `pastOwners`, `ownerUserId`, `owner` and `previousOwnerUserId` on approval → 422 VALIDATION. An extra key on the owner route → 422.
  - Replays:
    - An owner-assign same-key replay → 200 and writes no audit row (1→1).
    - An approval same-key replay after the approver became owner → the stored 201 is replayed with no new row, and the gate still excludes the approver (409). A fresh-key approval → 403.
  - Stale cache: none. The set is re-read from the database on every call and again inside the transaction.
  - Cross-school:
    - Ownership churn on a Pine case does not affect an Oak case (MULTI approves the Oak case: 201).
    - A forged **Pine-scoped** owner audit row naming D on the Oak case id is ignored (D: 201).
    - A Pine exception_operator assigning the owner on the Oak case → 404.
  - Residual: history lives in the audit table, so anyone with direct database write access could change it. No API can.
- **(e)** Concurrency. The separation check runs **inside** the approval transaction (1680-1684).
  - When ADMIN makes C the owner between C's pre-check and C's write transaction → **403 SELF_APPROVAL_FORBIDDEN**, 0 rows.
  - In 10 parallel rounds of approve(C) and owner→C at the same version, the result was always one 201 and one 409 STALE_VERSION. A C approval was never counted while C owned the case (0 violations).
  - **NEW-2 (low, pre-existing pattern, not a separation bypass).** Approval (1713-1724) and proposal (`proposeExceptionResolution`, ~1500-1509) check the version after the write as `updated.version === expectedVersion+1`. They do not check that their own `UPDATE ... WHERE version = ?` changed a row, and the transaction does not compare the re-read `caseNow.version`.
    - If exactly one other write lands between the pre-check and the transaction, the stale `expectedVersion` is accepted.
    - Approval: owner A→D commits in that window (v2→v3), and C's approval with v2 → **201**. The case stays at v3, so the approval's version bump is lost. The audit shows `secondary_approval@3, owner_assign@3`.
    - Proposal: owner A→D commits mid-proposal, and the proposal with v1 → **201**. The audit shows `resolution_proposal@2, owner_assign@2`, a state_version **tie**. P2-048d assumes no ties.
    - Separation stays conservative on the tie: the `>=` rule counts the assignment as after the proposal, so both A and D are refused (403).
    - Controls: resolve (970) and owner-assign (1903) re-check the version inside the transaction and correctly return 409 STALE_VERSION in the same race.
    - Suggested fix: in approval and proposal, check `Number(caseNow.version) !== expectedVersion` inside the transaction (or check the UPDATE's change count).
- **(f)** The original separation rules still hold:
  - proposer, creator and current owner → 403;
  - `breakGlass` / `emergencyOverride` → 422 BREAK_GLASS_FORBIDDEN;
  - approver-sent `evidenceRevision` / `proposedResolution` → 422 EVIDENCE_REVISION_SERVER_OWNED / PROPOSAL_SERVER_OWNED;
  - the approver acting as resolver → 403 RESOLVER_IS_APPROVER;
  - `breakGlass` on resolve → 422;
  - a new proposal invalidates approvals (0 valid), and resolve → 409 SECONDARY_APPROVAL_STALE.
- The P2-042f regression (original 10 items, obs a-f) is 29/29 on both drivers.

## Item 4: E1 look at P2-050b (FAIL)

- **4a Custody keys on hold/retain: FAIL (low).**
  - `restrictionDetail`, `custodyNarrative`, `custodyText`, `custodyDetail` and `narrative` on `POST /v1/dismissals/:id/hold` and `/retain` → **200**, not 422 RESTRICTION_DETAIL_FORBIDDEN.
  - The routes (register.ts 721-799) call only `assertNoBayFields`. They have no custody-key or unknown-key rejection.
  - The values are dropped silently: they are not stored in the row, audit, outbox or idempotency response, and not echoed. So nothing leaks, but the E1 refusal contract is not enforced on these two routes.
- **4b Who can read reasons: FAIL (medium, NEW-3).**
  - Snapshot and SSE are role-gated by `LIVE_SESSION_READ_ROLES` (register.ts 806-833).
  - **`GET /v1/dismissals` (register.ts 562-574) has no `requireRole`.** OpenAPI calls this "any resolved actor in school scope", as built and unchanged since before P2-050b.
  - With P2-050b, each held/retained row now carries `reason`, `responsibleStaffId` and `safeDisposition` for **every student in the session**. Results:
    - Guardians (synthetic and seeded Avery) and `device_adapter`: list 200 **with reasons**; snapshot/SSE 403 ROLE_DENIED.
    - school_admin, userOakRcc, pickup_staff, enhanced_verifier, exception_operator and the cover user (pickup_staff): list, snapshot and SSE all 200 with reasons.
    - classroom_staff with no assignment: empty list.
    - Cross-school: a Pine user with the Pine header → 404 SESSION_NOT_FOUND on list, snapshot and SSE. A Pine user with the Oak header → 403 CROSS_SCHOOL_DENIED. Pine guardian → 404 on list.
    - Parent Today (Avery) does not contain the reason.
  - **This widens obs d.** Before P2-050b, the same reason text was readable only through `GET /v1/audit-events` (school_admin, rcc_operator, exception_operator; pickup, classroom, guardian and device_adapter were 403). Now it reaches pickup_staff, enhanced_verifier and classroom_staff (their assigned room) through snapshot/SSE, and guardians and device_adapter through the ungated list.
  - The contract does not say guardians may see staff hold reasons.
  - Suggested fix: gate `GET /v1/dismissals` with `LIVE_SESSION_READ_ROLES` (or strip hold detail for non-staff). This needs an Architect/Chandra decision on the contract.
- **4c restriction_detail: PASS.** A `restriction_detail` sentinel on a custody case for the same student or dismissal did not appear on any surface for any reader.
- **4d Length cap: NOTE for Chandra (not a gate; no crash or denial of service observed).**
  - A 1,000,000-char hold `reason` → 200. It is stored **three times**: `hold_reason` 1,000,000, `audit_event.reason` 1,000,000, and the idempotency `response_body` 1,000,355.
  - Response sizes: the hold response is 1.0 MB; list, snapshot and SSE are about 1.0 MB each.
  - Five held rows of 1 MB in one session give a 5.0 MB snapshot, and SSE sends 5.0 MB **per connected client on every etag change**.
  - Response times stayed under 200 ms and the server stayed responsive.
  - Retain `safeDisposition` is also uncapped (1,000,000 → 200).
  - A body over Fastify's 1 MiB default returns **500 INTERNAL**, not 413. This is pre-existing: the error handler at register.ts 87-102 maps non-ApiError errors to 500.
- **4e Free-text custody content (obs d):** this remains the existing residual. The new fields **widen** it, by sending reasons to more readers (4b), not by adding a new input.

## Item 5: Migration 0015 additive (PASS)

- 4 × `ALTER TABLE student_dismissal ADD COLUMN IF NOT EXISTS`, all nullable with no default.
- No DROP, DELETE, UPDATE, TRUNCATE, RENAME, ALTER COLUMN or NOT NULL.
- `schema.sql` (TEXT×3 + UUID) and `schema.sqlite.sql` (TEXT×4) add the same 4 columns. `sqlite-additive-columns.ts` has 4 entries.
- Applying it twice more on populated PGlite left rows and counts unchanged ([7,36,134,29] → same).

## Item 6: RCC P2-048c (PASS)

- `apps/rcc/src` has no calls to guardian-only routes. The only matches are block-copy strings in `c3Actions.ts`.
- The approval body is `{expectedVersion, proposalId}` (`secondaryApproval.ts:196`, `types.ts:227`), with no proposal or evidence-revision fields.
- The owner body is `{expectedVersion, ownerUserId, reason}` (`ownerAssign.ts:141`).
- vitest: 19 files, **179/179**.
- Note: the RCC pre-block covers only the proposer and the current owner. A past owner's approval is sent and refused by the server (403), which is the authoritative check. This is UX only.

## Item 7: Regressions (PASS)

- userOakRcc is `[["rcc_operator","pickup_staff"]]` and the cover user is `[["pickup_staff"]]`. userOakRcc gets 403 on approve and on owner-assign.
- seed.ts, ids.ts and auth/ have no diff a505fec..9c37e96.
- Disassociated visits are refused at handoff, reserve, commit and batch, with no re-link: P2-054s regression 15/15 on each driver.
- The six blocked types: 36 attempts, all RESOLUTION_NOT_ALLOWED/EVIDENCE_REQUIRED, none resolved. D1 is in P2-042f regression item 5.

## Test counts

| Run | sql.js | PGlite |
|-----|--------|--------|
| cloud-api `npm test` (full) | 373/373 | 373/373 |
| Focused P2-048d + P2-050b + P2-048b (files loop over both drivers) | 79/79 (both drivers combined) | |
| probe-p2055s (new) | 13/13 | 13/13 |
| P2-054s regression probe | 15/15 | 15/15 |
| P2-042f/P2-045s regression probe | 29/29 | 29/29 |
| `tsc --noEmit` (cloud-api) | exit 0 | |
| apps/rcc vitest | 179/179 | |

## New observations

- **NEW-2 (low):** version-guard TOCTOU in approval and proposal. A stale `expectedVersion` is accepted when one other write lands between the pre-check and the transaction. The case version bump is lost and the audit `state_version` can tie. This is not a separation bypass, because the past-owner rule stays conservative on ties.
- **NEW-3 (medium):** `GET /v1/dismissals` is not role-gated. With P2-050b it serves staff hold/retain reasons, staff ids and safeDisposition for the whole session to guardians and device_adapter. This widens obs d.
- **4a (low):** hold/retain accept custody keys without a 422. The values are dropped and not stored.
- **NOTE:** there is no length cap on hold/retain reason or safeDisposition. Storage is about 3×, snapshot/SSE fan-out is unbounded per row, and an oversize body returns 500 instead of 413.

RG-016: still open. SEC-004: still open, file unchanged. No G1.
