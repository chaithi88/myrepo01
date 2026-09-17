# TeacherView application in two operating modes

## Application and role model

TeacherView is one product with Standard Mode and Enhanced Security Mode determined by the server-pinned session. Classroom Teacher and Pickup Staff are role workspaces within that product. A person assigned both roles may switch workspace with a clear label, but cannot switch the school's security mode. Start with web/PWA on staff tablets and desktops; build native parity against the same contracts when required.

## Screens

Sign-in and school selection; assigned classes and daily roster; active dismissal board; student detail; staging requests; ready/held status; pickup staff handoff list; Enhanced verification and QR scanner; exceptions; remaining students; connectivity and session status; profile and accessibility preferences. Show only the teacher's assigned students unless a broader role is explicitly granted.

Classroom cards contain permitted name/photo, grade/class, pickup method, staging status, request age, sibling coordination indicator, and concise hold reason. Avoid showing unrelated family phone numbers, vehicle ownership data, or sensitive restriction narratives.

## Standard Mode process

1. Teacher signs in and checks class roster and pickup methods.
2. A staging request arrives after vehicle association and batch planning. The board highlights the affected student with a readable visual cue; sound is optional and school controlled.
3. Teacher acknowledges the request, prepares the student, and marks ready or held with a reason. Acknowledgement and physical readiness are separate actions.
4. Pickup staff sees the ready student against the active visit and batch, confirms the actual handoff under school procedure, and commits the action. Classroom teacher sees the result without being given unnecessary pickup authority.
5. The remaining-student list updates from committed records. Bus and walker dismissals use their approved method-specific confirmation.

No mandatory driver-verification task appears in Standard. Existing student release holds still block a handoff. Teacher readiness never automatically means student collected.

## Enhanced Security process

The classroom workflow remains familiar. Each affected student also carries pending, verified, expired, revoked, or blocked authorization state from the backend. Classroom staff see the actionable consequence; only authorized pickup verifiers see identity details and verification controls.

Pickup staff opens the active visit, confirms the intended driver, scans a delegation QR if present, and records the school-approved verification evidence. The screen clearly distinguishes QR validated, driver verified, release commit pending, and physical handoff completed. Recheck authorization at commit; a green badge from a previous scan is not durable permission.

If a driver changes or the visit changes, verification becomes invalid. A revoked or expired delegation disables release and creates an exception. Failed scanner access provides an operator-assisted route that still calls the same validation API; typing a name or token cannot bypass eligibility checks.

## Interaction safeguards

Use large action buttons, explicit student identity context, and a short confirmation step for actual handoff. Avoid bulk mark-collected operations. Batch readiness can summarize many students, but release decisions stay individual. Undo cannot erase a handoff: request an audited correction with responsible staff and explanation.

Never queue release commands for automatic background execution while offline. Display pending only until the server outcome is known, and recover unknown outcomes using the original request ID. Hide or clear student photos on sign-out and kiosk timeout. Device loss revokes sessions.

## Indoor displays

Displays use a dedicated read-only account scoped to location/class and allowed fields. Show called students, safe staging instructions, and connection freshness; avoid full-school public photo grids. Schedule screen clearing after dismissal, authenticate reconnect, and disable arbitrary navigation where kiosk management supports it. A display can acknowledge delivery at the transport level but cannot acknowledge that a teacher physically prepared a student.

## Acceptance

Run the same student through both modes, an unassigned classroom, held student, sibling waiting in another room, invalid QR, mid-flow revocation, lost connection after click, expired staff session, camera denial, and bus/walker transition. The same backend guard must reject a direct API call even if a tester manipulates the visible button state.
