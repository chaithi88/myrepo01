# @rideguard/edge

**SIMULATED** local edge host for W1-003 / RG-007.

- Device registry for SimulatedRfidAdapter, SimulatedLprAdapter, SimulatedLoopAdapter, SimulatedSignalController
- In-memory durable event log (persist-before-ack semantics within process)
- Scenario runner for two-lane synthetic arrival/exit fixtures
- Health summary function

Not a full Nest workflow host. No RCC streams. No live hardware. Soft dep on M0 contracts only.

## Design notes

- [Durable event store (DRAFT)](./DURABLE_EVENT_STORE.md) — proposed path after Backend W1-001; no implementation yet.
