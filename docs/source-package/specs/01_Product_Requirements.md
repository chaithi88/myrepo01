# Product requirements and scope

## Product purpose

RideGuard coordinates K–8 dismissal from vehicle arrival through student staging, supervised pickup confirmation, and controlled vehicle movement. The unified Kit includes hardware, software, and services. Software must make staff decisions clear, reduce outdoor coordination work, and preserve a complete operational record. It must not claim that all outdoor supervision is eliminated.

## Established product rules

- PRD-001: Exactly two operating modes: Standard Mode and Enhanced Security Mode. No third High Security mode.
- PRD-002: Standard covers vehicle identification and family association, queueing, indoor staging, batch control, signal management, and pickup completion. Mandatory driver identity verification is not added to Standard.
- PRD-003: Enhanced Security adds driver authorization and verification, including temporary delegated pickup validation by one-time QR.
- PRD-004: No pickup-bay assignment in interfaces, schema, workflows, marketing, or patents. Lane and batch membership are allowed; individual bay allocation is not.
- PRD-005: RFID, LPR, and loop sensors are integrated through adapters. Edge software supports the local dismissal workflow; cloud services provide management and asynchronous analytics.
- PRD-006: RCC has Live, Exception, and Admin workspaces. TeacherView supports classroom and pickup staff permissions. ParentView supports family tasks. Indoor displays show scoped staging information.
- PRD-007: Delegates receive an SMS link to a one-time QR without installing an app. Authorization is scoped to student, school, date, pickup window, and delegate. It expires or is consumed on successful pickup; short-lived rotating presentations are preferred.
- PRD-008: Carpool eligibility requires approval from each affected student's authorized guardian, school approval, and independent evaluation for every student. Revocation must affect subsequent release decisions.
- PRD-009: Car pickup, bus, and walker dismissal are supported. RCC must identify who remains. Bus and walker flows do not borrow vehicle identification as release evidence.
- PRD-010: Offline behavior is bounded. Do not replay queued release commands or stale signal commands after reconnection. Revalidate authority and state before any new commit.

## Proposed implementation decisions

TeacherView uses a single application with server-provided operating mode and role-specific workspaces. The two modes are Standard and Enhanced Security; classroom versus pickup staff is a permission distinction, not additional operating modes. Start with responsive web/PWA staff applications. Provide native ParentView and TeacherView builds later using shared domain contracts if validated pilot needs justify them.

Mode is pinned to a dismissal session. A school administrator may configure the next session's mode. Changing a live session requires pausing it, reconciling active visits, auditing the change, and explicitly resuming; never downgrade automatically after a failure. School release policy and custody handling need school-owner approval before real use.

## User roles

District administrator manages authorized schools and policy templates. School administrator manages the local roster, staff, configuration, and sessions. RCC operator manages queues and batches. Exception operator resolves ambiguous cases. Classroom teacher stages assigned students. Pickup staff confirms actual handoff and, when authorized, records Enhanced verification. Parent or guardian manages only linked students within policy. Temporary delegate has only the scoped pickup presentation. Support has time-limited audited access; device identities cannot act as human operators.

## Success measures and constraints

Treat 20–30 minute dismissal, greater than 98 percent identification, 99.9 percent dismissal-window availability, under 90 second vehicle dwell, and 10 minute staff training as product targets requiring pilot evidence. Do not advertise them as measured outcomes. Define each denominator, timestamps, exclusions, and observation window before a trial.

Initial synthetic test capacity assumption: 2 schools, 1,000 students per school, 2 lanes, batches of up to 6 vehicles per lane, 50 simultaneous staff sessions, and 10 normalized sensor events per second per school with a 50 per second burst. These are sizing inputs to validate, not hardware promises. Make lane counts and batch limits configurable after site survey.

Proposed technical goals: local command acknowledgement p95 under 500 ms excluding external identity/provider calls; local display refresh p95 under 1 second; online critical authorization propagation p95 under 2 seconds. Averages are insufficient. Release decisions must not proceed just because a latency target expired.

## Out of initial scope

No facial recognition, autonomous student identity inference, predictive release by an LLM, custom OCR training, payment processing, custom circuit-board firmware, pickup bays, unattended physical traffic management, or integrations claimed without vendor access. Public marketing pages must label demonstrations and targets honestly.

## Acceptance

A pilot candidate must demonstrate both modes end to end with synthetic families, sibling and carpool splits, delegate expiry and revocation, ambiguous arrivals, remaining-student reconciliation, and network/device failure. Every blocking case must be visible and actionable without a silent fallback to weaker rules.
