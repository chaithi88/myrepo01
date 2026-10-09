# TASK-P2-057 handoff — RG QA final verification of f19e4a7

- **Owner:** RG QA. **Branch:** `task/P2-057-qa-final` (local, not pushed or merged). **Worktree:** `/workspace/rideguard-wt-qa-p2057`.
- **Tested commit:** `f19e4a7d3cb33b72720b0c6680a3ffd7e9bb7e51`. There are 118 rev-parse proof lines, all at that HEAD, and no product diff outside tests/ and evidence/ (`evidence/test-runs/2026-10-09-p2-057/logs/rev-parse.txt`).
- **Evidence:** `evidence/test-runs/2026-10-09-p2-057/` (SUMMARY.md, COMMANDS.md, logs/, screenshots/, playwright/, scripts/).

## Result
No product failures on f19e4a7, across API (sqljs / pglite / guarded TCP pg), browser (Playwright chrome on pg) and unit.
- Full cloud-api suite: 446/446 on sqljs and on pglite.
- p2048b-api extended with a–f: 40/40 on all three drivers.
- New browser specs:
  - RCC owner picker: 3/3.
  - TeacherView hold reason survives a refresh: T1 and T2 pass; T3 not-run, because the UI doesn't offer retain of a held row in the pickup workspace. Owner: RG Teacher.

## Open items for other roles
- **RG Architect / Backend:**
  - f2: a deactivated app_user is accepted as responsible staff at f19e4a7. P2-058 D-3 (90e91f8, not tested here) changes this.
  - A4-obs.
  - B9-obs.
  - Doc drift: OpenAPI separation text is missing past owners (NEW-1); RG016 P2-048g §1 retain CROSS_SCHOOL_DENIED line is stale.
- **RG Teacher:**
  - Classroom workspace shows hold/retain to classroom_staff, which can only end in 403.
  - A reload on /classroom bounces to "/".
  - T3 not offered in the pickup workspace.
- **RG Backend / QA:** 15 cloud-api test files hardcode their drivers, so they can't run on TCP pg.
- **Not tested:** commits after f19e4a7 (9c8b111, 3165a8e, **90e91f8 P2-058 product**, 3908790, 9d518a9). The next QA pass should cover 9d518a9.

RG-016 and SEC-004 remain open. userOakRcc was not elevated, G1 was not expanded, and the demo was untouched.
