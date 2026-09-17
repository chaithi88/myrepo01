# Engineering handoff

Task ID and requirement IDs: **TASK-W1-005** (RG Design follow-on — ParentView Today state-by-state matrix); specs 09 + 01 (ParentView / PRD-006 family tasks); PRD-008/010; builds on W1-002 / RG-005 shared screen-state vocabulary and W1-004 Enhanced/delegate matrices  
Author and reviewer: RG Design (author); RG Coordinator (integrator review)  
Repository branch and commit: `task/W1-design-parentview-today` (local worktree `/workspace/rideguard-wt-design`; no remote / D02). Base: main @ `9590fb8` (after W1-001 integrate). Implementation commit: *(filled after commit — see git log)*  
Specification and contract revisions read: docs/source-package specs 01, 03, 05, 09; docs/design W1-002 + W1-004 matrices; modes-and-roles, copy-and-privacy, a11y, tokens, README; OPEN_DECISIONS **D03/D07** referenced as unresolved — not claimed solved

What is implemented:
- State-by-state design requirements for **ParentView Today**: shared six screen states (`normal` / `stale` / `error` / `denied` / `offline` / `loading`) plus ParentView-specific Today situations supported by spec 09 — empty day, no linked children / pending school approval, cutoff → school review, delegation status summary (SMS delivery ≠ acceptance; revocation-pending vs confirmed), carpool status (no other-household private details), broad arrival/pickup progress, multi-school / restricted visibility.
- Design README index + vocabulary extended for Parent Today domain names.
- A11y checklist extended for ParentView Today.
- Docs-first only — no app code, no delivery/backlog edits, no token rewrite (W1-002 `SCREEN_STATES` reused by name). Full parent **delegation-create** wizard deferred to a follow-on design slice.

Files changed:
- `docs/design/screens/parentview-today.md` (new)
- `docs/design/README.md` (index + vocabulary + next work)
- `docs/design/a11y-checklist.md` (ParentView Today checks)
- `evidence/handoffs/TASK-W1-005.md` (this handoff)

Interfaces and migrations: none (no API/schema/app changes).

How to run:
```bash
# Docs-only slice — no package build required
test -f docs/design/screens/parentview-today.md
rg -n "empty day|revocation-pending|school review|D03|D07|modes ≠ roles" docs/design/screens/parentview-today.md
```

Exact verification commands:
```bash
cd /workspace/rideguard-wt-design
test -f docs/design/screens/parentview-today.md
test -f evidence/handoffs/TASK-W1-005.md
rg -n "normal|stale|error|denied|offline|loading" docs/design/screens/parentview-today.md
rg -n "pending-school-approval|queued|delivered|failed|carpool|empty day" docs/design/screens/parentview-today.md
rg -n "parentview-today" docs/design/README.md docs/design/a11y-checklist.md
# Optional: confirm W1-002 tokens still pass if package present
test -f packages/ui/package.json && (cd packages/ui && npm run test) || true
```

Observed pass fail blocked or not run results:
- File presence / vocabulary rg checks: **run at commit time** (agent session).
- Visual screenshot review: **not run** (no prototype/app UI in this task).
- Contrast lab measurement: **not run** (checklist extended for implementers).
- Token selfcheck: **not modified** this task; prior W1-002 package unchanged.

Negative case and side-effect evidence: docs forbid schoolwide queue / other families’ vehicles, inventing modes, treating self-report as trusted observation or SMS delivery as acceptance, collapsing multi-child eligibility, pickup-bay UI, and claiming D03/D07 solved.

Security privacy and operational implications: minimize cross-family exposure; synthetic data only; no real tokens/QR secrets in docs; account recovery must not bypass relationship approval; offline revoke shows pending vs confirmed honestly.

Known limitations and unresolved decisions:
- **D03** authoritative logo / parent-company identity — temporary brand callouts only.
- **D07** offline Enhanced freshness / online-authority policy — referenced for Parent offline honesty, not decided here.
- Parent **delegation-create** full wizard matrix still next (Today shows status summary only).
- No React components / prototypes in this slice.

Rollback and compatibility: delete `parentview-today.md`, revert README/a11y/handoff; no migrations; apps not dependent yet.

Next owner and concrete next task:
- **RG Coordinator**: review/integrate TASK-W1-005; Design does not edit delivery/backlog.
- **RG Parent / web**: implement Today against `parentview-today.md`; keep delegate page on `delegate-qr.md`.
- **RG Design** next: parent delegation-create state matrix; shared components once apps consume tokens.

Readiness stage: **specified** (design requirements docs). Not implemented in apps, not simulated UI, not field-tested, not approved for any named environment.
