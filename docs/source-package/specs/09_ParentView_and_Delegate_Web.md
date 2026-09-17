# ParentView and delegate mobile experience

## ParentView surfaces

Provide responsive parent web access first and a React Native/Expo mobile application with feature parity for supported iOS and Android releases. The app includes onboarding, linked children, today's pickup plans, vehicles and tags, authorized drivers, delegated pickup, carpools, notifications, history, preferences, and support. Exact supported OS versions are selected during bootstrap based on current dependencies and school device needs.

## Onboarding and relationships

Use school-issued invitations or school-reviewed account linking. Verify authentication channel but do not grant student access from a matching surname, email domain, address, or phone alone. Show pending school approval where needed. Support guardians with different permissions, separated households, multiple schools, and restricted visibility. Account recovery must not bypass relationship approval.

## Daily plan and status

For each child show school date/timezone, pickup method, requested change status, and school cutoffs. Parent requests outside a cutoff go to school review rather than silently changing the active dismissal workflow. Show broad arrival/pickup status only for the parent's authorized children. Do not expose the schoolwide queue, other families' vehicles, or precise student movements unnecessarily.

Vehicle enrollment collects the minimum required plate/jurisdiction and description, then school-reviewed association or tag issuance. Lost tags can be deactivated and replaced with history. Parent self-reported arrival is a request or supporting signal; it is not a trusted sensor observation or authorization proof.

## Delegation screens

Create request, choose child/date/window, identify delegate, review policy, submit, track approval, resend within limits, revoke, and view final outcome. The app explains whether an SMS was queued, delivered, or failed; delivery is not acceptance or identity verification. Show revocation pending separately from confirmed, especially during connectivity loss.

For several children, display separate grants and eligibility. A shared delegate invitation may group them, but one failed child's permission cannot be hidden by an overall success badge. Revocation after a committed release shows the committed state and alerts the school rather than falsely claiming pickup was prevented.

## Carpool and sibling experience

Propose a carpool with driver, participating students, recurring schedule, start/end dates, and required approvals. Each guardian approves their own student; school approval completes activation. Show pending approvals without disclosing another household's private details. Parents can request cancellation or revocation according to policy. Sibling linking uses authoritative relationships; one child's access never implies another child's access.

## Native application requirements

Use secure OS storage for tokens, short sessions appropriate to risk, deep-link validation, push permission handling, and privacy-aware notification content. Test token refresh, sign-out, reinstall, device change, revoked access, poor network, and background/foreground transitions. Never put student details or access tokens into crash analytics. Native builds require signing identities and app-store accounts supplied through secure release processes.

## Delegate mobile web

No app installation or general student account is required. An expiring SMS link opens a minimal page with school identity, permitted pickup date/window, verification instructions, and a renewable QR while eligible. Minimize displayed student information until the delegate passes the approved access step. Do not include third-party advertising or analytics scripts on token-bearing pages.

Show expired, revoked, consumed, wrong-window, unavailable, and already-in-progress states. Do not cache active QR pages through a service worker. Prevent accidental token leakage through referers and logs. If the delegate has no smartphone or connectivity, show contact instructions; school staff follows an approved manual exception, not a fabricated digital verification.

## Acceptance

Validate two households with different permissions, a parent switching schools, overlapping carpool requests, lost tag, failed SMS, forwarded QR, screenshot after expiry, two devices scanning the same grant, revocation racing release, expired deep link, notification duplicate, and uninstall/reinstall. Public delegate endpoints must not reveal whether arbitrary student IDs exist.
