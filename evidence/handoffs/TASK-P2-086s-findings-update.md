# TASK-P2-086s findings update (supplements TASK-P2-084s-findings-summary.md; that file not rewritten)

Tested product: `7b5e387fc8373c6c29d0dc66b1e6a0e32c0e5ebf`. Full detail: TASK-P2-086s-security-recheck.md.

| Finding | Description | Affected workflow | Fix | Status @7b5e387 | Regression evidence |
|---|---|---|---|---|---|
| R-1 (high) | Enhanced handoff didn't require a committed reservation | Enhanced release at pickup | `findCommittedConsumption` bound to the dismissal's school/session/student/visit plus the consumed delegation, with an in-tx recheck (`dismissalService.ts:426-452, 504-512, 533-538`) | **Fixed** | probe-p2086s R1-a..j, 3 drivers |
| R-2 (high) | `associatedWithVisit` forced true | Standard and Enhanced handoff | `isAssociatedWithVisit` (`:395-409`, `:472`, `:533`) | **Fixed** | probe-p2086s R2, 084s-release S3/S4/E5 |
| R-3 (medium) | Delegate pass/QR still valid after creator restricted | Delegate pass, staff QR check | `claimPresentationService.ts:175-187`, `authorizationProtocolService.ts:418-440` | **Fixed** | probe-p2086s R3 ×3 |
| C1 | Standard mode relies on staff for restriction checks | Standard release | — | **Unchanged**: Chandra decision | 084s-release S1/S2 |
| OPEN-1 | No Enhanced reserve/commit path for a guardian without a delegation | In-person guardian, Enhanced | — | **Gap**: Chandra decision, merge held | probe-p2086s OPEN-1 |
| NF-1 (medium, new) | Guardian arrival lets staff consume an unrelated delegation | Enhanced reserve/commit | — | **Open**: Backend, depends on OPEN-1 | probe-p2086s OPEN-1b |
| NF-2 (medium, new) | Restriction after commit isn't rechecked at handoff | Enhanced handoff | — | **Open**: decision, then Backend | probe-p2086s R3-x |

RG-016 and SEC-004 NOT closed.
