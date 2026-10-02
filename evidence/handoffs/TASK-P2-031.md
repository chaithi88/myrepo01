# Engineering handoff

Task ID and requirement IDs: **TASK-P2-031** (RG Design — RCC Exceptions + Admin routine UX design support for **RG-016**); specs 07 (Exceptions + Admin workspaces), 03 (exception types + session close dispositions), 01 (PRD-006/009/010; mode pinning; roles), 05 (offline / no stale release replay), 18 (exception operator + configuration knobs), 04/12 (PolicyRevision / audit). Builds on W1-002 screen states, W1-013 components, `rcc-live.md` vocabulary. Docs-first; **does not block RCC** on polish; **no** `apps/rcc` edits.
Author and reviewer: RG Design (author); RG Coordinator (integrator review); consumers **RG RCC** (when RG-016 assigned), RG Architect (contracts)
Repository branch and commit: `task/P2-031-design-exceptions` (worktree `/workspace/rideguard-wt-design-p2031`; tip = `git rev-parse HEAD` on this branch; no remote / D02). Base: main @ `22b8b70d258544d031056a3401fda4143c7c017e`. Content hash (5 design docs, excl. handoff tip stamp): `a60e07c94abcf1dd313357a68d6f79bdd585f29793d90c7a7e90bffa4adcfb10`
Specification and contract revisions read: docs/source-package specs 01, 03, 04, 05, 07, 12, 18; docs/design/screens/rcc-live.md; docs/design/components/rcc-kpi-cards.md, status-chips.md; docs/delivery/tasks.csv RG-016 row (not edited); OPEN_DECISIONS **D07** referenced unresolved — not claimed solved; D03 theme accepted (official raster logo)

What is implemented (docs-first):
1. **RCC Exceptions matrix** — `docs/design/screens/rcc-exceptions.md`: shared six states + empty + conflict; filters (severity/lane/age/owner/type); typed exception catalog from spec 03; allowed resolution examples from spec 07; action lifecycle **Resolution commit pending → committed|failed**; custody masking + named owner; no stale release replay; session-close / unresolved acknowledgement cues for RG-016 closure.
2. **RCC Admin matrix** — `docs/design/screens/rcc-admin.md`: shared six + empty + conflict + live-session restricted lock; **spec-backed section catalog only** (timezone/calendars, future modes, roles, classes, pickup policies, batch capacities, device/zone, vehicle/tag enrollment, authorized relationships, integration jobs, message templates, retention, audit exports, edge versions); preview + activation time + revision; future vs live mode rules; custody edit audit requirements; no invented modules.
3. Status-chip families **I** (Exceptions) and **J** (Admin activation) on `status-chips.md`.
4. Design README index + vocabulary + next-work note; a11y checklist P2-031 sections.
5. Constraints honored: local only (D02); docs-first; synthetic only; Brand Kit navy `#001C49` / teal `#008B8B` / accent `#00A86B`; logo `packages/ui/assets/rideguard-kit-logo.png`; modes≠roles; Standard/Enhanced only; noPickupBayUi; no invented SVG; **no** delivery/backlog/apps edits; resolution cannot create guardian authority.

Files changed:
- `docs/design/screens/rcc-exceptions.md` (new)
- `docs/design/screens/rcc-admin.md` (new)
- `docs/design/components/status-chips.md` (families I/J + surfaces + examples)
- `docs/design/README.md` (index + vocabulary + next work)
- `docs/design/a11y-checklist.md` (Exceptions + Admin checks)
- `evidence/handoffs/TASK-P2-031.md` (this handoff)

Interfaces and migrations: none (no API/schema/app changes).

How to run:
```bash
# Docs-only slice — no package build required
test -f docs/design/screens/rcc-exceptions.md
test -f docs/design/screens/rcc-admin.md
test -f evidence/handoffs/TASK-P2-031.md
```

Exact verification commands:
```bash
cd /workspace/rideguard-wt-design-p2031
test -f docs/design/screens/rcc-exceptions.md
test -f docs/design/screens/rcc-admin.md
test -f evidence/handoffs/TASK-P2-031.md
rg -n "severity|lane|age|owner|type|Resolution commit pending|no replay|stale release|secondary" docs/design/screens/rcc-exceptions.md
rg -n "timezone|future sessions|live.session|Activation commit pending|custody|preview|activation time|SIGNAL_ACTUATION" docs/design/screens/rcc-admin.md
rg -n "rcc-exceptions|rcc-admin|P2-031|Resolution commit pending|Activation commit pending" docs/design/README.md docs/design/a11y-checklist.md docs/design/components/status-chips.md
rg -n "001C49|008B8B|00A86B|rideguard-kit-logo" docs/design/screens/rcc-exceptions.md docs/design/screens/rcc-admin.md
test -f packages/ui/assets/rideguard-kit-logo.png
# No apps/delivery/backlog edits:
git diff --name-only 22b8b70d258544d031056a3401fda4143c7c017e -- | rg -n "^(apps/|docs/delivery/)" || echo "no apps/delivery paths"
# Live matrix not rewritten:
git diff 22b8b70d258544d031056a3401fda4143c7c017e -- docs/design/screens/rcc-live.md
```

Observed pass fail blocked or not run results:
- File presence / vocabulary rg checks: **run at commit time** (agent session).
- `git diff` rcc-live.md: **expect empty**.
- Visual screenshot review: **not run** (docs-first; no app UI).
- Contrast lab measurement: **not run** (checklist for implementers).
- Token selfcheck / `npm run test -w @rideguard/ui`: **not modified** this task (tokens unchanged).

Negative case and side-effect evidence: docs forbid inventing Admin modules beyond the catalog; inventing guardian-grant resolutions; auto Standard downgrade; unaudited custody edits; replay of stale release/signal/policy activations; pickup-bay UI; inventing SVG; claiming D07 solved; editing apps/ or delivery/backlog; blocking RCC Live polish on this docs slice.

Security privacy and operational implications: mask custody narratives; named owners; audit actor/time/reason/before-after; support access time-limited; UI visibility ≠ authorization; controller epoch not user-editable; SIGNAL_ACTUATION_ENABLED stays false in uncommissioned envs; synthetic data only.

Known limitations and unresolved decisions:
- **D07** offline Enhanced freshness / online-authority policy — referenced for offline honesty, not decided here.
- Official vector SVG logo still welcome — raster official; do not invent SVG.
- No React components / prototypes / `apps/rcc` changes in this slice.
- RG-016 implementation remains backlog until Coordinator assigns RCC; this is design support only.
- Exception type keys / resolve API shapes belong to Architect — UI consumes server-provided allowed resolutions.

Rollback and compatibility: delete the two new screen docs; revert status-chips/README/a11y/handoff additive edits; no migrations; apps not dependent yet; `rcc-live.md` unchanged.

Next owner and concrete next task:
- **RG Coordinator**: review/integrate TASK-P2-031; Design does not edit delivery/backlog.
- **RG RCC**: implement Exceptions/Admin when RG-016 is assigned — use these matrices; do not wait on further Design polish for Live work.
- **RG Architect**: align ExceptionCase / PolicyRevision contracts if gaps appear during implementation.
- **RG Design** next: stand by unless Coordinator assigns shared primitives or follow-on.

Readiness stage: **specified** (design requirements docs). Not implemented in apps, not simulated UI, not field-tested, not approved for any named environment.
