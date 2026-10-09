# TASK-P2-057s: final RG-016-wave independent security re-check (RG Security)

- Reviewed: main **`f19e4a7d3cb33b72720b0c6680a3ffd7e9bb7e51`**. Previous reviewed base: `9c37e96c78a01d37c88a9fb361a498e047bf6ac2`.
- Scope: P2-056 (NEW-3, 4a, NEW-2, 413/400), P2-050d, P2-050e, P2-048f eligible-owners route, RCC P2-048h.
- Branch `task/P2-057s-security-recheck`, worktree `/workspace/rideguard-wt-security-p2057s`. Evidence only; no product code changed. Not pushed, no PR.
- Synthetic/local only.
- **RG-016 is NOT closed. SEC-004 is NOT closed. There is no G1.** No finding file was edited.

Evidence: `evidence/test-runs/2026-10-09-p2-057s-security-recheck/` (README lists every file).

## Per item

| # | Item | Result | Evidence |
|---|------|--------|----------|
| 1 | NEW-3 `GET /v1/dismissals` gated | **PASS** | `register.ts:577-581` `requireRole(actor, LIVE_SESSION_READ_ROLES)` before the sessionId check. Probe 1a: Avery, test guardian, device_adapter, Pine guardian get 403 ROLE_DENIED on list (with and without sessionId), snapshot, SSE, audit; HEAD 403; no body. Staff (admin, userOakRcc, rcc-only, pickup, verifier, exop, cover) 200 with reasons; unassigned classroom_staff 200 with no reasons (classroom scope). Pine exop: Pine header 404, Oak header 403 CROSS_SCHOOL_DENIED. Idempotency replay is actor-bound (`idempotency.ts:27-29`) and behind the role check: guardian/device with the staff key get 403. Parent Today, relationships, delegations: no reasons. Exception list/get and eligible-owners: no reasons. No new GET route except `/eligible-owners`. |
| 2 | 4a custody keys on hold/retain | **PASS** | `actor.ts:128-146`, `register.ts:743,787`. All 5 keys x values (string, null, "", object) on hold and retain: 422 RESTRICTION_DETAIL_FORBIDDEN; audit/outbox/idempotency/row counts and both rows unchanged; the Idempotency-Key is not burned (clean retry with same key 200). Runs before Idempotency-Key check; 403 for non-staff first. Exact top-level key match only (`RestrictionDetail`, nested keys pass and are ignored, not stored); custody wording in `reason` is stored (obs d). |
| 3 | NEW-2 in-tx version check | **PASS** | `exceptionsService.ts` propose in-tx re-read (P2-056 block in `proposeExceptionResolution`), approval in-tx check after separation. One write between pre-check and tx: proposal vs owner, proposal vs proposal, approval vs owner, approval vs approval all 409 STALE_VERSION; approval vs superseding proposal 409 PROPOSAL_SUPERSEDED with 0 valid approvals; no row written, version = base+1, audit state_versions unique. Parallel 12 rounds x 4 mixes (proposal|owner, approval|owner, approval|approval, proposal|proposal|approval): exactly one winner, no lost bump, no duplicate audit state_version, both drivers. |
| 4 | 413/400 | **PASS** | `register.ts:99-112`. >1 MiB: 413 PAYLOAD_TOO_LARGE on hold, retain, proposal, approval, owner, create exception, resolve, session close, memberships. Malformed, empty and `__proto__` JSON: 400 VALIDATION. Nothing written in any case. **No reason length cap added** (1,000,000-char and 1,048,000-char reasons accepted) - stays a Chandra decision. |
| 5a | Retain staff parity | **PASS** (with LOW note) | `dismissalService.ts:104-112` one `assertResponsibleStaff` for hold and retain. Guardian, Avery, device, Pine staff, Pine exop, deactivated membership, unknown: 422 RESPONSIBLE_STAFF_INVALID on both, nothing written; Oak pickup/classroom/admin/exop/rcc/verifier/cover: 200 on both. Hold==retain for every candidate. Note: a user whose **app_user** is deactivated (membership still active) is accepted on both (`findResponsibleStaffMember` `:79-89` checks membership only) - see D-3. PGlite: non-uuid id is 500 (D-4). |
| 5b | Hold/retain audit inside tx | **PASS** | `dismissalService.ts:450-453,522-524`. Audit-insert trigger forced failure: hold, retain and retain-from-held 500; all global counts and rows unchanged; same Idempotency-Key works after the trigger is dropped. Both drivers. |
| 6 | P2-050e deactivated owner/reviewer | **PASS** | `exceptionsService.ts` `staffRolesAtSchool` / `assertCreateParticipants` / `eligibleReviewerIds` (JOIN app_user). Both deactivation forms (app_user, membership): create owner 422 OWNER_NOT_STAFF, create reviewer 422 REVIEWER_NOT_QUALIFIED, nothing written; reassign 422 OWNER_NOT_ELIGIBLE; HTTP approval by deactivated user 401 / 403 CROSS_SCHOOL_DENIED. Approve then deactivate: reviewerStillEligible false, resolve 409 SECONDARY_APPROVAL_INVALID, nothing written; reactivate -> resolve 200. In-tx races (deactivate between pre-check and tx): create 422, approval 403 ROLE_DENIED with 0 rows, owner-assign 422. |
| 7 | RCC P2-048h + eligible-owners route | **PASS** | Route `register.ts:1634-1638` (EXCEPTION_OWNER_ASSIGN_ROLES) + service re-check. admin/exop 200; userOakRcc, rcc-only, pickup, classroom, verifier, cover, guardians, guardian+pickup, device 403; HEAD 403; Pine (Pine header) 404, Pine exop (Oak header) 403 CROSS_SCHOOL_DENIED; unknown/malformed 404. Body keys exactly userId/displayName/roles; list equals oracle of active Oak staff; no guardian-only, device, Pine, deactivated users; guardian+pickup listed with staff roles only; no email/phone. Read writes nothing. Listed userOakRcc assigned owner still 403 on approve/resolve/reassign/eligible-owners; roles unchanged. RCC fetches only for admin/exop (`ownerAssign.ts:65`, `useOpsWorkspace.ts:585`), choices only from server, `/v1/me` choice path removed; no guardian-only call sites (`rcc-grep.log`). RCC vitest 200/200. |
| 8 | Regressions | **PASS** | P2-042f 29/29, P2-054s 15/15, P2-055s 13/13 on both drivers; changed lines are only the fixes (see README). NEW-1 holds; disassociated visits refused at handoff, reserve, commit, batch; six blocked types not resolvable, D1 holds; session close/reopen school_admin-only and atomic; sql-prep/db layer unchanged in range. |
| 9 | userOakRcc / seed / migrations | **PASS** | userOakRcc `[rcc_operator, pickup_staff]`, 1 membership row; cover `[pickup_staff]`, 1 row. `git diff 9c37e96 f19e4a7` of seed.ts, ids.ts, roles.ts, `database/`, `src/db/`: empty. No migration in range (nothing to apply twice; 0014/0015 apply-twice re-run in regressions, unchanged). |

