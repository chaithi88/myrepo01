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

## P2-100 — historical questions (2026-10-25 2:26 PM CT; superseded where addressed by t461u below)

| ID | Question | Blocks |
|---|---|---|
| C1 | Should Standard mode add a server-side per-person restriction check (today staff-reliant, dismissalService.ts:496)? | Standard restriction hardening |
| AUD-R / Q-C | Write audit rows for refused reserve/commit/handoff (proposal §8)? | Refusal audit trail; QA skips Q-C steps |
| OPEN-RETAIN-HELD | May pickup staff retain held students? | Related QA steps skipped |
| RF-5 / OPEN-A + R-3 / OPEN-2 | What happens to delegations created by a since-restricted creator? | By-id delegation read/revoke behavior |
| Edge parity 0012/0015/0016 | Apply parity migrations to the edge DB (unused by demo)? | Nothing in current target; deferred |
| Bus/walker dismissal | Build bus/walker dismissal flows (RG-016 PRD-009.1, T41 not met)? | RG-016 closure |
| Visit-exited / batch-close / absent routes | Add product routes so a valid session close is reachable end-to-end? | RG-016 achievability |

**UNAPPROVED:** P2-076-Q1, Q2, Q4, custody policy (D08), QR bypass, delegate-without-QR. Q3 is decided by t461u below.

## P2-109 — historical questions (2026-10-30 2:00 PM CT; superseded by t461u below)

Historical snapshot: these 13 items were unanswered on Fri 2026-10-30 2:00 PM CT. They are now decided below by t461u; historical recommendations are not independent approvals.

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
- **OPEN-RETAIN-HELD** (P2-100 list) is not one of items 1–13; item 10 now governs preservation of existing approved permissions, not a permission expansion. Identify conflicts before changing behavior.
- **UNAPPROVED:** P2-076-Q1, Q2, Q4, custody policy (D08), QR bypass, delegate-without-QR. Q3 is decided by t461u below.

## P2-119 — decisions recorded 2026-11-07 2:45 PM CT

Authority: Chandra message **t461u**; [unchanged decision record](decisions/2026-11-07-batch-1-17.md). Applies to local synthetic build only. Each disposition below is decided, not necessarily implemented or verified.

1. Q3 second party on bound visit: REFUSE with conflict (409). No silent overwrite. Takeover only via item 16.
2. C1 Standard per-person checks: APPROVED = check recorded pickup party's current eligibility, per-child authorization, restrictions, holds. NOT mandatory driver-ID verification, NOT QR in Standard. If C1 implies mandatory identity verification -> bring back a proposal first.
3. AUD-R: preserving audit history APPROVED. NO retention/auto-deletion until a proposal (duration, access rules, delete/archive behavior, scope) is approved. Do NOT purge existing audit records.
4. RF-5: keep affected passes unusable, no auto-void of history. Server-side rejection at every use point. Document exactly which passes; verify no replay/alternate route can make them usable.
5. PF-2 Enhanced prerequisites: valid recorded pickup-person identity + applicable authorized-driver record. Guardian pickup -> bound to guardian. Delegated pickup -> bound to actual delegate + valid delegation. Guardian need NOT be present for legit delegate pickup; never use guardian identity as delegate identity. If "walk-up guardian ID" means something else -> clarify contract first.
6. Standard confirm split: NO new split. Preserve existing approved Standard confirm workflow incl. hold checks and distinct record of physical handoff.
7. parentStatus label: DEFER to later contract change. Keep current meanings consistent; document known ambiguity.
8. Edge parity 0012/0015/0016: DEFER. Record applicability/current state; don't apply just to match numbers.
9. RG-016 remaining scope: PROPOSAL ONLY for bus/walker dismissal, absent disposition, visit exit, batch closure, indoor displays — permissions, workflow rules, acceptance criteria, dependencies, estimates. No implementation of unresolved policy. RG-016 stays OPEN.
10. rcc_operator Hold/Retain: keep existing approved behavior; document exact server-enforced permissions; do not broaden. Retain requires reason + responsible staff + safe disposition. Neither Hold nor Retain = collected. Flag any conflict with earlier approvals before changing behavior.
11. Reopen reasons: existing RCC list + "Other"; "Other" requires meaningful explanation. Audit actor/time/reason; preserve original closure report; no command replay; don't change completed handoffs.
12. NF-14 driver person ID: fix APPROVED. Replace placeholders with validated pickup-person identity bound to visit + verification. Never trust arbitrary client IDs. Security must verify before NF-14 closes.
13. Demo token cleanup: APPROVED after verified backup + REVIEWED dry-run output. Only intended token fields/records; preserve history and unrelated data; verify claim/invitation workflows after. Protect the backup (contains old plaintext tokens).
14. Q5 invitation acceptance: guardian acceptance required before school-admin approval; 409 if missing. Atomic transitions; denial/revocation/concurrent changes cannot be overridden.
15. Sessions & release accounting:
  - At most one active dismissal session per school + school-local date; competing start refused atomically.
  - This slice: use audited reopen of the existing dated session, not a replacement session.
  - APPROVED: return committed-but-not-handed-over student to class with recorded reason + named responsible staff. Before another pickup attempt: safely invalidate outstanding release permission; require fresh authorization checks. Never reset/erase an actual physical handoff.
  - Actual releases in closed sessions still count. Absent and dismissed-another-way do NOT count as vehicle pickup releases but remain explicit dispositions and must NOT leave the student available for car pickup.
  - Document authorization commit vs physical handoff. Test recovery and concurrent attempts without weakening duplicate-release protection.
