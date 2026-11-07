# Open decisions

From specs/16 plus local bootstrap findings. Bots may use documented simulation defaults; they may **not** turn assumptions into production policy or purchase services.

| ID | Topic | Status | Owner | Blocking? | Notes / proposed default |
|----|-------|--------|-------|-----------|--------------------------|
| D01 | Grok Bot account capabilities and budget | unresolved | Chandra | no for M0 code | Coordinator creates specialists when platform allows; else manual profiles |
| **D02** | **Repository / cloud owner and region** | **unresolved** | Chandra | **remote publish blocked** | Local git only — **no origin/remote**. Do not create GitHub repo under assumed account |
| D03 | Authoritative logo / parent-company legal identity | **accepted** | Chandra | SVG optional | Theme + official raster logo on main (`packages/ui/assets/rideguard-kit-logo.png`, commit `c51c332`); Safelane / RideGuard Kit Master Reference v4.0 |
| D04 | Target school and staff roles for pilot | unresolved | Chandra / school | pilot | Synthetic 2-school fixture for now |
| D05 | Device models/protocols and controls engineer | unresolved | Hardware owner | M4 hardware | Simulated adapters only |
| D06 | School-approved release/driver-verification policy | unresolved | School admin | live Enhanced | Specs/05 proposed defaults for simulation |
| D07 | Offline/manual policy and freshness bounds | unresolved | School + Security | live degraded | Enhanced release requires online authority |
| D08 | Guardian/carpool approval rules and custody authority | unresolved | School / legal | M3 carpools | Model in schema; policy later |
| D09 | SMS / identity / SIS providers and access | unresolved | Integrations | M4 | Sandbox notification mode |
| D10 | Retention and privacy agreements | unresolved | Privacy/legal | production | No FERPA/COPPA certification claimed |
| D11 | School network / DNS / certificates | unresolved | School IT | field | Document trust plan; never suppress cert errors |
| D12 | Native distribution requirements | unresolved | Product | native apps | PWA/staff web first (proposed) |
| D13 | Pilot enrollment and performance envelope | unresolved | Product | pilot metrics | Sizing inputs in specs/01 are assumptions |
| D14 | Support and incident owners | unresolved | Release | production | Process in specs/12 |
| D15 | Live commissioning and release approvers | unresolved | Chandra + senior eng + controls | G4/G5 | Bots cannot self-approve live release |
| **D16** | **Parent-web stack (Next.js)** | **accepted** | RG Architect; Chandra | no | **ADR-010**; was briefly labeled D08 (stack section); custody remains D08 |
| **L01** | Local Docker / PostgreSQL availability | **mitigated on box (TCP)** | RG DevOps | no for local TCP/`FOR UPDATE` | **TCP Postgres 18.4** via `embedded-postgres` under `infra/tcp-postgres` (P2-022, verified 2026-09-25 CT): listen `127.0.0.1:5432`, migrate + multi-connection `FOR UPDATE` **PASSED**. PGlite remains separate in-process path (`infra/pglite`). Docker/`psql`/apt still unavailable; compose stays secondary. GHA `postgres-integration` still useful when origin exists (D02). See ACCESS_INVENTORY + TASK-P2-022 |
| **L02** | Package manager (npm vs pnpm) | **accepted local** | RG Architect | no | npm workspaces for M0 (ADR-002) |
| L03 | NestJS / Next.js exact majors | proposed | RG Architect | before M1 UI | Verify against official docs at install time; lockfile pins |
| L04 | Realtime transport (WS vs SSE) | proposed | RG Architect | M1 RCC | ADR-005 |

## Escalation

Record decisions with `docs/source-package/templates/DECISION.md`. Product-established rules (PRD-001–010) are **not** open for reinterpretation.

## D16 — Parent-web stack (Next.js)

| Field | Value |
|-------|-------|
| Status | **accepted** — see **ADR-010** (Chandra confirmed 2026-09-17 CT) |
| Context | Specs/02 propose Next.js for staff/web; RCC M1 used Vite+React. Teacher-web is Next 16. Parent-web scaffold empty. |
| Decision | **Freeze parent-web on Next.js** to match Teacher-web + specs/02. Reuse `@rideguard/ui`. |
| Constraint | Reuse `@rideguard/ui` brand; consume existing Fastify cloud-api — do not fork NestJS parent backend. Synthetic Bearer for local demo (SEC-003; signed-synthetic after P2-018). |
| Owner | RG Architect; Chandra (accepted) |
| Evidence | `docs/architecture/DECISIONS.md` ADR-010; TASK-P2-000; Chandra confirmation 2026-09-17 |
| ID history | **D08 previously also labeled this stack decision** (section title collided with table row D08 Guardian/carpool custody). History preserved; **accepted stack decision ID is now D16**; **custody authority remains D08** (unresolved, M3). |

