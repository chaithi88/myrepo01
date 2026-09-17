# Engineering handoff

Task ID and requirement IDs: **TASK-W1-020 / RG-003** (INV-03, INV-04, INV-09; specs/05,12,18; first Security task: QR reservation/consumption + cross-school negative fixtures)
Author and reviewer: RG Security (author); independent human/engineering review still required for any live environment — this handoff is **not** human approval
Repository branch and commit: `task/W1-020-security-threat-model` — input HEAD `263e6d918be19a725ee9236d34a82901f4cab8b7`; implementation/tip `198bd8d820aa889c5c2e2c726462a412bf360338`
Specification and contract revisions read: AGENTS.md; `docs/source-package/agents/11_Security.md`; specs 01–06, 12–14, 18; `docs/architecture/DECISIONS.md` ADR-001–009; `docs/security/ROLE_PERMISSIONS.md`; `packages/domain` authorization/dismissal/signal; `services/cloud-api/src/auth/actor.ts`, verificationService, dismissalService; HANDOFF template

## What is implemented
- Full threat model with **separate runtime product vs build-time agent** sections
- access-matrix.csv, data-inventory.csv, security-test-plan.md, findings.md + findings/SEC-001..005
- Dependency vulnerability review with saved npm audit evidence (lockfile-only and post-install)
- Executable attack fixtures for replay, scope confusion, role escalation, stale authorization (protocol model + domain fail-closed)
- ROLE_PERMISSIONS.md extended (not discarded) with W1-020 enforcement reality notes

## Files changed
- `docs/security/threat-model.md` (new)
- `docs/security/access-matrix.csv` (new)
- `docs/security/data-inventory.csv` (new)
- `docs/security/security-test-plan.md` (new)
- `docs/security/findings.md` (new)
- `docs/security/findings/SEC-001.md` … `SEC-005.md` (new)
- `docs/security/dependency-review.md` (new)
- `docs/security/evidence/npm-audit-package-lock-only.{txt,json}`
- `docs/security/evidence/npm-audit-after-install.{txt,json}`
- `docs/security/ROLE_PERMISSIONS.md` (extended)
- `tests/security/qr-reservation-protocol.ts` (new)
- `tests/security/attack-fixtures.test.ts` (new)
- `evidence/handoffs/TASK-W1-020.md` (this file)
- `evidence/test-runs/2026-09-17-w1-020-security/*`

## Interfaces and migrations
- None to production APIs. Security-owned protocol **model** under `tests/security/` encodes expected RG-011 fail-closed behavior; cloud-api QR consume remains unimplemented.

## How to run
```bash
cd /workspace/rideguard-wt-security
npm install --no-fund --no-audit   # if needed
node --import tsx --test tests/security/*.test.ts
npm test -w @rideguard/domain
npm audit --package-lock-only
```

## Exact verification commands
```bash
node --import tsx --test tests/security/*.test.ts
npm test -w @rideguard/domain
npm audit --package-lock-only
npm audit
```

## Observed pass fail blocked or not run results
- Security attack fixtures: **17 pass / 0 fail** (2026-09-17 CT) — artifact `evidence/test-runs/2026-09-17-w1-020-security/attack-fixtures.txt`
- Domain package tests: **20 pass / 0 fail** — artifact `.../domain-npm-test.txt`
- `npm audit --package-lock-only`: **1 high, 3 moderate, 0 critical** (postcss via next; vitest/@vitest/mocker)
- `npm audit` after install: same counts
- Full cloud-api role-gate penetration suite: **not run / blocked** by missing role enforcement (SEC-001)
- Live pen test / human approval: **not run**
- Safe dependency upgrades in Security-owned paths: **none applied** (no Security runtime deps); Next/Vitest upgrades deferred to RG Teacher / RG RCC (findings-only)

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-w1-020-security/attack-fixtures.txt`
- `evidence/test-runs/2026-09-17-w1-020-security/domain-npm-test.txt`
- `docs/security/evidence/npm-audit-*.txt` / `.json`

## Negative case and side-effect evidence
- Replay: second consume → ALREADY_CONSUMED; idempotent key returns same releaseCommitId
- Scope: WRONG_SCOPE on cross-school validate/reserve/handoff
- Role: classroom_staff / guardian / device_adapter / rcc_operator denied for QR validate or commit/handoff as applicable
- Stale: GRANT_REVOKED, QR_EXPIRED, STALE_AUTHORIZATION, STALE_EPOCH; domain AUTHORIZATION_INVALID / COMMAND_EXPIRED
- INV-06: commit does not imply physical handoff

## Security privacy and operational implications
- Unresolved **high** findings SEC-001..005 **block** live-school / Enhanced-delegate / networked-auth / live-actuation release evidence
- Do not claim FERPA/COPPA/legal certification
- Bots are shared-credential peers (build-time section of threat model)
- Retention durations flagged **school/contract TBD**

## Known limitations and unresolved decisions
- ADR-008 / RG-011 not implemented in cloud-api
- OIDC/MFA not configured (ADR-006 proposed)
- Delivery BACKLOG/M0_CHECKLIST not edited (coordinator-owned); status update is this handoff: RG-003 threat model + matrix + fixtures **completed at specified/simulated**; full API abuse suite remains open
- Websocket/export/job scope tests not evidenced (SEC-008)

## Rollback and compatibility
- Docs/tests only; remove `docs/security/*` W1-020 additions and `tests/security/` if rolling back. No schema migrations.

## Next owner and concrete next task
1. **RG Backend**: implement per-route role gates (SEC-001) + RG-011 reservation/commit consume (SEC-002); wire negative API tests against real endpoints  
2. **RG Teacher / RG RCC**: plan Next/postcss and vitest upgrades (SEC-006/007)  
3. **RG Coordinator**: update BACKLOG/M0 RG-003 status from this handoff evidence  
4. **RG Security (later RG-024)**: re-test against implemented API; pen-test before live school

## Readiness stage
**specified** (threat model, matrices, inventory, test plan, findings) + **simulated** (executable attack fixtures and domain fail-closed tests).  
**Not** bench-tested against full QR API, **not** field-tested, **not** approved for any named production/pilot environment.