16. Stuck guardian arrival / O2 takeover: APPROVED explicit audited guardian takeover only after delegate's pass and any outstanding reservation/release permission can no longer complete pickup; verify no physical handoff occurred; atomic; revalidate guardian eligibility; fresh guardian authorization. No silent overwrite, auto takeover, or revival of delegate's old permission.
17. Old working copies: cleanup of merged, idle worktrees APPROVED after confirming no uncommitted/untracked work, unique commits, needed evidence, DBs, backups, or files used by running services. Preserve serving demo and active tasks. Use `git worktree remove`; report what was removed.

**UNAPPROVED:** P2-076-Q1, Q2, Q4, custody policy, QR bypass, delegate-without-QR. Items 7 and 8 are **DEFERRED**, not implementation authority. AUD-R approves preservation only: retention/deletion policy requires a proposal and approval; no purge. Item 9 authorizes a proposal only; RG-016 remains open. C1 adds no mandatory Standard ID/QR.

Batch remaining clarification questions from items 2, 3, 5; continue unaffected work. Independent QA and Security must verify the integrated result before demo refresh with backup/data preservation. No real data, real messaging, public deployment, live hardware or G1 expansion. See tasks.csv for owners and ETAs; no approval is requested again.

## Pending clarifications (Chandra batch, 2026-11-07)

- Q-RF5-A (by-id read/revoke after restriction) and Q-RF5-B (idempotency replay after ineligibility): contracted fail-closed (ADR-013), OPEN pending Chandra.
- Q-RF5-C/D/E: Coordinator working rulings 2026-11-07 (reading of decisions 4, 15, 16), shown to Chandra; not new policy.
- PF-2 guardian-on-foot authorized_driver requirement (item 5): OPEN pending Chandra.
- P2-121a (Q-BW1–3, Q-AB1–2, Q-VX1, Q-ID1–2) and P2-122a (Q-R1–6): proposal questions, OPEN.
- Item 10 doc conflict (P2-120a): server roles.ts grants rcc_operator Hold/Retain; ROLE_PERMISSIONS/access matrix understate it. Documented only; behavior unchanged.

