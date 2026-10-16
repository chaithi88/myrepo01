# TASK-P2-082s — Security re-check of P2-082 (N-1/N-2)

- Reviewed main: `4c8cfa655f2d5a5b1d5567f706c79de90a765db9` (merge aed02a8 of Backend 04e16ea + board commit). Branch `task/P2-082s-security-recheck`. Evidence: `evidence/test-runs/2026-10-15-p2-082s-security-recheck/`.
- Synthetic/local only, sql.js + PGlite. No product code changed. No push/PR. Demo 5432/rideguard_cloud untouched. SEC-004.md unchanged.
- **RG-016 and SEC-004 are NOT closed.**

## Results
| Item | sql.js | PGlite | Result |
|---|---|---|---|
| N-1 restricted creator: reserve / commit 409 VISIT_MISMATCH, no write, same shape as unknown, no leak, rows not voided | ✓/✓ | ✓/✓ | PASS |
| N-1 expired creator (same checks) | ✓/✓ | ✓/✓ | PASS |
| N-1 unlinked creator (same checks) | ✓/✓ | ✓/✓ | PASS |
| Controls: eligible creator 200/200; restriction lifted → 200 | ✓ | ✓ | PASS |
| N-2 expired+active, both insert orders → 200 | ✓ | ✓ | PASS |
| N-2 active+restricted, both insert orders → 409, no write | ✓ | ✓ | PASS |
| Regressions: probe-p2081s 12/12, probe-p2079s 19/19, npm test 691/691, teacher 99/99, tsc 0 | ✓ | ✓ | PASS |
| Migrations | none changed | | PASS (n/a) |
| F-2 (QR overwrite of guardian row) | unchanged — no arrival/QR code touched | | parked on Q3 |

## Unchanged functions (Backend left as-is)
1. `delegationService.requireLinkedWithCreatePerm` (services/cloud-api/src/services/delegationService.ts:167-195, called :272). Ignores restriction_ref and reads one row with `db.get`.
   - A restricted guardian **can create a new delegation (201)**. The delegate is still refused at Enhanced reserve (409, c2 backstop via guardianEligibility), so there is no release bypass on the Enhanced path.
   - The same N-2 pattern applies: with expired+active rows, create returns 403 RELATIONSHIP_REQUIRED in both insert orders. It fails closed, but wrongly denies an eligible guardian.
   - **Recommend a low follow-on**: use guardianEligibility (deterministic, refuses restricted). This is defence in depth, and it stops a restricted guardian handing out QR codes that look valid.
2. `guardianService.requireActiveRelationship` (guardianService.ts:113-158; used by pickupPlanService.ts:219 (plan change perm), :341 (GET plan), :413 (list change requests)). Ignores restriction_ref and uses `db.get` on one row.
   - A restricted guardian **can file a pickup-plan change request (201)** and read the plan (200).
   - **Recommend a follow-on (low-medium; scope depends on Chandra's decision on what a restriction forbids, Q2)**: at minimum, make it deterministic over all rows. Change requests from a restricted guardian should probably be refused or routed to the office.
3. `listGuardianRelationships` (guardianService.ts:161-203; GET /v1/relationships register.ts:883-886; parent/today guardianService.ts:744).
   - It lists a restricted guardian's link as `status: active` and **returns the raw `restrictionRef` value to that guardian** (`"synthetic-p2082s-restriction"`). That exposes internal restriction/custody reference text to the restricted party.
   - /v1/parent/today did not contain it.
   - **Recommend a follow-on (medium, privacy)**: drop `restrictionRef` from guardian-facing responses, or map it to an opaque flag; and decide (Chandra) whether a restricted link should show as normal.

## Open list
Code defects / follow-ons:
- RF-1 (medium, privacy): GET /v1/relationships returns restrictionRef to the guardian.
- RF-2 (low-med): restricted guardian can request plan changes (requireActiveRelationship).
- RF-3 (low): restricted guardian can create delegations; db.get single-row/order dependence in requireLinkedWithCreatePerm and requireActiveRelationship (false 403 with expired+active rows).
- Earlier latent notes still open: detached async txScope; pg VISIT_ALREADY_BATCHED race 500; lock lacks disassociation check; plain resolve not audited; obs d (custody wording in free text); whitespace-only restriction_ref treated as unrestricted (Q2 predicate).
- F-2: QR overwrite of guardian visit_party row — parked on Q3.

Chandra's decisions:
- Q1–Q4 (Option A guardian arrival) still open.
- Should a restricted guardian's existing delegations be voided? (Today: not voided; refused live at release.)
- What a restriction forbids beyond release (plan changes, delegation creation, visibility of link).
- Earlier: case-owner roles; Enhanced reservation visit ID requirement; owner change on resolved/closed; hold/retain reason length cap; former owner approving later proposal.
