# School integrations and notification services

## Integration approach

Start with a documented CSV import/export contract and a simulator. Add OneRoster or vendor APIs only when current documentation, licensing, credentials, and school authorization are available. PowerSchool, Skyward, Infinite Campus, and Frontline are candidate integrations, not claims of existing access or universal API equivalence.

Define a connector interface for authenticate, fetch changes, map external IDs, validate, preview, commit, checkpoint, retry, and report errors. Preserve original external identifiers and source versions. Use staged imports with counts for creates, updates, conflicts, and removals. Require review for large changes or relationship/permission changes.

## Data conflict rules

Roster source governs enrollment/class membership where configured. School-owned release restrictions and pickup authorization cannot be overwritten by a generic roster sync. Missing rows in a partial import are not deletions. Student transfers, duplicate names, reused external IDs, and guardians linked to multiple students require explicit resolution.

Make import commit idempotent. Store source file checksum or remote cursor and importer version. Rollback uses compensating changes with audit history, not blind table replacement. Provide row-level error reports without including unnecessary sensitive data. Never place production roster files in development agent context.

## SSO and calendar

Use a configurable OIDC integration initially; add SAML through an identity provider or approved broker rather than handwritten cryptography. Map groups to allowed roles through reviewed configuration. A successful school sign-in does not automatically grant administrator access. Calendar imports set school days, early releases, holidays, timezone, and special pickup windows.

## Notifications

Implement adapters for SMS, push, and email with provider sandbox modes. Templates cover delegate invitation, request approval/rejection, arrival if enabled, pickup completed, changed plan, revoked delegation, and operational alerts. Only committed authoritative events trigger consequential notifications.

Use an outbox, unique event/template/recipient deduplication key, bounded retries with backoff, provider callback verification, dead-letter handling, delivery history, and operational alerting. An SMS delivery receipt is not identity proof. Notification failure must not change a pickup outcome. Avoid repeating sensitive details on lock screens.

## Acceptance

Test expired provider tokens, rate limits, reordered callbacks, callback spoofing, duplicate sends, provider timeout after accepting a message, invalid phone number, opt-out, malformed import, partial import, timezone shifts, withdrawn student, school transfer, and an unauthorized guardian relationship. Record exactly which connector operations are implemented versus simulated.
