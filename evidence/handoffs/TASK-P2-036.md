# Engineering handoff

Task ID and requirement IDs: **TASK-P2-036** — finish **RG-016** inside the existing exceptions contract (specs/03, specs/07, specs/18, `docs/architecture/EXCEPTIONS_CONTRACTS.md`, `docs/security/ROLE_PERMISSIONS.md`). Not a new permission model. Not SEC-004, not OIDC, not G1. Does not close RG-016.
Author and reviewer: RG Backend (implementer). Contract: TASK-P2-031a / P2-031b. Integrate: RG Coordinator.
Repository branch and commit: `task/P2-036-rg016` from main tip **`262e5d4`** (`262e5d465c484267212e1f694cfe3bc00f7a3b79`, merge of P2-034b). Implementation **`70a0b9d`** (`70a0b9d58ab49a2fbcde5e6501bb4756965caa00`). This handoff commit is the branch tip — `git rev-parse HEAD`. Local only. Not pushed.

Specification and contract revisions read: `docs/source-package/templates/initial_backlog.csv` RG-016 acceptance (“All remaining students have explicit disposition”); `docs/source-package/specs/18_API_Permissions_and_Configuration.md` retain and close-session rules; `docs/design/screens/rcc-exceptions.md` session-close cues; `docs/architecture/EXCEPTIONS_CONTRACTS.md` (only API policy used); `docs/security/ROLE_PERMISSIONS.md` and `access-matrix.csv` (`resolve_permitted_exceptions`). No product policy was added.

What is implemented:
- No route, role, or seed change. P2-031b already implements the contract. This task proves the RG-016 slice that contract already allows.
- A **separate synthetic identity** (not Oak `userOakRcc`) is granted `exception_operator` only through `school_admin` `POST /v1/memberships`. `GET /v1/me` `membership.version` is sent as `expectedVersion`.
- Oak `userOakRcc` stays `rcc_operator` + `pickup_staff`. `exception_operator` was not seeded onto that actor. Resolve stays `exception_operator` only. Membership writes stay `school_admin` only. `rcc_operator` cannot resolve or assign roles.

RG-016 items covered by tests in `services/cloud-api/test/exceptions-api-p2-036.test.ts`:
- Authorized `exception_operator` resolution after the membership grant.
- `rcc_operator` and `school_admin` cannot resolve (`403 ROLE_DENIED`).
- Other-school exception id is `404 NOT_FOUND` on read and on resolve (id not echoed).
- Missing membership `expectedVersion` is `409 VERSION_REQUIRED`. Stale membership `expectedVersion` is `409 STALE_VERSION`. Roles do not change on those failures.
- Success audit on role assignment (`action: assign_role`, `entityType: membership`, `outcome: success`) and on resolve (`action: exception_resolve`, `entityType: exception_case`, `outcome: success`).
- Resolve does not write signal state: `signal_command` count and Jordan dismissal version/state unchanged; `desiredMovement` is `422 SIGNAL_WRITE_FORBIDDEN`; resolved event `writesSignalState: false` and `grantsGuardianAuthority: false`.
- No bay fields: `bayId` on resolve is `400 BAY_FORBIDDEN`; success bodies do not contain `bay`.

