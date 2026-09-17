/**
 * SIMULATED event-log port + in-memory implementation.
 * Persist accepted observations before acknowledging upstream (local semantics).
 */

import type { NormalizedObservation } from '@rideguard/device-adapters';

export interface LoggedObservation {
  logSequence: number;
  eventId: string;
  persistedAt: string;
  observation: NormalizedObservation;
  duplicate: boolean;
}

export interface DiskPressure {
  ok: boolean;
  usedBytes: number;
  limitBytes: number;
  pendingCount: number;
  queueLimit: number;
  inhibitCritical: boolean;
  reason?: string;
}

/** Shared port for InMemoryEventLog and DurableEventLog (edge-owned; not domain). */
export interface EventLogPort {
  readonly simulationMode: true;
  persist(observation: NormalizedObservation, duplicate?: boolean): LoggedObservation;
  all(): readonly LoggedObservation[];
  accepted(): NormalizedObservation[];
  clear(): void;
  diskPressure(): DiskPressure;
  /** eventIds still awaiting successful cloud forward ack */
  pendingForwardEventIds(): string[];
  markForwardResult(
    eventId: string,
    result: {
      status: 'acked' | 'failed';
      receiptId?: string;
      duplicateReceipt?: boolean;
      error?: string;
    },
  ): void;
}

export class StorageInhibitError extends Error {
  readonly code = 'CRITICAL_STORAGE_INHIBIT';
  readonly simulationMode = true as const;

  constructor(message: string, readonly pressure: DiskPressure) {
    super(message);
    this.name = 'StorageInhibitError';
  }
}

/** Process-local durable log — synthetic only; not cloud-api persistence */
export class InMemoryEventLog implements EventLogPort {
  private entries: LoggedObservation[] = [];
  private seq = 0;
  private pendingForward = new Set<string>();
  private queueLimit: number;
  readonly simulationMode = true as const;

  constructor(options: { queueLimit?: number } = {}) {
    this.queueLimit = options.queueLimit ?? Number.POSITIVE_INFINITY;
  }

  persist(observation: NormalizedObservation, duplicate = false): LoggedObservation {
    const pressure = this.diskPressure();
    if (!duplicate && pressure.inhibitCritical) {
      throw new StorageInhibitError(
        'SIMULATED: refusing critical accept under memory queue pressure',
        pressure,
      );
    }
    const logSequence = this.seq++;
    const entry: LoggedObservation = {
      logSequence,
      eventId: `mem-${logSequence}-${observation.deviceId}-${observation.deviceSequence}`,
      persistedAt: new Date().toISOString(),
      observation,
      duplicate,
    };
    this.entries.push(entry);
    if (!duplicate) {
      this.pendingForward.add(entry.eventId);
    }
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
    this.pendingForward.clear();
  }

  diskPressure(): DiskPressure {
    const pendingCount = this.pendingForward.size;
    const inhibit =
      Number.isFinite(this.queueLimit) && pendingCount >= this.queueLimit;
    return {
      ok: !inhibit,
      usedBytes: 0,
      limitBytes: Number.POSITIVE_INFINITY,
      pendingCount,
      queueLimit: this.queueLimit,
      inhibitCritical: inhibit,
      reason: inhibit ? 'queue_over_limit' : undefined,
    };
  }

  pendingForwardEventIds(): string[] {
    return [...this.pendingForward];
  }

  markForwardResult(
    eventId: string,
    result: {
      status: 'acked' | 'failed';
      receiptId?: string;
      duplicateReceipt?: boolean;
      error?: string;
    },
  ): void {
    if (result.status === 'acked') {
      this.pendingForward.delete(eventId);
    }
  }
}
