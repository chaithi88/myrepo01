# Product diff: b1fca214 vs c2cc4f8e

c2cc4f8e — Merge P2-126e (2026-11-20 03:11:37 -0600)
b1fca214 — Merge P2-127t (2026-11-20 03:24:19 -0600); local main at task start

The Coordinator summary “P2-127t + P2-123h merged” is the journey-relevant tip, but
c2cc4f8e..b1fca214 also contains P2-123j (Backend AU audit), P2-125s3 / P2-120f
(Security), and their evidence. 740 paths changed overall, most of them Security
evidence under evidence/test-runs/2026-11-12-p2-125s3-*.

## Product source (runtime)

Teacher (P2-127t — J2B.06 panel fix):
- apps/teacher-web/src/components/EnhancedVerifierPanel.tsx
- apps/teacher-web/src/lib/api.ts
- apps/teacher-web/src/lib/driverVerification.ts (new)
- apps/teacher-web/src/lib/enhanced-verification.ts
- apps/teacher-web/package.json (test script lists driver-verification-p2127t)

Backend (P2-123j — AU-1/AU-2 audit coverage, not the J2B.06 fix):
- services/cloud-api/src/services/authorizationProtocolService.ts
- services/cloud-api/src/services/claimPresentationService.ts
- services/cloud-api/src/services/delegationService.ts
- services/cloud-api/src/services/guardianService.ts
- services/cloud-api/src/util/auditEvent.ts

No new migrations in this range. packages/ and infra/ src are unchanged.

## Accompanying tests (not oracles we changed)

- apps/teacher-web/test/driver-verification-p2127t.test.ts (new)
- apps/teacher-web/test/enhanced-verification.test.ts
- apps/teacher-web/test/integration-live.test.ts
- apps/teacher-web/test/seed-guard.test.ts (regex widened to `(?:#|ℹ) pass 0` for Node 24 spec reporter)
- services/cloud-api/test/audit-coverage-p2-123j.test.ts (new)
- services/cloud-api/test/invitation-decide-atomic-p2-107.test.ts
- services/cloud-api/test/invitation-expiry-p2-104.test.ts

## QA-only (P2-123h merge; not product)

- tests/acceptance/school-dates-from-seed.ts
- tests/acceptance/t01-standard-single-child.test.ts
- tests/acceptance/priority-failures.test.ts
- tests/acceptance/p2-045/disassociation-bypass.test.ts
- tests/security/ab-pd-12-csrf-delegation.test.ts
- evidence/handoffs/TASK-P2-123h-qa.md and evidence/test-runs/2026-11-20-P2-123h/

P2-126f does not edit product or journey oracles. Journey harness on this QA
tree is the b1fca214 tree (includes P2-126e Avery fixture alignment already
present on c2cc4f8e). run-p2091.sh copies that harness onto each product SHA.