### Added 2026-11-07 ~5:15 PM CT (not yet sent to Chandra)
- Q-RTC1 (P2-120d ruling 2): after return-to-class, may a *different* new delegate be bound while the earlier visit_party row remains? Today: 409 VISIT_PARTY_CONFLICT (Q3), no clear-party route. Supported now: same party re-authorizes, or O2 guardian takeover. Recommended: keep refusing for now (consistent with Q3); a different delegate goes via guardian takeover first. Blocks: nothing in this wave.
- NEW-STRAND-HOLD (Security P2-125s interim, Medium): committed-then-held student cannot return-to-class (409 INVALID_TRANSITION); Retain still works. Awaiting Security confirmation whether Retain fully recovers before raising.
- Coordinator reading (not a Chandra question): clock-driven lazy expiry writes on a refused request are permitted bookkeeping per P2-120d ruling 1 (no revival, history kept).
- Q-VH1 (P2-120e, 2026-11-12): may a driver verification be recorded after physical handoff while the live commit remains (currently accepted, observation only; no release effect)? Recommended: refuse after handed_over (verification has no purpose then). Blocks: nothing in this wave.
- Coordinator note: P2-125s2 triage of client-supplied authorization_revision (pre-existing) assigned to Security.
- NEW-STRAND-HOLD (Security P2-125s FINAL, Medium availability; 2026-11-12): a committed-then-held student cannot return-to-class (409 INVALID_TRANSITION), and Retain does NOT recover them (moves to dismissed_other_method; a fresh release then gets 409 STUDENT_UNAVAILABLE). Question: how should staff recover such a student? Recommended: allow return-to-class from Hold after a commit, with reason + named staff, invalidating the commit and requiring fresh checks (same rules as item 15). Blocks: recovery of that case only; fails closed (student stays held) meanwhile.

### Added 2026-11-12 ~7:00 PM CT (P2-120f, Architect, merged ecca0663; not yet sent to Chandra)
- Cross-reference (Coordinator reading above): as built, lazy delegation expiry changes state/version and writes NO audit_event (P2-120d/P2-120e corrected). P2-120f designs a `delegation.expired` event (actor `system-lazy-expire`); not built yet (P2-123j).
- Q-C (Chandra): should refused requests, and a revoke answered 200 already_committed, also write audit rows? Contract default: no audit rows for refusals. Blocks: nothing in this wave.
- Q-AUD-READ (Chandra): GET /audit-events shows the free-text revoke reason to exception_operator and rcc_operator as well as school_admin. Restrict to school_admin? Default: route unchanged (no role change). Blocks: nothing.
- Q-INV-AUDIT (Chandra/proposal): guardianService writes no audit rows for any invitation state change; only invitation expiry is designed. Extend to all invitation transitions? Blocks: nothing.
- Security review pending (not a Chandra question): P2-120f makes authorization_revision optional on driver verification (omitted = no comparison, grant value stored) and changes a missing revision from 400 INVALID_VERIFICATION to accepted / non-integer 422 VALIDATION. Backend does not build AR-1/2/3 until Security rules.

### Added 2026-11-23 ~9:00 PM CT (P2-125s5 Security recheck, merged 8183ea51)
- NF-28 (Low, privacy — Architect + Chandra): `verificationService.ts:107-121` stores driver-verification `evidenceReference` verbatim in `audit_event.reason` and echoes it back with no format, length, or custody-text check. Options: (a) enforce an opaque reference format (422 otherwise), or (b) apply standard text checks and store only a fixed marker in audit. Blocks: nothing for local synthetic demo (synthetic data only; no real personal details in `evidenceReference`).
- Note on C9 naming collision: handoffs used "C9" for two separate Chandra decisions — (1) `Q-AUD-READ` (free-text revoke reason visibility on `GET /v1/audit-events` for `rcc_operator`/`exception_operator` vs `school_admin`) and (2) whether `authorizationRevision` on driver verification should remain optional (current contract) or be required. Both remain OPEN for Chandra.
- Security P2-125s5 conditional GO issued for local synthetic demo refresh to `a6827d11 + 0019` (equivalently `09f76c63 + 0019` / `8183ea51 + 0019`, identical product code). Production remains NO-GO.
