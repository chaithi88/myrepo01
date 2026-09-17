# Authorization delegation and offline consistency

## Identity and access

Use OIDC authentication with MFA for privileged staff. Separate account authentication from permission to collect a specific student. A verified phone number does not establish guardianship. Link guardian accounts through school-reviewed invitation or authoritative roster relationships. Require tenant and school scope on every request, background job, media URL, and subscription.

Teachers read assigned classes and can acknowledge staging. Pickup staff confirms handoff for assigned sessions. Only authorized Enhanced verifiers can record driver verification. RCC operators manage batches and visits; exception operators resolve cases within their scope. School admins manage policy and membership. Support access expires and is audited. Parents see only authorized children and their own relevant pickup records.

## Delegation lifecycle

1. Authenticated guardian chooses an eligible child, school date, allowed pickup window, and delegate name/contact. Validate guardian permission and school policy.
2. Create pending or active delegation according to school approval requirements. Record consent, creator, effective interval, and authorization revision. One delegation is scoped to one student; a grouped invitation may display several independently validated student grants.
3. Send an SMS link using an expiring opaque claim token. Do not encode student name, date of birth, or full authorization details directly in the URL or QR. Use a delivery provider adapter and deduplicate send attempts.
4. The delegate opens a minimal mobile page and completes the approved possession/identity step. Mint a short-lived presentation QR. Proposed defaults: presentation lifetime 60 seconds, rolling renewal while the underlying grant remains valid, claim link expiry bounded by the pickup window. Exact values need usability and security testing.
5. Staff scans the QR. Backend resolves the opaque token, verifies school/session/window/clock, grant state, delegate binding, and authorization revision. Scanning alone does not consume the pickup authorization.
6. Authorized staff records the required driver verification. A forwarded QR alone must not count as driver identity. School policy determines whether a visual ID check is mandatory for this case; otherwise describe the actual verification strength honestly.
7. At handoff, revalidate the grant and student eligibility. Serialize authorization consumption through the protocol below and durably record the release authorization. Send the final pickup notification only after staff confirms the actual physical handoff.
8. Expired, consumed, revoked, wrong-school, wrong-day, clock-uncertain, or unsupported presentations block release with a specific exception. Parents can revoke according to policy; issuance of a replacement invalidates prior active presentations.

## Commit authority and races

Cloud owns authorization revisions; edge owns physical workflow state. Do not pretend two databases provide one atomic transaction. Implement a documented reservation protocol with durable recovery and a defined linearization point.

Proposed protocol: edge obtains a short-lived release reservation from the cloud authorization service, tied to student, delegation, visit, authorization revision, edge epoch, and idempotency key. The cloud transaction locks the grant and checks revocation and consumption. Before staff is shown permission to physically hand over, a commit request serializes consumption against revocation and creates an immutable releaseCommitId. Only after the edge durably records that commit and the release_authorized state may the UI show electronic handoff authorization. Staff separately confirms actual physical handoff, transitioning to handed_over. Both actions may share one guided screen; electronic authorization alone never means collected.

If revocation commits first, release is denied. If the release commit wins first, a later revocation cannot retroactively cancel it; the parent must see the already-committed result and staff must be alerted if physical handoff is still pending. A reservation is not consumption and may expire safely. A consumed authorization whose physical handoff did not occur enters an exception; never automatically reissue it.

If an acknowledgement is lost, query the same idempotency key and releaseCommitId; do not create a second commit. During uncertainty, keep the UI pending and do not release. Recovery correlates cloud commit, edge durable record, and physical handoff evidence. QA must interrupt every step and verify the documented outcome. The architect may choose a different protocol only through a reviewed decision that preserves explicit authority, revocation ordering, idempotency, and recovery.

## Online and offline matrix

Online and healthy: both modes operate with current policy and authorization checks. WAN down but LAN healthy: local queue visibility, teacher staging observations, and operational event capture may continue under valid local staff credentials. New Enhanced release commits and delegated pickups stop when cloud authority is unavailable. New authorization changes remain pending and are not shown as applied locally.

Proposed conservative Standard default: automatic software release approval also pauses if required policy freshness cannot be proven. School staff may switch to an explicitly approved manual procedure, record the event as manual, and retain responsibility for physical checks. This is not a silent switch from Enhanced to Standard and not a claimed offline authorization guarantee.

LAN down or edge unavailable: live clients show unavailable/stale state, no queued handoff command is accepted as success, and the school follows its manual procedure. Local signal safety behavior is governed by the commissioned controller and physical controls, not by a browser timer. On recovery, import manual events for reconciliation; do not automatically emit movement or handoff commands from them.

## Freshness and privacy decisions

Pilot defaults should require an online authority check for Enhanced handoff. Any future offline release lease needs an explicit accepted revocation-delay bound, expiry rules, hardware clock trust, and school approval. Do not claim both unrestricted offline release and instantaneous remote revocation.

Expire stale UI data visibly, restrict photo display, redact raw identifiers in support exports, rate-limit QR attempts, and protect URL tokens from analytics and referer leakage. Clear screens after timeout and after handoff. Logging should retain decision reasons and versions without exposing the secret token itself.
