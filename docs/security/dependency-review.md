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


---

## W1-024 independent re-check (RG Security) — 2026-09-17 CT

**Reviewed:** `task/W1-024-vitest-upgrade` @ `ff1b56f678a0ad55076973d684603f8dd22bc278` (impl `9de503605641c335eb4dbfb92bad037b54402bc6`) in `/workspace/rideguard-wt-rcc`.

```bash
cd /workspace/rideguard-wt-rcc
npm audit --package-lock-only
npm audit --package-lock-only --json
```

| Check | Result |
|-------|--------|
| Lockfile `vitest` | **4.1.11** |
| Lockfile `@vitest/mocker` | **4.1.11** |
| `apps/rcc` package.json | `vitest: ^4.1.11` |
| GHSA-82fw-gwwq-j7x9 on vitest nodes | **cleared** (packages absent from audit vulnerabilities) |
| Remaining audit | **1 high** (postcss), **1 moderate** (next via postcss) — teacher-web; **out of W1-024 scope** (SEC-006 / RG Teacher) |
| Metadata | critical=0, high=1, moderate=1, total=2 |

**SEC-007:** closed with remediation evidence. No Security-owned package upgrades in this re-check. Did not downgrade any remaining high (postcss advisory remains high; applicability still teacher-web build path).

Evidence: `docs/security/evidence/w1-024-recheck/npm-audit-package-lock-only.{txt,json}`, `evidence/test-runs/2026-09-17-w1-024-security-recheck/`.


---

## W1-025 independent re-check (RG Security) — 2026-09-17 CT

**Reviewed:** `task/W1-025-teacher-sec006-postcss` @ `b86b0c4865d0d334fab26df1e04d1ef45ca8a005` (impl `d3459dc17b497a4c6e63ff6c7d6ff5c7b0515045`) in `/workspace/rideguard-wt-teacher3`.

```bash
cd /workspace/rideguard-wt-teacher3
npm audit --package-lock-only
npm audit --package-lock-only --json
```

| Check | Result |
|-------|--------|
| Lockfile `next` | **16.3.5** |
| Nested `next/node_modules/postcss` | **8.5.23** |
| Top-level `postcss` | 8.5.28 |
| GHSA-6g55-p6wh-862q / related postcss advisories | **cleared** (`npm audit` 0 vulnerabilities) |
| Metadata | critical=0, high=0, moderate=0, low=0, total=0 |

**SEC-006:** closed with remediation evidence. Historical advisory severity language retained; finding closed on evidence (not severity downgrade). No G1/live claim.

Evidence: `docs/security/evidence/w1-025-recheck/npm-audit-package-lock-only.{txt,json}`, `evidence/test-runs/2026-09-17-w1-025-security-recheck/`.
