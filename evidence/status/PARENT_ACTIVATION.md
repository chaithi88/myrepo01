# ParentView activation — verified starting state

Date: 2026-09-17 CT · tip: see `git rev-parse HEAD` · D02 local

## What exists
- `apps/parent-web`: scaffold only (`package.json` scripts echo; README scaffold). **Not runnable UI.**
- `apps/delegate-web`: scaffold only.
- `apps/parent-mobile`: README only (no package.json scripts beyond absent).
- Design: `docs/design/screens/parentview-today.md`, `delegate-qr.md` integrated (W1-005/013).
- Brand: `@rideguard/ui` Kit tokens + official logo raster.
- Backend: M1 dismissal/visit/batch/SSE/role-gates; **no** guardian relationship/Today APIs; **RG-011 / SEC-002 open** (QR consume protocol unimplemented).
- Auth: synthetic Bearer `app_user.id` (SEC-003) — local demo only.
- Modes: Standard/Enhanced only; no pickup-bay (product boundary).

## Agents
| Agent | Role | Status |
|-------|------|--------|
| RG Parent | parent-web/mobile/delegate-web | **created** — P2-001 assigned |
| RG Architect | contracts/ADRs | **created** — P2-000 assigned |
| RG Backend | guardian APIs + RG-011 | P2-002 assigned; P2-004 queued |
| RG Design | Parent screen matrices | P2-003 queued |
| RG Teacher | Enhanced verifier | P2-006 queued (after P2-004) |
| RG Security | Parent threat + ongoing SEC-001 recheck | P2-007 queued (after P2-000); do not disrupt SEC-001 |
| RG QA | Parent acceptance | P2-008 queued |

## Conflicts / gaps recorded (not silently changed)
1. Specs propose Next.js for parent-web; RCC used Vite — **D08 open** for Architect.
2. Specs propose NestJS; cloud-api is Fastify — existing accepted local pattern; Parent must use cloud-api, not a new backend.
3. Specs propose OIDC; workspace uses synthetic Bearer — Parent reuses current local auth labeled synthetic until OIDC (SEC-003).
4. Enhanced E2E (delegate QR → Teacher scan → single consume) **blocked** on RG-011/SEC-002; first demo = linking + Today + plan view with labeled mocks if needed.

## First runnable demo target (web)
Guardian synthetic sign-in → see only authorized children on Today → (later) create delegation when P2-004 ready.
