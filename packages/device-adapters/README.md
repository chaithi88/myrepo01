# @rideguard/device-adapters

**SIMULATED** device adapters for RideGuard Edge (W1-003 / RG-007).

- RFID, LPR, and loop simulators emit normalized observations matching `packages/contracts/commands/observation.schema.json`.
- Optional `SimulatedSignalController` supports epoch fencing and requested / acknowledged / observed signal states.
- Every class sets `simulationMode: true`. Nothing here is hardware-verified, bench-tested, or field-commissioned.

Synthetic data only. Plate/tag/RFID is NOT driver authorization.
