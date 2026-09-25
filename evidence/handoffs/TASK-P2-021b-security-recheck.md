# Engineering handoff

Task ID and requirement IDs: **TASK-P2-021b Security SEC-008 re-check** — independent confirmation whether Backend P2-021b staff live-read role gates on session SSE/events + snapshot close the **SEC-008 subscription slice**
Author and reviewer: RG Security (independent of implementer RG Backend)
Repository branch and commit: `task/P2-020c-sec015-016-recheck` — docs/evidence co-located on same tip (prefer one branch); audited tip **`633eaff6448bb26ad8b90d0eb9462b69307bd642`** (`633eaff`); prior code-audit base **`f759b71`** (P2-024 RCC UI label-parity only on top); confirmed merge **`a61966d`** (P2-021b) is ancestor of both
Worktree: `/workspace/rideguard-wt-security-p2020c` (local only; no remotes/push)
Specification and contract revisions read: `evidence/handoffs/TASK-P2-021b.md`, `TASK-P2-021a.md`; `docs/security/findings.md` SEC-008; `docs/security/findings/SEC-008.md`; `roles.ts` `LIVE_SESSION_READ_ROLES`; `routes/register.ts` SSE+snapshot gates; `snapshotService.ts` / `sessionEventsService.ts` defense-in-depth; `test/sse-live-read-roles-p2-021b.test.ts`; `test/live-freshness-w1-017.test.ts`

## Objective

Independently re-verify staff live-read role gates after P2-021b. Code review + tests run on `f759b71`; Coordinator tip renamed to `633eaff` (P2-024 RCC label-parity UI strings only — SEC surfaces unchanged). Close SEC-008 **subscription (SSE/snapshot) slice** only with evidence of guardian denial + staff allow + cross-school 404. Export/async (P2-021c/d) may remain accepted residual / deferred if inventory still shows those surfaces **absent**. Do not downgrade severity. Do not touch SEC-004. No G1.

## Decision

**SEC-008 — CLOSE** (subscription / live-read slice evidenced; export + async-worker surfaces remain **accepted residual / deferred** because still **absent**).

Severity was **not** downgraded while open; closed on remediation evidence for the live SSE/snapshot gap identified in P2-021a. **SEC-004 untouched.** **No G1.**

## Verification table — SEC-008 live-read gates

| # | Control | Evidence | Result |
|---|---------|----------|--------|
| 1 | `LIVE_SESSION_READ_ROLES` = staff live-board set; **excludes** `guardian` + `device_adapter` | `services/cloud-api/src/auth/roles.ts` | **PASS** |
| 2 | Route gate `requireRole(…, LIVE_SESSION_READ_ROLES)` on `GET …/events` and `GET …/snapshot` | `routes/register.ts` | **PASS** |
| 3 | Defense-in-depth `requireRole` at start of `openSessionEventStream` + `getSessionSnapshot` | services | **PASS** |
| 4 | Guardian Avery → snapshot **403** `ROLE_DENIED` (no visits/session aggregate) | focused test + suite in npm test | **PASS** |
| 5 | Guardian Avery → SSE events **403** `ROLE_DENIED` (no `text/event-stream`, no event frames) | focused test | **PASS** |
| 6 | Staff Oak RCC → snapshot **200** with aggregate | focused test | **PASS** |
| 7 | Staff Oak RCC → SSE **200** hello+snapshot stream | focused test | **PASS** |
| 8 | Cross-school Pine RCC + Pine school on Oak session → **404** `SESSION_NOT_FOUND` (SSE + snapshot) | focused + W1-017 regression | **PASS** |
| 9 | WebSocket product surface still **ABSENT** | inventory `ABSENCE_OK` (0 hits) | **PASS** (residual when built) |
| 10 | Export HTTP APIs still **ABSENT** | inventory | **PASS** → deferred P2-021c residual |
| 11 | Async outbox/workers still **ABSENT** | inventory | **PASS** → deferred P2-021d residual |
| 12 | SEC-004 / G1 not claimed | Scope | **CONFIRMED** |

## Independent test re-run

```bash
cd /workspace/rideguard-wt-security-p2020c
git rev-parse HEAD   # expect 633eaff… lineage; audit base was f759b71
git merge-base --is-ancestor a61966d HEAD
npm test
npm run typecheck -w @rideguard/cloud-api
cd services/cloud-api && node --import tsx --test test/sse-live-read-roles-p2-021b.test.ts test/live-freshness-w1-017.test.ts
```

| Step | Result |
|------|--------|
| tip lineage `633eaff` (audit base `f759b71`); `a61966d` ancestor | **CONFIRMED** |
| npm test domain | **24 pass** |
| npm test device-adapters | **19 pass** |
| npm test cloud-api | **129 pass** (incl. P2-021b **6/6**) |
| cloud-api typecheck | **PASS** |
| focused SSE roles + W1-017 | **10 pass / 0 fail** |
| absence inventory (WS/export/outbox) | **0 hits / ABSENCE_OK** |

Artifacts: `evidence/test-runs/2026-09-25-p2-021b-security-recheck/`, `docs/security/evidence/p2-021b-sec008-recheck/`

## Residuals (accepted; do not reopen subscription close)

| Residual | Status | Owner / notes |
|----------|--------|---------------|
| Export APIs school/role/audit when built | **Deferred TASK-P2-021c** | Fail-closed when implemented; inventory still absent |
| Async outbox/workers school scope when landed | **Deferred TASK-P2-021d** | Fail-closed when implemented; inventory still absent |
| Future WebSocket must match school+role rules | **Accepted** | SSE is current live channel; WS absent |
| Physical signal actuation | **SEC-004** open | Unrelated; unchanged |
| Not G1 / live-school / production | Explicit | — |

## Explicit non-claims

- **Not** G1 / live-school / production.
- **Not** a severity downgrade.
- Does **not** remediate SEC-004.
- Closing subscription slice does **not** claim export/worker authz (those surfaces absent → residual).

## Next owner

- **RG Coordinator:** Integrate SEC-008 close docs; keep P2-021c/d on board as deferred when export/workers are scheduled.
- **RG Backend / Analytics:** Implement P2-021c/d with Security negatives when those surfaces land.
- **RG Security:** Re-check export/worker slices when built (do not invent APIs now).
