# Engineering handoff

Task ID and requirement IDs: **TASK-P2-033** — explicit ADR that specs say NestJS but `services/cloud-api` is Fastify. Decision only. Not a rewrite, not a second backend. Stale board/status copy stays with Coordinator.
Author and reviewer: RG Architect (author); RG Coordinator (doc board notes).
Repository branch and commit: `task/P2-029-cancel-semantics` parent `ebbb905`, second commit on that branch (subject starts with `P2-033:`). Local only — not pushed.
Specification and contract revisions read: `docs/source-package/specs/02_Architecture_and_Stack.md`; `docs/architecture/DECISIONS.md` ADR-002 and ADR-010; `docs/delivery/OPEN_DECISIONS.md` L03/L04; `docs/delivery/BACKLOG.md` P2-033 row.

What is implemented:
- **ADR-011 accepted** for this workspace: Fastify remains the framework for `services/cloud-api`. NestJS stays the proposed package default for a future greenfield ADR (L03 majors still proposed). No Nest migration and no forked backend.
- `docs/architecture/ARCHITECTURE_STATUS.md` lists accepted vs proposed: accepted ADR-002, ADR-004, ADR-009, ADR-010, ADR-011; proposed ADR-001, ADR-003, ADR-005, ADR-006, ADR-007, ADR-008, L03, L04.
- ADR-010 backend-policy sentence now points at ADR-011 so the old "until a future ADR" line is not an open conflict.

Files changed:
- `docs/architecture/DECISIONS.md` (ADR-011 plus ADR-010 cross-ref)
- `docs/architecture/ARCHITECTURE_STATUS.md`
- `evidence/handoffs/TASK-P2-033.md`

Interfaces and migrations:
- None. No service code, no OpenAPI change in this commit.

How to run:
- Doc review only. Contract tests are unchanged from the P2-029 commit.

Exact verification commands:
- `rg -n "ADR-011" docs/architecture/DECISIONS.md docs/architecture/ARCHITECTURE_STATUS.md`

Observed pass fail blocked or not run results:
- ADR text review. No runtime test added for a docs-only decision.

Screenshots logs and test artifacts:
- None.

Negative case and side-effect evidence:
- Decision forbids a Nest rewrite and a second backend. No code path was changed, so no runtime side effect.

Security privacy and operational implications:
- Trust boundary unchanged. Synthetic bearer and school scope unchanged. No production IdP.

Known limitations and unresolved decisions:
- L03 (exact NestJS/Next majors) and L04 (WS vs SSE) stay proposed.
- ADR-001, 003, 005, 006, 007, 008 stay proposed.
- Specs/02 still say NestJS; this ADR records the workspace exception rather than editing the source package.
- Coordinator-owned board files (`BACKLOG.md`, `OPEN_DECISIONS.md`, status pages) were **not** edited here.

Rollback and compatibility:
- Revert the docs commit to restore "Fastify not yet accepted." Running cloud-api would be unchanged either way.

Next owner and concrete next task:
- **RG Coordinator:** integrate; update P2-033 board notes and any stale "NestJS cloud-api" / "stack undecided" lines. Do not schedule a Nest rewrite.
- **RG Backend:** no stack change. Keep shipping on Fastify `/v1`.

Readiness stage: **specified** (accepted ADR for this workspace). Not a production pin of framework majors.