## Still open

### Chandra decisions (state at f19e4a7 - none changed)

| Decision | State now | Evidence |
|---|---|---|
| Owner eligibility | Unchanged: any active Oak staff role (pickup, classroom, verifier, rcc_operator, cover) can be owner and is listed by eligible-owners | regress-p2054s 4b; probe 7b |
| Enhanced visitId (gap a) | Unchanged: reserve without visitId 200, commit consumes; release still blocked at handoff | regress-p2054s 7 |
| Owner change on resolved cases / closed sessions (gap b) | Unchanged: accepted (version bump + audit; nothing reopens) | regress-p2054s 8 |
| Reason length cap | Unchanged: no cap; transport 1 MiB limit now returns 413 | probe 4; regress-p2055s 4c |
| Former-owner policy | Unchanged: owner who left before the proposal may approve | regress-p2055s EC3/EC6, (a) |

### Code defects

| ID | Severity | Status | Description |
|---|---|---|---|
| D-1 | **MEDIUM** (pre-existing, present at 9c37e96; newly characterized) | open | Hold/retain do not check the `UPDATE ... AND version = ?` row count (`dismissalService.ts:244-251`); `afterOk` still writes the hold/retain detail and the in-tx audit, and the response forces `disposition` (`:465,:537`). Repro (probe 5c/5d, both drivers): a handoff that commits between hold's pre-check and its tx -> hold returns 200 `disposition: held` with `state: release_authorized`, stores `hold_disposition=held`, and writes a success `hold_dismissal` audit, while the release stands. Hold vs hold / retain vs hold: both 200, two audits at the same state_version, loser overwrites reason/staff; retain vs hold leaves state=held with disposition=retained and a false `retain_dismissal` audit. Fix: check the updated row count (or re-read version in tx) and 409 before `afterOk`. |
| D-2 | LOW | open | `GET /v1/dismissals` gate is route-only; `listDismissals` has no service-level role check, unlike snapshot (`snapshotService.ts:70`) and SSE (`sessionEventsService.ts:53`). Defense in depth only; no current caller bypasses the route. |
| D-3 | LOW | open | Responsible staff on hold/retain accepts a user whose `app_user.deactivated_at` is set (membership active); P2-050e applied that exclusion to owner/reviewer but not here (`findResponsibleStaffMember`). |
| D-4 | LOW (driver-specific) | open, pre-existing | PGlite: non-uuid `responsibleStaffId` on hold/retain -> 500 (uuid cast) instead of 422; nothing written. sql.js 422. |

