# P2-018 / SEC-003 Security re-check — test-run summary

**Date:** 2026-09-25 (America/Chicago)  
**Branch:** `task/P2-018-security-sec003-recheck`  
**Audited tip at start:** `3c7ce5d1eea2ab0f9c8100e337f7a367eb76dc4a` (Board stamp)  
**Merge / impl / flake:** `e80eb43` / `f6925dc` / `e864383`  
**Decision:** **CLOSE** SEC-003 (local raw-Bearer finding) with explicit residuals — see handoff.

| Step | Result |
|------|--------|
| `git rev-parse HEAD` (start) | `3c7ce5d…` |
| domain build | **PASS** |
| device-adapters build | **PASS** |
| npm test domain | **24 pass / 0 fail** |
| npm test device-adapters | **19 pass / 0 fail** |
| npm test cloud-api | **108 pass / 0 fail** (incl. P2-018 **7/7**) |
| cloud-api typecheck | **PASS** |
| Focused `signed-synthetic-auth-p2-018.test.ts` | **7 pass / 0 fail** |
| Independent probe | **8 pass / 0 fail** |
| `npm run mint-token … --sub 33333333-…301` | **PASS** (JWT minted; insecure default secret flagged) |

Transcripts in this directory. Mirror notes: `docs/security/evidence/p2-018-sec003-recheck/`.