RG-016 items left open (not implemented; would need policy or a route the frozen contract does not define):
- **Explicit remaining-student disposition at session close** (backlog acceptance and specs/18 `POST /v1/sessions/{id}/close`: expectedVersion, reconciliationReportId, unresolvedCaseAcknowledgements, every remaining student has an explicit disposition and responsible staff where held, physical batches reconciled, authorized closer, immutable closure report). `closeSession` still only checks session version and status. `EXCEPTIONS_CONTRACTS.md` does not define that close transition. Not added.
- **Deferred / unresolved cases block clean close** (specs/03 and `rcc-exceptions.md`). The contract says `deferred` still counts as unresolved, but this slice never writes `deferred` or `pending_secondary`, and close does not read exception cases. Not added.
- **Closing must not delete open follow-up exceptions** is true only because close does not touch exception rows. It is not an implemented close policy. Not claimed.
- **Retain with safe disposition** (`POST /v1/dismissals/{id}/retain`) is an older route, not re-specified here. Not changed and not claimed as RG-016 closure.
- **No separate secondary-reviewer endpoint.** Contract says this slice does not add one. Unnamed required reviewer stays `409 SECONDARY_REVIEW`.
- **Per-type `allowedResolutions` map** is not in the contract. Cases still store the six specs/07 resolutions.
- **Non-empty `evidenceRefs`** stays `422 EVIDENCE_UNVERIFIED`. No approved-evidence registry.
- **Client `restrictionDetail`** stays forbidden. No school custody-narrative source was added.
- **Oak seed still has no `exception_operator` actor.** Left that way on purpose. A later seed task may add a separate synthetic actor. Do not grant the role to `userOakRcc` and do not let `rcc_operator` resolve.
- RCC Exceptions/Admin UI, displays, and field evidence are not this task.

Files changed:
- `services/cloud-api/test/exceptions-api-p2-036.test.ts`
- `evidence/handoffs/TASK-P2-036.md`

Interfaces and migrations:
- None. No schema change. No seed `--force` or `--reset`. Shared demo ports were not touched.

How to run:
```bash
cd /workspace/rideguard-wt-backend-p2036
node --import tsx --test services/cloud-api/test/exceptions-api-p2-036.test.ts
npm test -w @rideguard/cloud-api
```

Exact verification commands:
```bash
node --import tsx --test services/cloud-api/test/exceptions-api-p2-031b.test.ts services/cloud-api/test/exceptions-api-p2-036.test.ts
npm test -w @rideguard/cloud-api
```

Observed pass fail blocked or not run results:
- Focused P2-036 file: **3 pass / 0 fail**.
- P2-031b plus P2-036: **11 pass / 0 fail**.
- `@rideguard/cloud-api`: **160 pass / 0 fail** (was 157 before these 3). sql.js in-memory. No product sources changed, so `tsc` was not re-run. Domain and device-adapters were not changed. No G1. Shared demo ports were not restarted. Seed `--force` / `--reset` was not run.

Screenshots logs and test artifacts:
- None beyond the test runner TAP.

Negative case and side-effect evidence:
- `403 ROLE_DENIED` for resolve (`rcc_operator`, `school_admin`) and for membership write (`rcc_operator`).
- `409 VERSION_REQUIRED` and `409 STALE_VERSION` on membership update.
- `404 NOT_FOUND` other-school id on GET and resolve.
- `400 BAY_FORBIDDEN` and `422 SIGNAL_WRITE_FORBIDDEN` on resolve. Case stays `open` at version 1. `signal_command` count and dismissal version/state unchanged.

Security privacy and operational implications:
- School scope is still `X-School-Id` plus membership. Cross-school ids are 404. Synthetic signed bearer only. No production IdP. No pickup-bay fields. No live-signal write. SEC-004 untouched. Oak seed unchanged.

Known limitations and unresolved decisions (fail closed; not guessed):
- See the open RG-016 list above. Those items were not guessed into new policy.

Rollback and compatibility:
- Test-only commit. Removing the test file rolls this task back. Routes and seed are unchanged.

Next owner and concrete next task:
- **RG Coordinator:** integrate `task/P2-036-rg016`.
- **RCC and Security:** review after this is on main. Do not treat this handoff as closing RG-016.
- **Later (not this contract):** session-close disposition policy, then a seed task for a separate synthetic `exception_operator` if a demo actor is required.

Non-claims:
- RG-016 is not closed. G1 is not claimed.
- No `exception_operator` on Oak `userOakRcc`.
- No new permission model. No bay fields. Resolve does not write signal state.
- No SEC-004. No production IdP.

Readiness stage: **tested** against the existing contract (local). Not E2E, not field-approved, no G1 claim. RG-016 remains open for the close/disposition items listed above.