## P2-100 — decisions awaiting Chandra (as of 2026-10-25 2:26 PM CT)

| ID | Question | Blocks |
|---|---|---|
| C1 | Should Standard mode add a server-side per-person restriction check (today staff-reliant, dismissalService.ts:496)? | Standard restriction hardening |
| AUD-R / Q-C | Write audit rows for refused reserve/commit/handoff (proposal §8)? | Refusal audit trail; QA skips Q-C steps |
| OPEN-RETAIN-HELD | May pickup staff retain held students? | Related QA steps skipped |
| RF-5 / OPEN-A + R-3 / OPEN-2 | What happens to delegations created by a since-restricted creator? | By-id delegation read/revoke behavior |
| Edge parity 0012/0015/0016 | Apply parity migrations to the edge DB (unused by demo)? | Nothing in current target; deferred |
| Bus/walker dismissal | Build bus/walker dismissal flows (RG-016 PRD-009.1, T41 not met)? | RG-016 closure |
| Visit-exited / batch-close / absent routes | Add product routes so a valid session close is reachable end-to-end? | RG-016 achievability |

**Deferred, not approved:** Q1–Q4, custody policy (D08), QR bypass, delegate-without-QR.

## P2-109 — decisions awaiting Chandra (as of 2026-10-30 2:00 PM CT)

All 13 items are **UNANSWERED** by Chandra as of Fri 2026-10-30 2:00 PM CT. "Rec" = team recommendation, not a decision.

| # | ID | Question | Rec |
|---|---|---|---|
| 1 | Q3 / NF-9 | Direction for QR validate when an unbound guardian row exists (replace vs refuse)? | Refuse with conflict |
| 2 | C1 | Add a server-side per-person restriction check at Standard handoff? | Yes |
| 3 | AUD-R | Write audit rows for refused reserve/commit/handoff? | Yes |
| 4 | RF-5 | Delegations by a since-restricted creator: void, or keep unusable? | Keep unusable, no void |
| 5 | Walk-up guardian ID + authorized_driver / PF-2 | Keep both walk-up guardian ID and authorized_driver paths? | Keep both |
| 6 | Standard confirm split | Split the Standard confirm step? | No |
| 7 | parentStatus label | Change the parentStatus label? | Later contract change |
| 8 | Edge parity 0012/0015/0016 | Apply parity migrations to the edge DB (unused by demo)? | Defer |
| 9 | RG-016 scope | Bus/walker dismissal (PRD-009.1/T41) and absent / visit-exit / close-batch routes? | Propose for next wave |
| 10 | rcc_operator Hold/Retain | Keep rcc_operator Hold/Retain as built? | Keep as built; document in the matrix |
| 11 | Reopen reasons | Reopen reason list? | RCC list plus free-text "Other" |
| 12 | NF-14 | Verified driver must equal the committed party or a linked authorized driver, with a guardian revision check? | Yes |
| 13 | Token cleanup | Run the P2-105/P2-105b token-cleanup script on the demo DB after a backup? | Yes; otherwise dry-run only |

- **NF-16 severity:** Security rated it **Medium**; Chandra may raise it.
- **NF-13 severity:** formal rating Medium; P2-106s's table proposed Low — not adopted without a Chandra/Coordinator call.
- **OPEN-RETAIN-HELD** (P2-100 list) is not one of items 1–13; item 10 may supersede it — confirm.
- **Deferred, not approved:** Q1–Q4, custody policy (D08), QR bypass, delegate-without-QR.


## P2-120a — Chandra batch 1–17 answers recorded (2026-11-07)

Source: `/workspace/rideguard-coord/CHANDRA_DECISIONS_2026-11-07.md` (Coordinator). Cite as Chandra decision N, 2026-11-07, as recorded by Coordinator. ADR-013 + contracts in TASK-P2-120a.

Answered for contract work: 1 (Q3 refuse), 2 (C1), 4 (RF-5), 5 (PF-2), 6 (no Standard split), 10 (rcc Hold/Retain as built), 11 (reopen reasons), 12 (NF-14), 14 (Q5), 15 (sessions), 16 (O2). Proposal tracks: 3 (AUD-R → P2-122a), 9 (RG-016 → P2-121a). Deferred: 7, 8. Ops: 13, 17.

Still UNAPPROVED: Q1, Q2, Q4, custody policy, QR bypass, delegate-without-QR.
Pending Chandra (RF-5): Q-RF5-A (by-id read/revoke), Q-RF5-B (idempotency replay after ineligibility). Coordinator working rulings 2026-11-07: Q-RF5-C/D/E.
