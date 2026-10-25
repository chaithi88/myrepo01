# RG-016 acceptance-criteria matrix (TASK-P2-097 Part 3)

**Status:** evidence assessment only, as of main `1a6d0f5` (Oct 25 2026). **RG-016 is not closed and SEC-004 stays open.** This document does not claim closure, does not define new criteria, and does not change any status in `docs/delivery/`. Authorization: Chandra, Oct 25 2026 2:15 PM CT, as reported by Coordinator.

## Where the criteria come from

RG-016 has no criteria file of its own: there is no `specs/` directory at the repo root, and `docs/acceptance/` only catalogs T01–T30. The criteria below are every criterion the repo attaches to RG-016, quoted verbatim:

1. The RG-016 task row's `acceptance` column: `docs/delivery/tasks.csv:17` (same text in `docs/source-package/templates/initial_backlog.csv:17`).
2. The requirements that row links (`"PRD-006,009"`): `docs/source-package/specs/01_Product_Requirements.md:14` and `:17`.
3. The acceptance scenarios that `docs/product/REQUIREMENTS_TRACEABILITY.md:18` maps to PRD-009 ("T41–T42"). Their text is in `docs/source-package/specs/13_Test_Strategy_and_Acceptance.md:26`.

PRD-006 and PRD-009 each have several sentences. To assess them, I gave each sentence its own row (suffix `.1`, `.2`, …). The text is unchanged. Each suffix is only a row label, not a new criterion.

Considered but **not** used as criteria:
- `RG016_SESSION_CLOSE_AND_RESOLUTIONS.md` and `RG016_GUARDIAN_ARRIVAL_PROPOSAL.md` are contracts and decisions (A2, B1, C3, D1, E1, ADR-012), not acceptance criteria. They are cited only as evidence.
- The pilot-wide "Acceptance" paragraph in `01_Product_Requirements.md` is a pilot-candidate gate, not RG-016's.
- RCC UX acceptance (`07_RCC_Application.md:27`) belongs to RCC generally and is not linked to RG-016.

## Rules used
- **Met:** a test on main asserts the criterion, and a complete recorded run on main passed it.
- **Not met:** main lacks the capability (no route, schema path or test exists).
- **Unverified:** the only evidence is on a branch, is partial (for example the incomplete P2-088 post-merge run, `evidence/test-runs/2026-10-16-p2-088-postmerge/SUMMARY.md`), is indirect, or is missing.

## Matrix

| Id | Criterion (verbatim) | Status | Evidence (on main unless noted) |
|---|---|---|---|
| RG-016 | "All remaining students have explicit disposition" | **Met** (server-enforced at session close) | Rule: `RG016_SESSION_CLOSE_AND_RESOLUTIONS.md:31` (`handed_over` / `dismissed_other_method` / `absent` / `held`, else 409 `DISPOSITION_INCOMPLETE`). Code: `services/cloud-api/src/services/sessionService.ts:152-153`. Test: `tests/acceptance/p2-045/closure-matrix.test.ts:79-93` (1a) and `:144` (1d). Runs: `evidence/test-runs/2026-10-09-p2-045/final-4606f78.md` (closure-matrix 31/31 on sql.js and pglite, 0 skip); corroborated on `1fe6030` by `2026-10-16-p2-088-postmerge/logs/A-acceptance-{sqljs,pg}.txt` (134/134, 120/120). Caveats (from `evidence/handoffs/RG-016.md`): no API route sets `absent`, and none marks a visit exited or a batch closed, so reaching a valid close through the product API alone is not shown. Enforcement holds; achievability is a gap. |
| PRD-006.1 | "RCC has Live, Exception, and Admin workspaces." | **Met** | `apps/rcc/src/App.tsx:212-214`; `tests/e2e/specs/p2-045-rcc-closure.spec.ts` passed 4/4 on sql.js and pg at main `e453dc0` (`evidence/test-runs/2026-10-16-p2-085b/logs/E-{sqljs,pg}-p2-045-rcc-closure.txt`, SUMMARY.md:35); also 4/4 at `4606f78` (P2-045 final). |
| PRD-006.2 | "TeacherView supports classroom and pickup staff permissions." | **Unverified** | No RG-016 evidence. The only recent run is teacher unit 137 passed in the **incomplete** P2-088 post-merge run. Earlier P2-030/P2-085t evidence was not re-assessed here. |
| PRD-006.3 | "ParentView supports family tasks." | **Unverified** | No RG-016 evidence. Parent unit 33 passed in the incomplete P2-088 post-merge run. The p2-035 browser journey **failed 2/3 twice on PGlite** in that run (passed on sql.js and pg). |
| PRD-006.4 | "Indoor displays show scoped staging information." | **Unverified** | `apps/display` exists, but I found no RG-016 test or run covering scoped staging on displays. |
| PRD-009.1 | "Car pickup, bus, and walker dismissal are supported." | **Not met** | Bus and walker exist only as a pickup-plan `method` (`database/schema.sql:164,180`; `pickupPlanService.ts`). The OpenAPI has no bus or walker dismissal route (dismissal routes are hold / retain / acknowledge-staging / ready / handoff / confirm-physical-handoff). `dismissed_other_method` is reachable only via retain. RCC code has no bus/walker handling. |
| PRD-009.2 | "RCC must identify who remains." | **Unverified** | **Contract defined in TASK-P2-097 Part 4:** the session-close 409 `DISPOSITION_INCOMPLETE` now uses `DispositionIncompleteError` with `details.remainingStudents` (complete, never truncated, ordered list) in `packages/contracts/openapi/openapi.yaml`. **Backend P2-094 implementation is pending**, and RCC display of the list is not yet built or tested. Today the server sends a single message naming one dismissal id, and RCC shows generic text (`apps/rcc/src/lib/serverCodes.ts:33`). |
| PRD-009.3 | "Bus and walker flows do not borrow vehicle identification as release evidence." | **Unverified** | No bus or walker flows exist (see PRD-009.1), so there is nothing to test. This is not counted as met. |
| T41 | "bus/walker dismissal" | **Not met** | No test named or covering T41 on main or any branch I searched (`rg T41`). No route (see PRD-009.1). |
| T42 | "held student at session close" | **Met** | `closure-matrix.test.ts:79-93` (held without named staff → 409 `HELD_STAFF_REQUIRED`) and `:144-195` (valid close with a held student: the report counts `held` = 1, the hold stays). Same runs as row RG-016. |

## Counts
- Met: **3** (RG-016, PRD-006.1, T42)
- Not met: **2** (PRD-009.1, T41)
- Unverified: **5** (PRD-006.2, PRD-006.3, PRD-006.4, PRD-009.2, PRD-009.3)

## Notes for Coordinator and Chandra
- Bus and walker dismissal (PRD-009.1, T41) is the one capability gap. Building it is a product and scope decision; this matrix does not propose a design.
- Recorded RG-016 deferrals (`evidence/handoffs/RG-016.md`) affect whether a session can actually reach close. Examples: no route for visit exited, batch closed or `absent`; and the case-owner assignment rule (Chandra).
- A complete post-merge run on current main would turn some "unverified" rows into a definite status. The P2-088 post-merge run is incomplete, and the PGlite p2-035 flake is untriaged.
- RG-016 remains **PARTIALLY COMPLETE, not closed** (`docs/delivery/BACKLOG.md:157`). SEC-004 remains open.
