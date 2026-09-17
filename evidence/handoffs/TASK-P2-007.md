# Engineering handoff — TASK-P2-007

Task ID and requirement IDs:
- TASK-P2-007 (Parent/delegate threat slice)
- INV-02, INV-03, INV-04, INV-11; PRD-003, PRD-007
- Findings: SEC-012..SEC-016 added; SEC-002 / SEC-003 / SEC-005 deepened (not closed)

Author and reviewer:
- Author: RG Security
- Independent reviewer: not required for this specified/simulated docs+fixtures slice

Repository branch and commit:
- Branch: `task/P2-007-parent-delegate-threat`
- Input revision (git HEAD at start): `03d18ba279d577f39ac4fc36b451535119bad7aa`
- Deliverable tip (docs/fixtures): `1bf4f350e453e9363a7dd1cbde320d6b064116e6`
- Branch HEAD after handoff commits: run `git rev-parse HEAD` (expected tip includes P2-007 deliverable `1bf4f350e453e9363a7dd1cbde320d6b064116e6`)

Specification and contract revisions read:
- AGENTS.md; agents `08_Parent.md`, `11_Security.md`
- Specs 05, 09, 12, 18 (docs/source-package/specs/)
- docs/security/threat-model.md, findings.md, access-matrix.csv, data-inventory.csv, security-test-plan.md, ROLE_PERMISSIONS.md
- docs/design/screens/delegate-qr.md
- packages/contracts/openapi/openapi.yaml (`/delegations*`, QR validate)
- apps/parent-web, apps/delegate-web, apps/parent-mobile (scaffolds only)
- services/cloud-api: no guardian relationship/delegation mint routes on tip; verificationService notes RG-011 unimplemented
- evidence/handoffs: no P2-000/001/002 on tip (W1-* only)

What is implemented:
- Focused parent/delegate threat model document
- Findings SEC-012..016; SEC-002 explicitly remains **open** pending P2-004 / RG-011
- Access matrix + ROLE_PERMISSIONS guardian/delegate/session rows
- Security test plan AB-PD-01..12
- data-inventory rows for relationships, claim/presentation tokens, parent sessions
- Executable simulated fixtures for relationship isolation / token opacity (no full Parent stack)

Files changed:
- docs/security/parent-delegate-threat-slice.md (created)
- docs/security/findings.md (updated)
- docs/security/findings/SEC-012.md .. SEC-016.md (created)
- docs/security/access-matrix.csv (extended)
- docs/security/ROLE_PERMISSIONS.md (extended)
- docs/security/security-test-plan.md (extended)
- docs/security/data-inventory.csv (extended)
- tests/security/parent-delegate-authz.mjs (created)
- evidence/test-runs/2026-09-17-p2-007-parent-delegate/parent-delegate-authz.txt (created)
- evidence/handoffs/TASK-P2-007.md (this file)

Interfaces and migrations:
- None (Security docs + fixtures only; no API/schema migrations)

How to run / Exact verification commands:
```bash
cd /workspace/rideguard-wt-security-p2007
node --test tests/security/parent-delegate-authz.mjs
rg -n 'SEC-002' docs/security/findings.md   # must still show open
```

Observed pass fail blocked or not run results:
- `node --test tests/security/parent-delegate-authz.mjs` → **8/8 pass** (AB-PD-01..08) — simulated model only
- Artifact: `evidence/test-runs/2026-09-17-p2-007-parent-delegate/parent-delegate-authz.txt`
- Existing `tests/security/attack-fixtures.test.ts` — **not-run** this task (requires workspace tsx/deps; prior W1-020 coverage unchanged)
- Parent-web / delegate-web / cloud-api guardian E2E — **not-run** (scaffolds / APIs absent)
- AB-PD-09..12 (API consume, forwarded QR≠identity UI, referer/SW, CSRF) — **not-run**

Screenshots logs and test artifacts:
- `evidence/test-runs/2026-09-17-p2-007-parent-delegate/parent-delegate-authz.txt`

Negative case and side-effect evidence:
- Model denials: RELATIONSHIP_DENIED, CLAIM_NOT_OPAQUE, PRESENTATION_STALE, GRANT_REVOKED, LINK_REVIEW_REQUIRED
- Explicit: validation does not consume (AB-PD-06); SEC-002 consume protocol still unimplemented

Security privacy and operational implications:
- Parent M2 must not claim Enhanced delegated pickup release-ready while SEC-002 open
- Parent auth must not copy staff Bearer=user-id (SEC-003)
- No FERPA/COPPA certification asserted; retention school/contract TBD
- Synthetic data only; no live SMS / real student records

Known limitations and unresolved decisions:
- **SEC-002 remains open** until Backend TASK-P2-004 / RG-011 reservation→commit→consume evidence
- Guardian APIs and Parent apps not built on this tip (P2-000 contracts may still be in progress)
- Dual-control for school admin linking TBD
- Exact claim/presentation TTL values need usability+security testing (specs propose ~60s presentation)

Rollback and compatibility:
- Docs/fixtures only — revert commit to restore prior security docs; no runtime dependency

Next owner and concrete next task:
- **RG Backend P2-002 / P2-004 (RG-011):** Implement relationship-scoped guardian APIs + QR reservation→commit→consume; supply evidence so Security can re-check SEC-002 / SEC-012 / SEC-014
- **RG Parent P2-001 / P2-005:** Onboarding, Today, create/revoke, delegate-web states per `delegate-qr.md` + PD-T4..T8 / SEC-014..016
- **RG QA P2-008:** E2E negatives — cross-family, revoked grant, forwarded QR, screenshot-after-expiry, wrong-school
- **RG Security:** Re-check when API evidence lands; **do not close SEC-002** without P2-004 evidence

Readiness stage:
- **specified** (threat slice, findings, matrix, inventory, test plan)
- **simulated** (AB-PD-01..08 fixtures executed)
- **Not** implemented / bench-tested / field-tested / G1 / Enhanced live / production-approved

Explicit statement:
**SEC-002 remains open pending P2-004 / RG-011 implementation evidence.**
