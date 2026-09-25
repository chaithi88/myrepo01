# Engineering handoff

Task ID and requirement IDs: **TASK-P2-014 Security SEC-012 / SEC-013 re-check** — independent confirmation whether integrated P2-014 (relationship isolation + invitation/linking hardening) closes **SEC-012** (PD-T1/T2) and **SEC-013** (PD-T3)
Author and reviewer: RG Security (independent of implementer RG Backend)
Repository branch and commit: `task/P2-014-security-sec012-013-recheck` — docs/evidence on this Security branch; audited integrated tip `55cc4fc` / merge `c6da40a` / impl `f84517d`
Specification and contract revisions read: `docs/security/findings.md` SEC-012/013; `docs/security/findings/SEC-012.md`, `SEC-013.md`; `docs/security/parent-delegate-threat-slice.md` PD-T1..T3; Backend `evidence/handoffs/TASK-P2-014.md`; `guardianService.ts`; `register.ts` guardian/invitation routes; migration `0006_p2_014_invitation_accept_token.sql`; `guardian-isolation-p2-014.test.ts`; `tests/security/parent-delegate-authz.mjs`

## Objective
Re-verify fail-closed guardian↔student relationship isolation and invitation accept-token / linking hardening on integrated P2-014; decide **CLOSE vs KEEP OPEN** per finding independently without downgrading severity or claiming G1. Close only with independent pass evidence.

## Commits reviewed
| Commit | Role |
|--------|------|
| `f84517da8366f5da4df1cdc0f5fc90190a317a0c` | Backend impl — SEC-012 isolation + SEC-013 invitation hardening |
| `c6da40a368b4d4b9ebd83e201c25ae82146efedc` | Coordinator integrate P2-014 onto mainline |
| `55cc4fc8e8143b84fc4dd41114ea1eefec5d387a` | Mark P2-014 integrated; await Security re-check (branch tip at re-check start) |

## Files inspected
- `services/cloud-api/src/services/guardianService.ts` — `requireActiveRelationship`; list own relationships only (no household expand); `mintInviteAcceptToken` / hash-only persist; `acceptInvitation` (no relationship create); `rejectSelfLink`; `decideInvitation` self-approve forbid; Today pending `accessGranted: false`
- `services/cloud-api/src/services/delegationService.ts` — `requireLinkedWithCreatePerm` per-(guardian, student, school)
- `services/cloud-api/src/routes/register.ts` — relationships / invitations / accept / self-link / parent today
- `database/migrations/0006_p2_014_invitation_accept_token.sql` — `accept_token_hash`, `expires_at`, `accepted_at`
- `services/cloud-api/test/guardian-isolation-p2-014.test.ts`
- `tests/security/parent-delegate-authz.mjs` AB-PD-01..08
- Backend handoff `evidence/handoffs/TASK-P2-014.md`

## Verification 1 — SEC-012 relationship isolation (PD-T1/T2)

| # | Behavior | Evidence | Result |
|---|----------|----------|--------|
| 1 | Cross-family read: Avery relationships exclude Alice/Bob/Carol | Focused suite | **PASS** |
| 2 | Sibling over-scope: Casey→Jordan active; Riley pending `accessGranted: false` until school approve | Focused suite | **PASS** |
| 3 | Wrong guardian: Avery cannot list Casey invitations | Focused suite | **PASS** |
| 4 | Cross-school: Pine guardian → `CROSS_SCHOOL_DENIED` on Oak relationships/Today | Focused suite | **PASS** |
| 5 | Cross-family mutation: Avery cannot create delegation for unlinked Alice → `RELATIONSHIP_REQUIRED` | Focused suite | **PASS** |
| 6 | Sibling over-scope mutation: Casey cannot create delegation for pending Riley → `RELATIONSHIP_REQUIRED` | Focused suite | **PASS** |
| 7 | Code: lists filter `school_id` + `guardian_user_id` only; comment forbids household expand | Code review | **PASS** |
| 8 | AB-PD-01..04 relationship fixtures | `parent-delegate-authz.mjs` | **PASS** |

## Verification 2 — SEC-013 invitation / linking (PD-T3)

