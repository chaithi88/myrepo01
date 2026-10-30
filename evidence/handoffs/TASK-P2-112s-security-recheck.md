# TASK P2-112s — Security independent recheck of b2e01c1f (Backend P2-112b) — synthetic/local only

Reviewed: b2e01c1f (worktree /workspace/rideguard-wt-security-p2112s, branch task/P2-112s-security-recheck; non-evidence diff vs b2e01c1f = 0 files). Control: efce4fd (P2-111s worktree, product == efce4fd).
Evidence: evidence/test-runs/2026-10-30-p2-112s-security-recheck/ (README.md, case-table.md, diff-efce4fd-b2e01c1f.md, probe logs per tree×driver).
No product code changed. No push. No git config. Commits authored RG Security.

## Step 0 — diff efce4fd..b2e01c1f
Product: only services/cloud-api/src/services/authorizationProtocolService.ts (validate binding: validateWrongScope :456-470, VALIDATE_BINDING_CODES :475, validateVisitBindingOk :482-504, isUuid gate :518, binding before grant-state checks). Plus teacher-web neutral copy + fail-closed unknown reason, contracts (openapi + fixtures + validator), runbook. **No migration / DB schema change → code-only restart applicable.** Changed tests reviewed: fixture adaptations (bindJordan, stale-binding clear, Riley visit) with assertions unchanged; copy assertions updated to the neutral copy; nothing weakened (diff-efce4fd-b2e01c1f.md).

## Results (sequential; sql.js, PGlite, TCP pg 127.0.0.1:55883)
| Probe | efce4fd control | b2e01c1f sqljs | PGlite | pg |
|---|---|---|---|---|
| probe-p2112s (NF-17 P0,i,i-b,ii-a..d,iii,iv,v,vi,vi-b,v+vi,X; O; F) | 16/16 reproduce (sqljs/PGlite/pg) | 16/16 | 16/16 | 16/16 |
| probe-p2112s-case, claim | 23/31, 5/31, 5/31 | 31/31 | **29/31** | **29/31** |
| probe-p2112s-case, reject422 (P2-112c contract) | — | 11/31 | 11/31 | 11/31 |
| 12 regression probes (NF-9/10/11/13/15/16, P2-106/108 tokens+inv, qr-wrongchild, P2-110 24×2 & 12×3, P2-111 nf17) | — | all pass | all pass | all pass |
Full suites on b2e01c1f: tsc 0 errors; npm sql.js 1154 / 1153 pass / 0 fail / 1 skip; npm PGlite 1154 / 1153 / 0 / 1; teacher-web 283/283; parent-web 79/79; contracts 219 passed / 0 failed.

## Findings
- NF-17 lower-case: every refused case → byte-identical neutral WRONG_SCOPE, only an idempotency_record write (stored body neutral), identical replay, no id/name echo, downstream reserve/handoff refused — on all 3 drivers. Control reproduces (ii-a, v, vi, vi-b, v+vi valid:true + writes; ii-c/ii-d ALREADY_CONSUMED with echo).
- **Case variant (Architect report reproduced, confirmed on TCP pg too):** UPPER/mixed-case visitId of the *correct* visit → 200 valid:true + visit_party/audit write on PGlite and pg; neutral on sql.js. Contradicts Backend's P2-112b claim ("neutral on all 3 drivers") and fails the P2-112c reject-422 contract on all drivers (sql.js gives 200 neutral + idem record). Root cause: UUID_RE `/i` (:1015/:1016) passes the :518 gate; :523 lookup on a pg uuid column is case-insensitive and returns the canonical id; binding/record/response then use String(visit.id) (:482-504, :661, :679) while reserve compares the body id with JS `!==` (:145, fail-closed). **No wrong-child release, no binding bypass**: every refused NF-17 case in UPPER/mixed is neutral on all drivers; stored visit_party.visit_id is lower-case canonical; downstream refuses every refused case in every id-case combo; no 5xx. Severity therefore stays Low (inconsistency/contract non-conformance), not escalated.
- OBS-7/OBS-8: wrong-visit revoked/expired/lazy-expiry-due/not-active/qr-expired/live-other-student/creator-ineligible/consumed → 1 distinct body, 1 status/header set, no write (lazy expiry no longer fires on the wrong visit) on all 3 drivers. Timing medians flat (observational). Right-visit grant-state refusals return specific codes with id echo (documented behaviour).
- Malformed visitId (~27 values): 422 VALIDATION, 0 domain SQL (spy), 0 writes, 0 idem rows, no echo on all 3 drivers (control sql.js: 200 WRONG_SCOPE + idem record).
- NF-14 V7 still reproduces (open).

## Disposition
- NF-17: **PARTIAL** on b2e01c1f — all lower-case cases closed on 3 drivers; the case-variant inconsistency (PGlite/pg accept non-lower visitId) is part of NF-17 and open until P2-112c passes `PROBE_CASE_EXPECT=reject422` on all 3 drivers. Low.
- OBS-7: **CLOSED**. OBS-8: **CLOSED** (wrong visit); right-visit echo is documented behaviour.
- Code-only demo restart (local synthetic demo only): **GO-with-notes** for b2e01c1f (no migration; no release bypass; all suites green); preferred target is P2-112c once it passes the reject422 matrix. No production claims.

## Open findings (after P2-112s)
| id | sev | status | owner | note |
|---|---|---|---|---|
| NF-17 | Low | **PARTIAL** | Backend (P2-112c) | lower-case closed on 3 drivers; non-lower visitId accepted on PGlite/pg (correct visit only), 200-neutral+idem on sql.js; P2-112c must 422 before DB read |
| OBS-7 | obs | **Closed** | — | single neutral body on wrong visit |
| OBS-8 | obs | **Closed** | — | binding before grant-state checks; no echo / no lazy-expiry write on wrong visit |
| OBS-6 | obs | Open | Parent/Backend/DevOps | synth-claim-jordan aid not behind a flag |
| NF-14 | Medium | Open | Chandra (policy) → Architect/Backend | person_ref not bound to party (V7 reproduces) |
| Q5 | question | Open | Chandra | approve without guardian accept |
| RF-5, NF-6, OBS-1..5, C1, AUD-R, Q1-Q4 | — | unchanged | — | as in P2-108s |
| RG-016, SEC-004 | — | Open | — | not closed by Security |
Closed and staying closed: NF-9a/b/c, NF-10, NF-11, NF-12, NF-13, NF-15, NF-16, P2-110.
Note for Architect: Backend flagged contract staleness (openapi ValidateQrResult) — contract should state lower-case-only visitId once P2-112c lands.

## pg teardown
0 leftover rg_sec_p2112s DBs; guard log 17/17 on 55883, 0×5432, 0×rideguard_cloud, 17/17 masked, 0 literal pw; server stopped, 55883 free; /tmp/pg-p2112s* removed; binaries manifest before=after 5a7749a46df632d6 (1037 entries). 5432 never connected.
