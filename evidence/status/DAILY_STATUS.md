# Daily engineering status

Date and repository revision: **2026-09-25 CT** — local `/workspace/rideguard` tip `5fe31ff`. **No remotes** (D02 stay local).

Current milestone: **M1 Standard** (G1 not claimed) + **M2 ParentView / Enhanced** in progress. Not production-ready.

## Active now
- (none assigned pending next wave)

## Recently closed / integrated
- **POST-P2-015 re-smoke** @ `bc46f89` — Parent Today / claim eligible / Enhanced physical API PASS; cloud-api 94/94; see `evidence/status/POST_P2-015_RESMOKE.md`. Healthy for QA P2-008 re-run (fresh tip seed). Not G1.
- **TASK-P2-015** Enhanced seed (Jordan ready_for_pickup + relative claim/window TTLs) — **integrated @ 41ebe9a**. Claim TTL regression fixed: `synth-claim-jordan` resolve → **eligible** on 2026-09-25 wall clock; cloud-api **94/94** PASS (was ~84/92 with expiry).
- **TASK-P2-008 re-verify** — **integrated @ 5fe31ff**, re-verified on `bc46f89`/P2-015 (Parent Enhanced 15/15 + AB-PD 8/8; 23/23 simulated pass). T24–T29/browser E2E not-run; G1 not claimed.
- SEC-001, SEC-002, SEC-006, SEC-007, SEC-012, SEC-013, SEC-014 closed with evidence. **TASK-P2-014** Security re-check integrated @ `425b540` (CLOSE SEC-012/013; guardian-isolation 15/15; AB-PD 8/8). Parent P2-000..015 wave largely integrated (Today, guardian APIs, delegate-web, Enhanced Teacher verifier, Expo shell, claim/mint/rate-limit, approve-before-mint, relationship isolation, Enhanced seed).

## Open highs (not closed)
SEC-003 (synthetic Bearer), SEC-004 (live actuation), SEC-005 (guardian import linking).

## Residuals (P2-015)
Relative claim/window TTLs refresh on fresh seed; long-lived sqlite without re-seed can age out after 7d (`rm` local sqlite + restart API). No G1.

## Nothing waiting on Chandra for local synthetic engineering
Deferred (do not block local work): D02 remote, D04 pilot school, D05 hardware, D06/D07 live policy, D08 custody (M3), D09 SMS/SIS, store signing.

Next demo: cloud-api :4000 + parent-web :3003 + delegate-web :3004 + teacher-web Enhanced panel (synthetic Quinn Oakridge / Jordan claim; physical-after-consume unblocked).
