# Edge device integration and signal control

## Edge services

Implement a device registry, adapters, observation normalizer, deduplication service, association resolver, workflow host, local API, real-time channel, synchronization worker, health monitor, and controlled updater. Persist accepted events before acknowledging them. Bound queues and disk use; when capacity is unsafe, stop accepting critical transitions and surface the problem.

Adapters expose connect, disconnect, health, capabilities, subscribeObservations, and where applicable dispatchCommand and readFeedback. Normalize deviceId, type, laneId, source sequence, receivedAt, rawObservedAt, quality/confidence, credential or plate reference, and evidence pointer. Keep raw vendor payloads restricted with a retention limit. Unknown protocol fields cannot silently grant access.

## Hardware integration process

For each procured device obtain exact model, firmware, protocol document, SDK license, electrical interface, message samples, authentication method, power/network requirements, and test access. Do not infer TCP/IP integration merely because a listing says network output. A Wiegand interface, USB serial port, HTTP endpoint, and vendor SDK require different adapters and possibly an interface gateway.

Create a simulated adapter first, then a recorded-message contract suite, then bench integration, then supervised field tests. Maintain compatibility status per model and firmware. Never label a mocked adapter as hardware verified. Camera OCR results are evidence; poor quality or conflicting RFID/LPR matches route to a human.

## Physical layout assumptions

Support the discussed two-lane layout with entrance identification points P1/P2, internal batch stop signals S1/S2, and exit signals S3/S4. The 100–200 ft positioning and 5–6 vehicles per lane are planning concepts, not installation specifications. Site survey, stopping distance, sight lines, emergency access, controller design, and school traffic procedure determine actual configuration.

Lane membership derives from configured reader/sensor zones and operator verification. Overtaking, lane changes, reverse motion, and tailgating invalidate assumed order and require reconciliation. No automatic bay assignment is implemented.

## Signal interface

Signal commands include commandId, school/session, controller epoch, batchId, desired movement, expected signal state, interlock evidence reference, expiry, issuer, and idempotency key. The gateway validates freshness and fencing before actuation. Commands transition through dispatched, acknowledged, and physically observed where feedback exists. If no feedback sensor exists, show output unverified; do not infer physical light state from a successful API write.

No LLM, public website, parent app, or classroom display controls physical outputs. Runtime control is deterministic and only reaches the commissioned local controller. Manual emergency controls and electrical fail behavior require hardware/control-engineering review.

## Required interlocks

Do not authorize conflicting movements. Require locked batch membership, verified physical occupancy, all visit dispositions resolved, no blocking exception, valid local controller ownership, fresh relevant device health, and authorized staff confirmation. A missing student can be retained through an explicit safe disposition rather than being falsely marked handed over.

On feedback mismatch, stale command, controller disconnect, emergency stop, lost occupancy confidence, or critical restart, inhibit further automated movement and alert staff. The physical safe state must be defined by the site engineer; software cannot promise that unpowered lights remain red. Timeouts never automatically green a signal. Reconnection discards expired commands.

## Acceptance and commissioning

Bench tests cover rapid duplicate reads, sequence gaps, adapter reconnect, corrupt payloads, reader stuck on, sensor bounce, missed exit, stale controller epoch, process crash, low disk, clock drift, and failed output feedback. Field tests need named hardware and traffic-safety reviewers, controlled vehicles, no unsupervised student use, and documented emergency/manual procedures. Live actuation remains disabled until the commissioning gate passes.
