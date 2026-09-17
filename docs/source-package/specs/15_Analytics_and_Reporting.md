# Analytics definitions and reporting

## Operational measures

Arrival time is the accepted visit timestamp, not the first unreliable raw read. Queue wait is loading-start minus accepted arrival. Vehicle dwell is confirmed exit minus accepted arrival; separately report loading duration. Staging time is ready minus staging-requested. Handoff time is physical handoff confirmation, separate from electronic authorization commit. Dismissal duration uses an agreed session interval and must disclose whether late pickups are included.

Identification rate is correctly associated eligible arrivals divided by all observed eligible arrivals with ground-truth review. Report unknown and incorrectly associated vehicles separately. Do not improve accuracy by excluding difficult observations without disclosure. Availability is the proportion of agreed dismissal-window time where required local functions are usable; measure cloud reporting availability separately.

## Data flow

Critical operational and authorization synchronization occurs promptly when online. Analytics may be batched at the discussed 15 minute interval and must tolerate duplicates and late arrival. Use versioned events and rebuildable aggregates. Do not make release decisions from a delayed analytics table.

Provide school reports for session duration, queue/staging distribution, intervention rates, incomplete pickups, remaining students, device issues, and notification failures. District views respect school scope. Export access is permissioned, audited, and expires. Deidentify broader product analytics and avoid small-group reports that reveal individual behavior unnecessarily.

## Acceptance

Use fixed synthetic sessions with hand-calculated expected metrics, timezone changes, partial sessions, held students, cancelled visits, duplicate events, late sync, and corrected handoffs. Every published KPI has a definition, data source, exclusion rules, test, and last refresh time. Website claims use measured results only after owner approval; targets remain labeled.
