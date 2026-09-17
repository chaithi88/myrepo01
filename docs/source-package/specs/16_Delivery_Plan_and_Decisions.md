# Delivery plan dependencies and open decisions

## Milestone order

M0 foundation: coordinator, product, architect, security, and QA resolve scope conflicts, record assumptions, create schemas and invariants, select versions, and initialize repository/CI. Deliver a reviewed design baseline and dependency lockfile, not application screenshots alone.

M1 first vertical slice: backend and edge create synthetic arrival, visit, batch, staging, handoff, and simulated signal paths. RCC and TeacherView render actual API state. QA demonstrates Standard end to end and failure handling.

M2 Enhanced Security: backend implements authorization revisions and reservation/consumption protocol; ParentView adds delegation; TeacherView adds verifier tools; QA exercises expiry, revocation, replay, and concurrent commits.

M3 complete product surfaces: siblings, carpools, bus/walker, exception workflow, remaining-student closure, website, parent features, indoor displays, and administrator configuration. UX verifies common states and accessibility.

M4 integration and operational readiness: actual hardware adapters, roster/SSO provider integration where available, notification providers, edge deployment, monitoring, native applications, and recovery runbooks. Bench evidence precedes field connection.

M5 shadow and supervised pilot: school setup, data authorization, staff training, physical commissioning, security review, measured trial, remediation, and approval. M6 production adds validated multi-school operation, support coverage, operational SLOs, and release management.

Do not attach fixed delivery dates before a repository spike and hardware/vendor access check. Agent speed does not remove device lead times, security review, app-store review, school approvals, or field trials.

## Definition of done

Every task identifies requirement IDs and touched contracts, includes runnable implementation, meaningful tests, observed results, documentation, migration/rollback effects, security implications, and reviewer evidence. No placeholder buttons, fabricated tests, hard-coded production identities, or silent mocked integrations count as done. Label simulated, bench-tested, field-tested, and production-validated separately.

## Required decisions before live use

D01 exact Grok Bot account capabilities and budget; D02 repository/cloud owner and region; D03 authoritative RideGuard logo and parent-company legal identity; D04 target school and staff roles; D05 device models/protocols and controls engineer; D06 school-approved release/driver-verification policy; D07 offline/manual policy and freshness bounds; D08 guardian/carpool approval rules and custody restriction authority; D09 SMS/identity/SIS providers and access; D10 retention and privacy agreements; D11 school network/DNS/certificates; D12 native distribution requirements; D13 pilot enrollment and performance envelope; D14 support and incident owners; D15 live commissioning and release approvers.

Bots may continue with documented simulation defaults while these are unresolved. They may not turn assumptions into approved production policy or silently select paid services on the owner's behalf.

## Human responsibilities retained

Chandra is the product decision owner unless delegated. A named senior engineer reviews architecture, security-critical implementation, and release evidence. A qualified hardware/control reviewer validates physical actuation and failure behavior. School administrators approve release policy, roster authority, staff training, and live operations. Privacy/legal owners review contractual obligations. These responsibilities can be fractional engagements, but cannot be satisfied by a Bot stating that it approves itself.
