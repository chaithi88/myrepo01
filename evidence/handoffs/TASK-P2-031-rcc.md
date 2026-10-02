# Engineering handoff

Task ID and requirement IDs: **TASK-P2-031** — RG-016 Exceptions/Admin **first slice only** (not complete)
Author and reviewer: RG RCC (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/P2-031-rcc-exceptions-admin` — base `3b7ff43e59a680c439c194a392fecc891206589e` (design screens `rcc-exceptions.md`, `rcc-admin.md`). Tip SHA stamped in the follow-up line after commit.
Specification and contract revisions read: `docs/source-package/agents/06_RCC.md`; specs 03, 04, 07, 18; `docs/security/ROLE_PERMISSIONS.md`; `docs/design/screens/rcc-exceptions.md`; `docs/design/screens/rcc-admin.md`. OpenAPI has no `/exceptions` or audit paths.

## What is implemented
- Hash workspaces Live / Exceptions / Admin in `apps/rcc` (refresh does not replay a mutation).
- Exceptions list from the **session snapshot** when cloud-api has no ExceptionCase route:
  - `held` → catalog type **custody restriction** (critical), display **Release blocked** for staff who do not need the narrative
  - `dismissed_other_method` → **missing student**, deferred, copy says retained / not collected (not Handed over, not Release authorized)
  - P2-024 outcomes (`ready_for_pickup`, `release_authorized`, `handed_over`) are **not** cases
- Filters: severity, type, lane, owner, minimum age. Empty copy differs from “no filter matches” and from loading.
- Resolve control posts only `POST /v1/exceptions/{id}/resolve` with signed-synthetic Bearer (P2-019). It does not call handoff, signal, or dismissal mutation routes.
- Wrong role (`rcc_operator`, classroom, guardian) does not send. Forbidden resolutions (guardian grant, erase history, handoff, exit, mark collected) do not send even for `exception_operator`.
- Allowed resolutions are the spec-07 examples **intersected with a server-provided list**. Snapshot-derived cases have an empty list, so Resolve stays disabled until the API names one. Custody cases also stay disabled until a secondary reviewer is named.
- A case becomes resolved only when the server body includes a success audit with actor, timestamp, and action. HTTP 403, 404, and unaudited 200 leave the case open and append who/when/what on the client-observed strip.
- Offline/stale plans do not queue a replay.
- Admin section catalog matches the design ceiling (timezone, future mode, roles, classes, policy, capacity, devices, vehicles, relationships, jobs, templates, retention, audit, edge versions). No pickup-bay UI. No live-signal toggle. `SIGNAL_ACTUATION_ENABLED` copy stays false.
- Live-restricted sections show the pause/reconcile lock when the session is active or paused and do not send mode or custody writes.
- Roles panel shows `/v1/me` memberships for the signed actor. Assign `exception_operator` is enabled only for `school_admin` and posts `POST /v1/memberships`; 404 does not change roles.
- Timezone section refuses to substitute the browser timezone.
- Audit strip: tries `GET /v1/audit-events`; on 404 explains the gap. Help text: append-only application audit is not tamper-proof against database admins.

### Explicit non-claims
- **RG-016 is not complete.** This is a first slice, not closure, not full Admin editors, not session-close wizard.
- Does **not** close SEC-003. No G1. Synthetic Oakridge only. No live actuation.
- Did **not** edit `services/cloud-api` or other apps.
- Did **not** seed `exception_operator`. Default Oak RCC (`rcc_operator` + `pickup_staff`) cannot resolve, by the matrix.
- Snapshot dismissals do not carry hold reason, owner, lane, or openedAt. Age shows “Age unknown”. Restriction narrative is not invented.

## Files changed
- `apps/rcc/src/App.tsx`, `styles/global.css`
- `apps/rcc/src/api/client.ts`, `client.test.ts`, `types.ts`, `oakridge.ts`
- `apps/rcc/src/components/WorkspaceNav.tsx`, `ExceptionsWorkspace.tsx`, `AdminWorkspace.tsx`
- `apps/rcc/src/hooks/useOpsWorkspace.ts`
- `apps/rcc/src/lib/rccRoles.ts`, `exceptions.ts`, `exceptions.test.ts`, `auditTrail.ts`, `auditTrail.test.ts`, `adminSections.ts`, `adminSections.test.ts`, `workspace.ts`, `workspace.test.ts`
- `evidence/test-runs/2026-10-02-p2-031-rcc-exceptions-admin/`
- `evidence/handoffs/TASK-P2-031-rcc.md`

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-rcc-p2031
git rev-parse HEAD
npm run build -w @rideguard/rcc
npm test -w @rideguard/rcc
```
Open RCC and use `#/exceptions` or `#/admin`. Live remains `#/live`.

## Observed results (2026-10-02 CT / America/Chicago)
- `npm run build -w @rideguard/rcc`: **PASS**
- `npm test -w @rideguard/rcc`: **PASS** — 11 files / **63** tests
- Evidence: `evidence/test-runs/2026-10-02-p2-031-rcc-exceptions-admin/`

## API gaps (blocked, not invented)
1. `GET/POST /v1/exceptions` and `/v1/exceptions/{id}/resolve` — not in OpenAPI or cloud-api (specs/04). UI probes them and will not fake success.
2. `GET /v1/audit-events` — audit rows exist in sqlite from other services but there is no read route. Admin does not export a file.
3. `POST /v1/memberships` — role assignment not implemented. School admin probe records `api_gap` and leaves roles unchanged.
4. No school timezone on `/v1/me`. No device, template, job, or policy revision reads in this slice.

## Product-policy questions
None that stopped the slice. Routine choices taken from the design screens and specs: exception resolve is `exception_operator` only; snapshot holds render as custody-restriction “Release blocked”; retained dismissals render as missing-student deferred; server must name allowed resolutions.

## Residuals
1. Full RG-016: owners, evidence blobs, secondary-review workflow, session close acknowledgement, future-mode wizard, real audit export.
2. Default synthetic actor cannot demonstrate a successful resolve until an `exception_operator` membership and the resolve route exist.
3. Idempotency keys are new per attempt (no offline replay), which matches the “do not replay” rule but is not a stored retry key.
4. Exceptions/Admin header mode select is read-only when a session exists; Live still owns session start.

## Rollback
- Revert the branch commits on `task/P2-031-rcc-exceptions-admin`.

## Next owner
- **RG Coordinator** for integrate. Backend owns ExceptionCase, audit read, and membership writes if a later task assigns them. Do not treat this slice as RG-016 done.

## Readiness stage
**simulated** — local RCC UI and acceptance tests. Not field-tested. Not approved for a named school.

## Tip stamp
See the commit that adds this file; Coordinator can `git rev-parse HEAD`.
