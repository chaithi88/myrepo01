/**
 * SIMULATED in-memory durable event log.
 * Persist accepted observations before acknowledging upstream (local semantics).
 */

import type { NormalizedObservation } from '@rideguard/device-adapters';

export interface LoggedObservation {
  logSequence: number;
  persistedAt: string;
  observation: NormalizedObservation;
  duplicate: boolean;
}

/** Process-local durable log — synthetic only; not cloud-api persistence */
export class InMemoryEventLog {
  private entries: LoggedObservation[] = [];
  private seq = 0;
  readonly simulationMode = true as const;

  /** Persist then return entry — call before any ack */
  persist(observation: NormalizedObservation, duplicate = false): LoggedObservation {
    const entry: LoggedObservation = {
      logSequence: this.seq++,
      persistedAt: new Date().toISOString(),
      observation,
      duplicate,
    };
    this.entries.push(entry);
    return entry;
  }

  all(): readonly LoggedObservation[] {
    return this.entries;
  }

  accepted(): NormalizedObservation[] {
    return this.entries.filter((e) => !e.duplicate).map((e) => e.observation);
  }

  clear(): void {
    this.entries = [];
    this.seq = 0;
  }
}
