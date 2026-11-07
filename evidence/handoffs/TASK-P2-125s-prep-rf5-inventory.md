# Handoff — TASK-P2-125s-prep RF-5 inventory

**Owner:** RG Security  
**Next owners:** RG Backend (P2-123\* enforcement), RG Coordinator (board / routing), later RG Security (P2-125s recheck)  
**Recorded:** Sat 2026-11-07 ~2:50 PM CT (America/Chicago)  
**Input revision (local main):** `501fe3e29cfb9acdd33d28aadaed0c63aeaefac8`  
**Branch / worktree:** `task/P2-125s-prep-rf5-inventory` @ `/workspace/rideguard-wt-security-p2125prep`  
**Evidence commits:** `fdd8e064` (inventory), `a02dea890dade196d2cb490907ee109a2ee4ac21`  
**Scope:** LOCAL SYNTHETIC ONLY. No production claims. No push / no PR. No product code changes. **SEC-004 OPEN. RG-016 OPEN. No G1.**

---

## Objective

Per Coordinator P2-125s-prep and Chandra decision item 4 (reported): document **exactly which passes** RF-5 covers and **every server-side use point, alternate route, and replay path**, so Backend P2-123\* enforcement can be checked against it. Produce an enforcement checklist and flag silent/disagreeing points as questions for Chandra (no policy decided here).

## Requirement / decision IDs

- RF-5 (Chandra batch item 4)  
- Related: Q3/item 1, C1/item 2, NF-14/item 12, Q5/item 14, sessions/return-to-class item 15, O2/item 16  
- Prior Security: RF-5/OPEN-A (P2-084s, P2-091s)

## Inputs read

- `/workspace/rideguard-coord/CHANDRA_DECISIONS_2026-11-07.md` (Coordinator-reported Chandra answers; quoted in inventory)  
- `AGENTS.md`; specs `01`–`06`, `12`–`14` under `docs/source-package/specs/`  
- `docs/source-package/agents/11_Security.md`  
- Prior handoffs: `TASK-P2-084s-*`, `TASK-P2-091s-security-assessment.md`, `TASK-P2-106s-*`, `TASK-P2-108s-*`, and RF-5 mentions in status snapshots  
- Code-read: `services/cloud-api/src/routes/register.ts`, `delegationService.ts`, `claimPresentationService.ts`, `authorizationProtocolService.ts`, `dismissalService.ts`, `guardianArrivalService.ts`, `guardianService.ts`, `verificationService.ts`, `idempotency.ts`, `auth/syntheticToken.ts`, cleanup scripts, edge/display token notes

## Deliverables

| File | Purpose |
|------|---------|
| `docs/security/RF-5-inventory.md` | Full inventory: 8 pass/artifact types (P1–P8), use points with method/path/handler:line/service, alternate + replay paths, invalidating transitions, enforcement checklist E1–E18, open questions Q-RF5-A..E + Q-C1-impl |
| This handoff | Routing + summary for Backend / Coordinator |

## Implementation summary

No product code changes. Inventory only (code-read). Pass types covered:

1. **P1** Delegation grant  
2. **P2** Delegation claim token  
3. **P3** QR presentation opaque  
4. **P4** Release reservation (delegation-scoped + party-neutral)  
5. **P5** Release commit / consumption (+ Enhanced handoff / physical confirm)  
6. **P6** Invitation accept token (Q5)  
7. **P7** Guardian arrival / visit_party binding  
8. **P8** Driver verification record (NF-14)

Out of RF-5 pass scope (documented): synthetic Bearer JWT, display sessions, RFID/LPR refs, idempotency_record-as-pass, audit history.

**Use points counted in checklist:** E1–E18 (18 enforcement lines).

## Verification

| Check | Result |
|-------|--------|
| Worktree from main `501fe3e2` | Yes |
| Product code diff | None (docs/security + evidence/handoffs only) |
| Demo ports / `rideguard_cloud` / :5432 | Not touched |
| Runtime probes | Not required for prep; code-read marked throughout |
| `git config` | Not run |

## Top risks / gaps (code-read @ 501fe3e2)

1. Classic RF-5: `getDelegation` / `revokeDelegation` still creator-scoped with **no** eligibility gate.  
2. C1 APPROVED (item 2) but Standard handoff still sets `authorizationValid = true` without eligibility.  
3. Return-to-class / O2 outstanding-permission invalidation not found as completed API on this tip.  
4. NF-14 still OPEN (`person_ref` unbound).  
5. Idempotency replay vs later ineligibility needs Chandra rule (Q-RF5-B).

## Unresolved / Chandra questions

See inventory §6: **Q-RF5-A** (by-id read/revoke after restriction), **Q-RF5-B** (idempotency replay after ineligibility), **Q-RF5-C** (affected triggers / Q2 values), **Q-RF5-D** (return-to-class breadth to claim/presentation), **Q-RF5-E** (O2 grant state vs no auto-void), **Q-C1-impl** (confirm Standard eligibility implementation). Still UNAPPROVED: Q1, Q2, Q4, custody, QR bypass, delegate-without-QR.

## Next actions

1. **Coordinator:** accept inventory; route Q-RF5-* clarification batch if desired; keep P2-125s blocked on Backend P2-123\* + P2-116b.  
2. **Backend:** implement P2-123\* against checklist E1–E18; do not auto-void history; fail closed at every use point.  
3. **Security (later P2-125s):** independent recheck NF-14, RF-5, Q5, Q3/O2, session uniqueness/return-to-class; NF-14 closes only on Security PASS. Review DevOps P2-127 token-cleanup dry-run scope when it lands.  
4. **Demo:** unchanged by this task.

## Rollback

`git revert` the docs/evidence commits on this branch. No schema or runtime change.

## Readiness

**specified** — inventory complete for Backend to design against. Not a Security PASS/FAIL recheck.
