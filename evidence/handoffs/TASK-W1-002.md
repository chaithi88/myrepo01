# Engineering handoff

Task ID and requirement IDs: TASK-W1-002 / RG-005 (PRD-006; specs 01, 07–10)  
Author and reviewer: RG Design (author); RG Coordinator (integrator review)  
Repository branch and commit: `task/W1-002-design-tokens` (see git log after commit)  
Specification and contract revisions read: `docs/source-package` AGENTS.md; agents/05_Design.md; specs/01, 07, 08, 09, 10; docs/delivery ownership + BACKLOG; OPEN_DECISIONS D03  

What is implemented:
- Temporary design tokens in `@rideguard/ui` (CSS + TS + JSON), labeled TEMPORARY pending D03 logo.
- State-by-state developer requirements for RCC Live, Teacher classroom staging, and Handoff confirmation covering normal/stale/error/denied/offline/loading.
- Supporting docs: modes-vs-roles, copy/privacy (synthetic data), a11y checklist.

Files changed:
- `packages/ui/**` (tokens package)
- `docs/design/**` (design requirements)
- `evidence/handoffs/TASK-W1-002.md` (this handoff)

Interfaces and migrations: none (no API/schema changes). Token CSS variables `--rg-*`; TS exports from `@rideguard/ui`.

How to run:
```bash
cd packages/ui && npm run test
# or: npx tsc -p tsconfig.json && node --test scripts/selfcheck.mjs
```

Exact verification commands:
```bash
cd /workspace/rideguard-wt-design/packages/ui && npm run test
test -f ../../docs/design/screens/rcc-live.md
test -f ../../docs/design/screens/teacher-classroom-staging.md
test -f ../../docs/design/screens/handoff-confirmation.md
```

Observed pass fail blocked or not run results:
- `npm run test` / selfcheck: **8/8 pass** (modes, roles≠modes, six states, critical screens, D03 label, no bay UI, lifecycle, CSS vars).
- Visual screenshot review: **not run** (no app UI implementation in this task).
- Contrast lab measurement: **not run** (checklist provided for implementers).

Screenshots logs and test artifacts: console TAP from `node --test scripts/selfcheck.mjs` (pass). No screenshots fabricated.

Negative case and side-effect evidence: selfcheck asserts classroom is not an operating mode; `noPickupBayUi === true`; brand string requires TEMPORARY/D03.

Security privacy and operational implications: docs require synthetic data, minimize student exposure on displays/notifications; no real student data used.

Known limitations and unresolved decisions:
- **D03** authoritative logo / parent-company identity — temporary wordmark/tokens only.
- No React components / prototypes yet (docs-first per wave-1 scope).
- ParentView / delegate / website screens deferred beyond W1-002.
- Offline freshness bounds for Enhanced still school/security policy (**D07**).

Rollback and compatibility: remove `packages/ui` token sources and `docs/design` docs; no migrations. Apps not yet dependent.

Next owner and concrete next task:
- **RG Coordinator**: integrate/review wave-1 handoff; mark RG-005 when accepted.
- **RG RCC / RG Teacher**: consume tokens and implement screens against the three state matrices (RG-008 / RG-009) after backend/edge wave-1 pieces land.
- **RG Design** next: Enhanced verification + delegate QR state matrices; shared component specs once apps start.

Readiness stage: **specified** + **implemented** (tokens package + design docs). Not simulated UI, not field-tested, not approved for any named environment.
