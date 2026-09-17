# Architecture and proposed software stack

## Architecture choice

Start with a modular monolith for cloud services and a separate edge service per school. Avoid a service mesh or many microservices before evidence requires them. Use typed contracts between applications, cloud, and edge. Development agents are build-time tools; no Grok or other model call is required for dismissal decisions.

Proposed stack, subject to compatibility verification at bootstrap: TypeScript with strict checking; Next.js and React for the website, RCC, and staff web applications; React Native with Expo for native parent and staff builds; NestJS for the cloud API and edge API; PostgreSQL for authoritative relational storage in both locations; an outbox worker for durable events; WebSocket or SSE for live screens; an OIDC identity provider; containers for deployment; Terraform for cloud infrastructure; OpenTelemetry-compatible tracing and metrics; Playwright for browser journeys and a TypeScript test runner for unit and contract tests. Use optional Python sidecars only for hardware SDKs that need them, behind a typed adapter.

Verify stable supported runtime and dependency versions against official documentation, pin exact resolved dependencies and lockfiles, and create a dependency inventory with license and security status. Do not insert guessed version numbers. Sources: https://nextjs.org/docs, https://docs.nestjs.com, https://docs.expo.dev.

## Deployment planes

The public website has no school operational data and no authenticated dismissal APIs. Cloud control services own schools, people, relationships, configuration, authorization revisions, and reporting. The edge owns active local session, visit, batch, and student operational transitions. Cloud stores a replicated operational read model and forwards online operational requests to the edge rather than becoming a second writer. Browser clients never directly drive relays.

A proposed AWS deployment uses static/CDN hosting where appropriate, container services for APIs and workers, managed PostgreSQL, object storage for controlled media and evidence, managed secrets, and centralized observability. Equivalent infrastructure is acceptable only through an architecture decision record. Avoid Kubernetes for the initial pilot unless deployment requirements justify its overhead. Quote actual cloud cost after region, capacity, retention, and traffic are selected.

## Repository layout

apps/website, apps/rcc, apps/teacher-web, apps/parent-web, apps/parent-mobile, apps/teacher-mobile, apps/display, and apps/delegate-web hold client surfaces. services/cloud-api and services/edge hold runtime services. packages/domain, packages/contracts, packages/ui, packages/api-client, and packages/device-adapters hold shared logic. infra, tests/simulation, tests/e2e, docs, and evidence hold delivery infrastructure and records. These directories are the target repository layout to be created; the current package contains specifications only.

The backend owner owns domain transitions; edge implements device adapters and local persistence through those domain interfaces. The architect owns shared API/event schemas. All database migrations are serialized by the backend owner. Frontend teams consume generated API clients rather than duplicating rules.

## Network and trust boundaries

School devices use a segmented local network. Edge makes authenticated outbound connections to cloud; do not expose an unauthenticated inbound internet management port. Local clients use HTTPS with a school-approved DNS and certificate plan, dedicated identity sessions, and network access controls. Document browser trust provisioning rather than suppressing certificate errors.

When WAN fails, local staff can use the edge endpoint only if local authentication and policy validity are satisfied. Use short-lived staff tokens, locally validated signatures, scoped roles, and a recorded revocation/freshness policy. Degraded LAN, device communication, cloud unavailability, and identity-provider failure are separate health states. Native push is cloud-dependent; local live screens must not depend on it.

## Authority and event flow

Raw reader observation becomes a normalized event, then an arrival candidate, then an explicitly accepted visit. A loop event assists presence detection; it does not authorize a student. The deterministic workflow engine associates eligible students, queues visits, forms batches, sends staging requests, records staff acknowledgements, and permits eligible handoff commits. A signal command is produced only after separate batch movement checks.

Local operational commits and outbox events occur atomically in the edge database. Cloud consumes events idempotently, records sequence checkpoints, and updates read models. Reverse synchronization carries versioned configuration and authorization updates. Critical authorization traffic is not delayed to the proposed 15 minute analytics sync interval.

## Resilience and consistency

Only one active edge writer may control a school session. Use a controller epoch and fencing token on every command; hardware gateway must reject a stale epoch. Do not introduce automatic leader promotion until a tested fencing mechanism exists. For a pilot, supervised single-controller recovery is preferable to unproven failover. A database restore must not resurrect already-consumed authorizations or replay old device commands.

Capture UTC timestamps, school IANA timezone, local session date, monotonically ordered aggregate versions, event IDs, causation IDs, and actor identities. Device clock timestamps are advisory; edge receipt time and sequence drive ordering. Monitor clock drift and refuse time-sensitive QR validation if trusted time cannot be established.
