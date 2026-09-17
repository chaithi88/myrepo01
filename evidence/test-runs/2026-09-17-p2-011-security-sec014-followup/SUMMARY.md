# P2-011 Security SEC-014 follow-up — test-run summary

Tip audited: `5f427c9` (Mark P2-011 live mint flip integrated; assign P2-012 rate-limit)
Worktree: `/workspace/rideguard-wt-security-sec014b` branch `task/P2-011-security-sec014-followup`
Date: 2026-09-17 (America/Chicago)

## Decision
**KEEP OPEN** SEC-014 (severity remediation: client live mint + AB-PD-11 code controls vs live path; rate-limit / possession / URL residuals remain). Severity **high** not downgraded. No G1 claim.

## Results
| Step | Result |
|------|--------|
| domain build | PASS |
| device-adapters build | PASS |
| ui build | PASS |
| npm test domain | 24 pass / 0 fail |
| npm test device-adapters | 19 pass / 0 fail |
| npm test cloud-api | 73 pass / 0 fail |
| cloud-api typecheck | PASS |
| delegate-web typecheck | PASS |
| delegate-web unit tests | 22 pass / 0 fail |
| focused P2-010 claim suite | 7 pass / 0 fail |
| AB-PD fixtures (parent-delegate-authz) | 8 pass / 0 fail |
| live-smoke-p2-011 (:4011) | LIVE_SMOKE_OK |
| createDelegateApi auto→cloud when health OK | PASS — ctor CloudClaimClient; synthetic only when mode=synthetic or health fail |
| rate-limit probe 20× GET claim | 20×200 (no rate-limit on tip) |

## Notes
- `:4000` instance returned 404 on `/v1/claims/*` (older/unrelated process); smoke used `:4011`.
- P2-012 rate-limit worktree exists but tip here is still `5f427c9` without rate-limit code.
