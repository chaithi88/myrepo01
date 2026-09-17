# Dependency vulnerability review (W1-020 / RG-003)

**Date:** 2026-09-17 (America/Chicago)  
**Input revision:** `263e6d918be19a725ee9236d34a82901f4cab8b7`  
**Command run:**

```bash
cd /workspace/rideguard-wt-security
npm audit --package-lock-only
npm audit --package-lock-only --json > docs/security/evidence/npm-audit-package-lock-only.json
```

**Environment note:** `node_modules` was not present in the worktree at audit time. Audit used `--package-lock-only` against `package-lock.json`. No CVEs invented. Full install + re-audit remains recommended for RG DevOps CI.

**Summary counts (npm metadata):** critical=0, high=1, moderate=3, low=0, info=0 (4 vulnerability nodes; advisories nested under postcss/vitest).

| Package | Installed (lockfile) | Severity | Advisory | Affected versions (advisory) | RideGuard applicability | Fix available | Owner for upgrade | Action this task |
|---------|----------------------|----------|----------|------------------------------|-------------------------|---------------|-------------------|------------------|
| postcss (via next) | `next@15.5.25` bundles `postcss@8.4.31` | **high** (also moderate XSS advisory) | GHSA-6g55-p6wh-862q, GHSA-r28c-9q8g-f849 (high); GHSA-qx2v-qp2m-jg93, GHSA-fxqj-rqcc-2cmp | postcss `<=8.5.22` (varies by advisory) | **Not** on cloud-api/edge authorization runtime path. Affects **teacher-web Next.js** CSS/build/dev tooling path — XSS stringify + sourceMappingURL file read during CSS processing | `npm audit fix --force` proposes **next@16.3.5** (breaking) | **RG Teacher** (`apps/teacher-web`) / Architect for major bump | Findings-only — Security does not own next upgrade |
| next | 15.5.25 (direct in teacher-web) | moderate (via postcss) | parent of postcss issues | `9.3.4-canary.0`–`16.3.0-preview.10` per audit | Staff web UI; not release-commit authority | Breaking major suggested by audit | RG Teacher | Findings-only |
| vitest | 3.2.7 (apps/rcc) | moderate | GHSA-82fw-gwwq-j7x9 | `>=2.1.0 <4.1.11` | **Dev/test only** (RCC unit tests). Not production runtime dismissal path | Force to vitest@5.0.1 (breaking) or patch ≥4.1.11 line when compatible | **RG RCC** | Findings-only |
| @vitest/mocker | 3.2.7 | moderate | GHSA-82fw-gwwq-j7x9 | `2.1.0`–`4.1.10` | Transitive of vitest; test-time path traversal via redirect mock | Same as vitest | RG RCC | Findings-only |

**Safe upgrades in Security-owned paths:** none required — Security deliverables are docs + `tests/security` fixtures using Node built-in `node:test` and existing `@rideguard/domain` (no new runtime deps added).

**Do not** run `npm audit fix --force` on this branch without owner review — it proposes breaking Next/Vitest majors.

Evidence files:

- `docs/security/evidence/npm-audit-package-lock-only.txt`
- `docs/security/evidence/npm-audit-package-lock-only.json`
