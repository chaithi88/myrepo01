# Deployment operations and recovery

## Environments and pipeline

Maintain local simulation, integration CI, staging, bench hardware, pilot, and production environments with separate data and identities. A fake device flag must never be sufficient by itself to connect to live hardware. Use distinct endpoints and credentials plus network restrictions.

CI sequence: lockfile install, lint/typecheck, schema checks, unit/property tests, database integration tests, contract tests, browser journeys, dependency/secret scans, production build, container/SBOM creation, and artifact signing. Pin action and image versions or digests as appropriate. Do not print secrets in failed commands.

CD deploys an immutable artifact by commit SHA. Staging may auto-deploy after checks within approved limits. Pilot/production require protected environment approval and a release record. Use short-lived CI identity, not long-lived admin credentials on the Bot computer. Review infrastructure plan and cost estimate before provisioning paid services.

## Migrations and compatibility

Use expand-migrate-contract patterns. New code must run against the intended migration window; rollbacks must not require losing committed pickups. Back up before risky migrations and rehearse restore. A rollback may need a forward fix for data compatibility. Do not claim reverting a container reverses a database migration.

Support old/new client and edge versions during rollout. Block session start if an unsupported version cannot enforce current policy. Do not update an edge controller during an active dismissal window. Download and verify signed update artifacts, test health in a maintenance window, retain a known-good version, and record result per school.

## Monitoring

Dashboards include active school sessions, reader health, edge heartbeat age, sync backlog, unresolved exceptions, authorization latency/failures, QR rejection reasons, signal feedback mismatch, notification backlog, disk capacity, and client stale-state counts. Use correlation IDs across cloud and edge. Avoid student names in metric labels.

Alerts must be actionable: affected school/device, operational effect, immediate staff action, escalation owner, and runbook. Define on-call coverage during dismissal. Distinguish WAN alerts from local workflow outages. Track manual interventions and remaining-student reconciliation as operational quality measures.

## Recovery runbooks

WAN outage: show local/degraded state, stop unavailable-authority commits, continue permitted local observations, and use approved manual operations. Edge crash: inhibit automated actions, restore controlled service, confirm epoch fencing, reconcile pending commits and physical occupancy before resuming. Controller failure: use commissioned manual controls and do not issue repeated green commands to test connectivity.

Database restore: isolate the restored environment, compare cloud consumption records and local event history, restore current revocations and epochs, reconcile unknown physical handoffs, then obtain operational approval to resume. Never replay command outboxes blindly. Lost tablet: revoke sessions and verify school data caches clear at next contact.

## School commissioning

Record network diagram, devices/firmware, zones, timezone/calendar, roster approval, staff roles, mode/policy, physical traffic procedure, manual fallback, support contacts, and training completion. Run preflight and shadow session. Capture field evidence and owner signoffs. Enable live actuation as an explicit controlled configuration change after review.

## Native release

Use dedicated app identifiers, secure signing credentials, internal testing channels, privacy disclosures, permissions descriptions, crash reporting redaction, and staged release. App-store approval and distribution depend on current provider processes; the release agent must verify them before submission. Keep backend compatibility with the prior app release until upgrade adoption is sufficient.
