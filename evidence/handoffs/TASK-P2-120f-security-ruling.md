# TASK-P2-120f — Security ruling (handoff)
**Owner:** RG Security · **Branch:** `task/P2-120f-security-ruling` (worktree `/workspace/rideguard-wt-security-p2120f-ruling`) from main `23f16cb2` · **Recorded:** Fri 2026-11-20 ~03:15–03:30 CST (America/Chicago). Local + synthetic. No product code changed; no push.
**Ruling:** `docs/security/P2-120f-ruling.md`. **Evidence:** `evidence/test-runs/2026-11-20-p2-120f-security-ruling/` (static-checks.txt, contracts-tests-main.txt, contract-tests-main.txt vs contract-tests-86c7b76f.txt).
Prerequisite met: P2-125s3 handoff committed first (`task/P2-125s3-security-p2123i-recheck` tip `5c665635`).

| Item | Ruling | Key conditions |
|---|---|---|
| (i) runtime impact | **ACCEPT** | cloud-api loads no openapi/schema/validator at runtime, has no contracts dependency; only the test helper reads openapi.yaml (9 files: 150/6 at main = 150/6 at 86c7b76f, same pre-existing failures); contracts 255/0. Contract now ahead of runtime (omitted still 400 as built). |
| (ii) optional revision | **ACCEPT-with-conditions** | No bypass of `dismissalService.ts:559` and no laundering today: the only revision writer (`delegationService.ts:507`) also revokes, and revoked grants are refused at verify (403), reserve/commit and handoff. C1 compare-when-sent + store grant's value; C2 invariant in ADR + re-review trigger; C3 structural test; C4 teacher-web omit instead of `?? 1`. Required + 409 = acceptable stricter alternative, **Chandra's call**. |
| (iii) 422 VALIDATION | **ACCEPT-with-conditions** | C5 strict raw-value integer check (no `Number()` coercion; `1e400`→Infinity→422); C6 null = 422, clients omit; C7 T6/T7/T8 → PASS with 0 pg 500. No leakage (constant message, no revision echo, ordered after 404/403). |
| (iv) AU-1/AU-2 | **ACCEPT-with-conditions** | Same-tx + `changes===1` gating correct on all 3 adapters; payloads clean field-by-field. C9 revoke-reason exposure (free text, PII-prone, readable by 3 roles) — **Chandra's call**, redact/reason-code before non-local use; no retention = flag for non-local deploy (AUD-R); C10 widen forbiddenPayloadKeys; C11 canonical server ids in audit; C12 open AU-3 for unaudited invitation approve/accept/deny/create, handoff, confirm (proposed Medium for approve); C13 ORDER BY in invitation sweep; C14 Security recheck of P2-123j (now on main) still owed. |

Severities unchanged: AR-1 Low, AR-2 Low, AR-3 Info, AU-1 Low, AU-2 Medium stay OPEN until implemented + rechecked. RG-016, SEC-004 OPEN.
