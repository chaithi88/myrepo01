# Test strategy and release evidence

## Layers

Unit tests cover deterministic guards, permissions, QR expiry, revisions, and state transitions. Property-based tests assert invariants across generated event sequences. Contract tests cover every adapter, API client, event consumer, and provider webhook. Integration tests run real databases and durable outboxes. End-to-end tests exercise actual screens and APIs. Simulation tests inject disorder and failures. Hardware-in-the-loop and supervised field trials validate physical behavior.

Use synthetic identities and reproducible seeds. Store test version, commit SHA, configuration, environment, timestamps, observed results, and logs. A test described in a plan is not a passed test. Every result is passed, failed, blocked, or not run.

## Required invariants

INV-01: At most one handoff commit for a student in a session.

> **INV-01 amendment (P2-097s, Architect, Oct 30 2026; requested by Coordinator as integrator; annotated, original sentence above kept unchanged).**
> At most one handoff commit per student per school date, across sessions (as built P2-115b, main f5a52e12).
> Fail-closed cases that still count as "the student's release on this school date":
> - an earlier closed session still counts;
> - a session-1 commit followed by a hold still blocks other sessions (the commit is never voided).
>
> This rule holds under either answer to the open same-date-sessions question (whether two active sessions may exist on one school date). Any further reword of the session policy waits on Chandra. Contract: `packages/contracts/openapi/openapi.yaml` (P2-097s notes on handoff, confirm-physical-handoff and both commit routes); status note in `docs/architecture/ARCHITECTURE_STATUS.md`.

> **INV-01 formal reword (P2-120a, Architect, 2026-11-07; Chandra decision 15, 2026-11-07, as recorded by Coordinator; annotated history kept).**
> At most one handoff commit **per student per school date, across sessions**. At most one **active** dismissal session per (school, school-local date); competing start is refused with 409 `SESSION_DATE_ACTIVE`. Closed-session releases still count (P2-115b). `absent` and `dismissed_other_method` are not vehicle releases but block car pickup (`STUDENT_UNAVAILABLE`). Authorization commit (electronic `releaseCommitId`) is distinct from physical handoff (`confirm-physical-handoff`). c3 (TASK-P2-114a): reservations are not exclusive; the first commit consumes; others get 409 `ALREADY_CONSUMED`; validate then returns `ALREADY_CONSUMED`; another visit's handoff gets 403 `AUTHORIZATION_INVALID`.

INV-02: At most one consumption of a delegation.
INV-03: No tenant or school leakage through APIs, events, media, exports, or jobs.
INV-04: Enhanced handoff cannot succeed without current required verification and authorization.
INV-05: Standard does not introduce mandatory driver verification.
INV-06: Staging readiness never implies physical handoff.
INV-07: Exit authorization cannot bypass unresolved visit dispositions or movement interlocks.
INV-08: Duplicate or reordered events do not create duplicate visits or regress committed state.
INV-09: Old edge epochs and expired commands cannot actuate outputs.
INV-10: Reconnect does not execute queued stale handoffs or signal commands.
INV-11: Revocation and release races have one documented serialized outcome.
INV-12: UI cannot report success before a durable authoritative outcome is known.

## Minimum scenario catalog

T01 Standard single child; T02 Enhanced registered driver; T03 Enhanced delegate; T04 siblings across classes; T05 complete carpool approvals; T06 missing guardian approval; T07 revoked carpool student; T08 partial pickup with retained sibling; T09 unknown RFID; T10 RFID/LPR conflict; T11 unreadable plate; T12 duplicate tag observations; T13 vehicle returns; T14 lane change/overtake; T15 missed exit sensor; T16 stale display; T17 wrong-school QR; T18 wrong date/window; T19 expired rotating presentation; T20 screenshot reuse; T21 concurrent QR use; T22 revoke-before-commit; T23 commit-before-revoke; T24 timeout after commit; T25 edge restart during reservation; T26 WAN failure; T27 LAN failure; T28 cloud authorization unavailable; T29 staff token expiry; T30 clock drift; T31 signal feedback mismatch; T32 stale controller epoch; T33 emergency stop; T34 disk exhaustion; T35 database restore; T36 import duplicate/partial data; T37 notification accepted then timeout; T38 staff role escalation attempt; T39 parent cross-family access; T40 cross-school websocket; T41 bus/walker dismissal; T42 held student at session close; T43 live mode-change attempt; T44 device revoke; T45 native app reinstall; T46 inaccessible camera; T47 accessible keyboard-only flow; T48 staging request after student already dismissed.

Each test needs setup, action, expected state, prohibited side effects, evidence, requirement IDs, and owner. Negative cases must prove no signal command and no handoff/consumption occurred where blocked.

## Performance and recovery

Run the proposed two-school load profile and increase until failure is characterized. Report p50/p95/p99 latency, error rate, event backlog, CPU, memory, disk growth, and recovery time. Measure identification accuracy separately by lighting, tag placement, speed, and device model; software simulations cannot prove field ID rate.

Proposed recovery goals for planning: cloud control-plane RPO 15 minutes and RTO 60 minutes, subject to cost and restore drills. Local committed operational events require durable capture and a documented local backup strategy; do not call a single edge disk zero-loss storage. Release-critical cloud consumption records must be reconciled before resuming after a restore. Availability targets apply to defined school dismissal windows and need an agreed measurement method.

## Gates

G0 requirements and architecture: owner acknowledges scope and open policy decisions; schemas and invariants reviewed. G1 simulation: both modes work end to end with required negative cases and no live integrations. G2 bench: actual reader/controller adapters and feedback tested on named hardware. G3 shadow pilot: observe operations without controlling student release or traffic. G4 supervised pilot: school policy, security review, hardware commissioning, trained staff, support coverage, and rollback/manual procedures approved. G5 production: monitoring, recovery drills, multi-school isolation, native signing, integration access, and accountable release approval complete.

No severity-one defect in authorization, student release integrity, tenant isolation, or physical control is accepted as a pilot shortcut. Less critical defects need a documented owner, workaround, and due date.
