# Engineering handoff

Task ID and requirement IDs: TASK-W1-004 (Design follow-on — Enhanced verification + delegate QR state matrices); specs 08 + 09; PRD-003/006/010; builds on W1-002 / RG-005 shared screen-state vocabulary  
Author and reviewer: RG Design (author); RG Coordinator (integrator review)  
Repository branch and commit: `task/W1-design-enhanced-delegate-states` (local worktree `/workspace/rideguard-wt-design`; no remote / D02). Commit: `5b266fa5a47b6fce419845f32c85d03c8e604eeb`  
Specification and contract revisions read: docs/source-package / build package specs 08, 09; docs/design W1-002 matrices (rcc-live, teacher-classroom-staging, handoff-confirmation); modes-and-roles, copy-and-privacy, a11y, tokens; main after W1-002 + W1-003 integrations; OPEN_DECISIONS D03/D07 referenced as unresolved — not claimed solved

What is implemented:
- State-by-state design requirements for **Enhanced verification** (pickup verifier surface): shared six screen states (`normal` / `stale` / `error` / `denied` / `offline` / `loading`) plus Enhanced authz chips `pending` / `verified` / `expired` / `revoked` / `blocked` per spec 08.
- State-by-state design requirements for **Delegate QR** mobile web: shared six as applicable plus grant outcomes `expired` / `revoked` / `consumed` / `wrong-window` / `unavailable` / `already-in-progress` per spec 09.
- Design README index updated with links and shared vocabulary table.
- A11y checklist extended for Enhanced verification and delegate QR.
- Docs-first only — no app code, no delivery/backlog edits, no token rewrite (W1-002 `SCREEN_STATES` vocabulary reused by name).

Files changed:
- `docs/design/screens/enhanced-verification.md` (new)
- `docs/design/screens/delegate-qr.md` (new)
- `docs/design/README.md` (index + vocabulary)
- `docs/design/a11y-checklist.md` (Enhanced / delegate checks)
- `evidence/handoffs/TASK-W1-004.md` (this handoff)

Interfaces and migrations: none (no API/schema/app changes).

How to run:
```bash
# Docs-only slice — no package build required
test -f docs/design/screens/enhanced-verification.md
test -f docs/design/screens/delegate-qr.md
rg -n "already-in-progress|Verification pending|D03" docs/design/screens/enhanced-verification.md docs/design/screens/delegate-qr.md docs/design/README.md
```

Exact verification commands:
```bash
cd /workspace/rideguard-wt-design
test -f docs/design/screens/enhanced-verification.md
test -f docs/design/screens/delegate-qr.md
test -f evidence/handoffs/TASK-W1-004.md
rg -n "pending|verified|expired|revoked|blocked" docs/design/screens/enhanced-verification.md
rg -n "expired|revoked|consumed|wrong-window|unavailable|already-in-progress" docs/design/screens/delegate-qr.md
# Optional: confirm W1-002 tokens still pass if package present
test -f packages/ui/package.json && (cd packages/ui && npm run test) || true
```

Observed pass fail blocked or not run results:
- File presence / vocabulary rg checks: **run at commit time** (agent session).
- Visual screenshot review: **not run** (no prototype/app UI in this task).
- Contrast lab measurement: **not run** (checklist extended for implementers).
- Token selfcheck: **not modified** this task; prior W1-002 package unchanged.

Negative case and side-effect evidence: docs explicitly forbid invented certifications, service-worker QR cache, pickup-bay UI, modes≠roles conflation, and claiming D03 logo final.

Security privacy and operational implications: minimize student data on delegate page until approved access step; synthetic data only; no real tokens/QR secrets in docs; public endpoints must not enumerate student IDs; offline delegate → contact + manual exception, not fabricated digital verification.

Known limitations and unresolved decisions:
- **D03** authoritative logo / parent-company identity — temporary brand callouts only.
- **D07** offline Enhanced freshness / online-authority policy — referenced, not decided here.
- No React components / prototypes in this slice.
- ParentView Today + parent create-delegation matrices still next.
- Token package not extended with authz/QR enum exports (docs own the names; optional tiny export later if apps need typed parity).

Rollback and compatibility: delete the two screen docs, revert README/a11y/handoff; no migrations; apps not dependent yet.

Next owner and concrete next task:
- **RG Coordinator**: review/integrate TASK-W1-004; Design does not edit delivery/backlog.
- **RG Teacher**: implement Enhanced verification against `enhanced-verification.md` + existing handoff matrix.
- **RG Parent / web**: implement delegate mobile-web against `delegate-qr.md`.
- **RG Design** next: ParentView Today + parent delegation-create state matrices; shared components once apps consume tokens.

Readiness stage: **specified** (design requirements docs). Not implemented in apps, not simulated UI, not field-tested, not approved for any named environment.