| # | Behavior | Evidence | Result |
|---|----------|----------|--------|
| 1 | Opaque accept token (`inv_` + 24 random bytes); entropy/opacity assert | Code + create test | **PASS** |
| 2 | Hash-only persistence (`accept_token_hash` = sha256); raw token ≠ DB | Focused suite | **PASS** |
| 3 | TTL / `expires_at`; expired accept/approve → `INVITATION_EXPIRED` / `INVITATION_NOT_OPEN` | Migration + focused | **PASS** |
| 4 | Accept alone does **not** create relationship; Today Riley still `accessGranted: false`; delegation still `RELATIONSHIP_REQUIRED` | Focused suite | **PASS** |
| 5 | Self-link always → 403 `LINK_REVIEW_REQUIRED` | Focused + AB-PD-08 | **PASS** |
| 6 | Self-approve forbidden even dual-role → `SELF_APPROVE_FORBIDDEN`; guardian ROLE_DENIED on create/approve | Focused suite | **PASS** |
| 7 | Token reuse → `INVITATION_TOKEN_CONSUMED` | Focused suite | **PASS** |
| 8 | Cross-school / cross-tenant accept fail closed | Focused suite | **PASS** |

## Verification 3 — independent test re-run

```bash
cd /workspace/rideguard-wt-security-sec012
git rev-parse HEAD   # 55cc4fc…
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
npm run typecheck -w @rideguard/cloud-api
node --test tests/security/parent-delegate-authz.mjs
node --import tsx --test services/cloud-api/test/guardian-isolation-p2-014.test.ts
```

| Step | Result |
|------|--------|
| domain build | **PASS** |
| device-adapters build | **PASS** |
| npm test domain | **24 pass / 0 fail** |
| npm test device-adapters | **19 pass / 0 fail** |
| npm test cloud-api | **84 pass / 8 fail** — fails **only** in P2-010/P2-012 claim suites (seed window `SEED_SCHOOL_DATE=2026-09-17` expired vs wall **2026-09-25** → outcome `expired`). **SEC-012 6/6 and SEC-013 9/9 PASS inside this run.** |
| cloud-api typecheck | **PASS** |
| Focused guardian-isolation P2-014 | **15 pass / 0 fail** (6 SEC-012 + 9 SEC-013) |
| AB-PD fixtures | **8 pass / 0 fail** |

Artifacts: `evidence/test-runs/2026-09-25-p2-014-security-recheck/`, `docs/security/evidence/p2-014-sec012-013-recheck/`

## Decision: **CLOSE** SEC-012; **CLOSE** SEC-013

**Rationale (SEC-012):** Independent Fastify-inject evidence proves fail-closed per-(guardian, student, school) isolation: cross-family read/mutation denied; sibling over-scope blocked until school approve; pending Today chip only (`accessGranted: false`); cross-school denials hold; AB-PD-01..04 still green. Severity was **not** downgraded while open; closed on remediation evidence. **No G1 / live-school / production claim.**

**Rationale (SEC-013):** Accept-token is opaque + hash-only + TTL; accept alone does not create relationship or Today access; self-link always `LINK_REVIEW_REQUIRED`; self-approve forbidden; reuse / expire / cross-tenant / cross-school fail closed. AB-PD-08 still green. Severity was **not** downgraded while open; closed on remediation evidence. **No G1.**

**Not claimed:** G1, live-school, production, dual-control school-admin linking, SEC-003 networked Bearer remediation, SEC-005 roster/import linking path.

## Residuals (do not reopen SEC-012/013)

| Residual | Status | Owner / notes |
|----------|--------|---------------|
| Synthetic Bearer = user id | **SEC-003** open | Unchanged; blocks networked/pilot evidence |
| Roster/import guardian linking | **SEC-005** open | Distinct from Parent invitation surface (SEC-013) |
| School-admin single-approver linking | **Accepted residual** (PD-T3) | Dual-control TBD |
| Claim seed window vs wall clock | **Orthogonal** | P2-010/P2-012 suites fail on 2026-09-25 because seed date is 2026-09-17; does **not** reopen closed SEC-014 or block SEC-012/013 close criteria. Backend/QA may refresh seed date or freeze clock in those suites. |
| OpenAPI additive only | Note | Architect wholesale contract ownership unchanged |

## Remaining open highs after this decision
**SEC-003, SEC-004, SEC-005** (3). Severity counts: critical 0 · **high 3** · medium 3 · low 2 · info 1. (SEC-012 and SEC-013 closed; was 5 highs after prior SEC-014 close.)

## Next owner
- **RG Coordinator:** Integrate Security close docs; do **not** mark G1 from SEC-012/013 close alone.
- **RG Parent:** Wire accept + self-link denials in onboarding UX; surface pending `accessGranted: false`.
- **RG Backend / Integrations:** SEC-005 import path remains open; optional dual-control for school-admin approve.
- **RG Backend (optional):** Refresh claim seed window / clock-freeze so P2-010/P2-012 suites stay green across calendar days.

## Readiness stage
**simulated** — SEC-012 and SEC-013 closed on synthetic fixture evidence. **Not** live-school / G1 / production.