### Latent notes (still present unless stated)

- Detached-async txScope note: present (db layer unchanged in range).
- pg `VISIT_ALREADY_BATCHED` race: present (batch code unchanged).
- Lock missing a disassociation check: present (batch code unchanged; batch create/stage/exit refuse).
- Plain resolve not audited: present (resolve path unchanged).
- Stage and lock not checking updated row count: present; same pattern now shown with real impact on hold/retain (D-1).
- Obs d free text: present - custody wording in `reason` (hold/retain/exception) is stored and shown to staff readers; key-name block only.
- Readers of hold/retain reasons now: school_admin, rcc_operator, pickup_staff, enhanced_verifier, exception_operator, and classroom_staff for their assigned classroom (list/snapshot/SSE); audit read: school_admin, rcc_operator, exception_operator. Guardian and device_adapter: none. Compared with obs d before P2-050b (reason only in the audit read: admin/rcc/exop), the reason is now visible to all live-session staff roles - a widening by design of P2-050b, not a guardian leak.
- Contract: 400 VALIDATION for malformed JSON is not in OpenAPI (Architect gap noted by Backend).

## Test counts (at f19e4a7)

| Run | sql.js | PGlite |
|---|---|---|
| cloud-api `npm test` | 446/446 | 446/446 |
| Focused P2-056, P2-050d, P2-050e, P2-048f, P2-050b (files loop both drivers) | 96/96 | 96/96 (CLOUD_DB_DRIVER=pglite) |
| probe-p2057s | 10/10 | 10/10 |
| P2-042f regress | 29/29 | 29/29 |
| P2-054s regress | 15/15 | 15/15 |
| P2-055s regress | 13/13 | 13/13 |
| cloud-api `tsc --noEmit` | exit 0 | |
| RCC `tsc --noEmit` | exit 0 | |
| RCC `vitest run` | 21 files, 200/200 | |
| RCC p2048h + p2048c / realapi | 35/35 / 32/32 | |

RG-016 NOT closed. SEC-004 NOT closed. No G1.
