# RideGuard Control Center specification

## Information architecture

RCC is a responsive desktop/tablet application with Live, Exceptions, and Admin workspaces. The persistent header shows school, dated session, pinned mode, local/cloud connectivity, critical health, and operator identity. Mode must remain visible without color alone. Protect school switching from accidental commands against the wrong session.

Live contains lane queues, batch cards, student staging progress, physical pickup status, signal observed state, and remaining students. Support a compact operational layout at 1280 px and tablet landscape with large touch controls. Avoid decorative charts in the active dismissal workspace.

## Live actions

Open session, pause intake, inspect arrival, resolve association, assign visit to batch, lock batch, request staging, view teacher acknowledgements, mark loading, inspect individual student status, request exit authorization, and close session. Each action shows prerequisites, expected result, and a pending/committed/failed state. Disabled controls explain the missing prerequisite. High-impact actions display the target batch or student prominently.

Queue cards show permitted family identifier, vehicle description, lane, arrival time, student counts, association confidence, and exceptions. Enhanced adds driver verification status and delegation status. Do not call a recognized vehicle an authorized driver. Reordering is audited with a reason and must reconcile physical order.

Batch cards show immutable locked membership, planned and completed handoffs, retained students, holds, movement eligibility, and last observed signal feedback. An exit action calls the edge command API; the UI never writes a signal state directly. Show requested state separately from observed state.

## Exceptions workspace

Filter by severity, lane, age, owner, and type. A case shows relevant evidence, current policy, prior actions, allowed resolutions, and any required secondary reviewer. Mask sensitive restriction details from staff who only need to know that release is blocked. Link to a named responsible operator rather than showing a generic error indefinitely.

Resolution examples: correct a misread plate using approved evidence; disassociate a false observation; retain a missing student with staff ownership; reschedule a pickup method; reject invalid delegation; reconcile a duplicate visit. Every resolution requires actor, timestamp, reason, and before/after state. Resolution cannot create guardian authority merely because the operator clicked accept.

## Admin workspace

Manage school timezone and calendars, modes for future sessions, roles, class assignments, pickup policies, batch capacities, device/zone mappings, vehicle/tag enrollment, authorized relationships, integration jobs, message templates, retention configuration, audit exports, and edge software versions. Show configuration preview and activation time. Restrict live-session policy changes and prevent unaudited edits to custody restrictions.

## UX and accessibility acceptance

Provide loading, empty, forbidden, stale, retryable-error, conflict, and unavailable states for every major screen. Keyboard users can perform essential actions; focus returns to the initiating control after a dialog. Live updates do not steal focus. Touch controls have comfortable targets. Use text and icons alongside status colors and check contrast. Do not place student names in browser titles, public analytics, or unauthenticated notifications.

Test two operators changing the same visit, a stale tablet trying to release, school switching during a request, session pause during staging, and physical feedback disagreeing with the requested signal. Refreshing the page must reconstruct committed state rather than repeat a mutation.
