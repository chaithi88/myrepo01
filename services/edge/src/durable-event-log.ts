/**
 * SIMULATED durable event log — append-only NDJSON journal + in-memory index.
 *
 * Persist-before-ack: serialize → append → fsync (best-effort in Node) → then return.
 * Limits: Node cannot guarantee power-loss atomicity on all filesystems; a crash during
 * the last append may leave a partial trailing line (skipped on reload). Not bench-tested.
 *
 * Prefer journal + in-memory index for this W1-007 slice (no SQLite mirror yet).
 */

import {
  appendFileSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { NormalizedObservation } from '@rideguard/device-adapters';
import {
  StorageInhibitError,
  type DiskPressure,
  type EventLogPort,
  type LoggedObservation,
} from './event-log.js';
import type {
  SignalJournalPort,
  SignalPhaseAppendInput,
  SignalPhaseRecord,
} from './signal-journal.js';

export type JournalRecord =
  | {
      kind: 'observation';
      logSequence: number;
      eventId: string;
      persistedAt: string;
      duplicate: boolean;
      observation: NormalizedObservation;
      simulationMode: true;
    }
  | {
      kind: 'forward_result';
      eventId: string;
      at: string;
      status: 'acked' | 'failed';
      receiptId?: string;
      duplicateReceipt?: boolean;
      error?: string;
      simulationMode: true;
    }
  | {
      kind: 'inhibit';
      at: string;
      inhibitCritical: boolean;
      reason: string;
      simulationMode: true;
    }
  | SignalPhaseRecord;

export interface DurableEventLogOptions {
  /** Root data dir (default EDGE_DATA_DIR / services/edge/data) */
  dataDir: string;
  journalMaxBytes?: number;
  queueMaxPending?: number;
}

const JOURNAL_NAME = 'events/journal.ndjson';

export class DurableEventLog implements EventLogPort, SignalJournalPort {
  readonly simulationMode = true as const;
  private readonly dataDir: string;
  private readonly journalPath: string;
  private readonly journalMaxBytes: number;
  private readonly queueMaxPending: number;

  private entries: LoggedObservation[] = [];
  private seq = 0;
  private pendingForward = new Set<string>();
  private usedBytes = 0;
  private signalPhaseEntries: SignalPhaseRecord[] = [];

  constructor(options: DurableEventLogOptions) {
    this.dataDir = options.dataDir;
    this.journalPath = join(this.dataDir, JOURNAL_NAME);
    this.journalMaxBytes = options.journalMaxBytes ?? 10 * 1024 * 1024;
    this.queueMaxPending = options.queueMaxPending ?? 1000;
    mkdirSync(dirname(this.journalPath), { recursive: true });
    this.reload();
  }

  /** Rebuild in-memory index from journal. Skips corrupt trailing lines. */
  reload(): void {
    this.entries = [];
    this.seq = 0;
    this.pendingForward.clear();
    this.usedBytes = 0;
    this.signalPhaseEntries = [];

    if (!existsSync(this.journalPath)) {
      return;
    }

    const raw = readFileSync(this.journalPath, 'utf8');
    this.usedBytes = Buffer.byteLength(raw, 'utf8');
    const acked = new Set<string>();

    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let rec: JournalRecord;
      try {
        rec = JSON.parse(trimmed) as JournalRecord;
      } catch {
        // Partial trailing write after crash — skip
        continue;
      }
      if (rec.kind === 'observation') {
        this.entries.push({
          logSequence: rec.logSequence,
          eventId: rec.eventId,
          persistedAt: rec.persistedAt,
          observation: rec.observation,
          duplicate: rec.duplicate,
        });
        if (rec.logSequence + 1 > this.seq) {
          this.seq = rec.logSequence + 1;
        }
        if (!rec.duplicate) {
          this.pendingForward.add(rec.eventId);
        }
      } else if (rec.kind === 'forward_result' && rec.status === 'acked') {
        acked.add(rec.eventId);
      } else if (rec.kind === 'signal_phase') {
        this.signalPhaseEntries.push(rec);
      }
    }

    for (const id of acked) {
      this.pendingForward.delete(id);
    }
  }

  persist(observation: NormalizedObservation, duplicate = false): LoggedObservation {
    const pressure = this.diskPressure();
    if (!duplicate && pressure.inhibitCritical) {
      this.appendRecord({
        kind: 'inhibit',
        at: new Date().toISOString(),
        inhibitCritical: true,
        reason: pressure.reason ?? 'capacity',
        simulationMode: true,
      });
      throw new StorageInhibitError(
        'SIMULATED: refusing critical accept under disk/queue pressure',
        pressure,
      );
    }

    const logSequence = this.seq++;
    const entry: LoggedObservation = {
      logSequence,
      eventId: randomUUID(),
      persistedAt: new Date().toISOString(),
      observation,
      duplicate,
    };

    const record: JournalRecord = {
      kind: 'observation',
      logSequence: entry.logSequence,
      eventId: entry.eventId,
      persistedAt: entry.persistedAt,
      duplicate: entry.duplicate,
      observation: entry.observation,
      simulationMode: true,
    };

    // Persist to disk BEFORE returning (ack semantics)
    this.appendRecord(record);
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
    this.usedBytes = 0;
    this.signalPhaseEntries = [];
    mkdirSync(dirname(this.journalPath), { recursive: true });
    writeFileSync(this.journalPath, '', 'utf8');
    // Best-effort fsync empty file
    try {
      const fd = openSync(this.journalPath, 'r+');
      fsyncSync(fd);
      closeSync(fd);
    } catch {
      /* ignore */
    }
  }

  /** Test helper: remove journal directory contents */
  destroyForTests(): void {
    this.entries = [];
    this.seq = 0;
    this.pendingForward.clear();
    this.usedBytes = 0;
    this.signalPhaseEntries = [];
    if (existsSync(this.dataDir)) {
      rmSync(this.dataDir, { recursive: true, force: true });
    }
  }

  diskPressure(): DiskPressure {
    if (existsSync(this.journalPath)) {
      try {
        this.usedBytes = statSync(this.journalPath).size;
      } catch {
        /* keep cached */
      }
    }
    const pendingCount = this.pendingForward.size;
    const overDisk = this.usedBytes >= this.journalMaxBytes;
    const overQueue = pendingCount >= this.queueMaxPending;
    const inhibitCritical = overDisk || overQueue;
    let reason: string | undefined;
    if (overDisk && overQueue) reason = 'journal_and_queue_over_limit';
    else if (overDisk) reason = 'journal_over_limit';
    else if (overQueue) reason = 'queue_over_limit';

    return {
      ok: !inhibitCritical,
      usedBytes: this.usedBytes,
      limitBytes: this.journalMaxBytes,
      pendingCount,
      queueLimit: this.queueMaxPending,
      inhibitCritical,
      reason,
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
    this.appendRecord({
      kind: 'forward_result',
      eventId,
      at: new Date().toISOString(),
      status: result.status,
      receiptId: result.receiptId,
      duplicateReceipt: result.duplicateReceipt,
      error: result.error,
      simulationMode: true,
    });
    if (result.status === 'acked') {
      this.pendingForward.delete(eventId);
    }
  }

  appendSignalPhase(input: SignalPhaseAppendInput): SignalPhaseRecord {
    const record: SignalPhaseRecord = {
      kind: 'signal_phase',
      commandId: input.commandId,
      phase: input.phase,
      controllerEpoch: input.controllerEpoch,
      idempotencyKey: input.idempotencyKey,
      expectedState: input.expectedState,
      observedState: input.observedState ?? null,
      code: input.code,
      desiredMovement: input.desiredMovement,
      envelope: input.envelope,
      persistedAt: new Date().toISOString(),
      actuationEnabled: false,
      simulationMode: true,
    };
    // Persist phase BEFORE returning to callers (ack semantics)
    this.appendRecord(record);
    this.signalPhaseEntries.push(record);
    return record;
  }

  signalPhases(commandId?: string): readonly SignalPhaseRecord[] {
    if (!commandId) return this.signalPhaseEntries;
    return this.signalPhaseEntries.filter((p) => p.commandId === commandId);
  }

  latestSignalPhaseByCommand(): Map<string, SignalPhaseRecord> {
    const map = new Map<string, SignalPhaseRecord>();
    for (const p of this.signalPhaseEntries) {
      map.set(p.commandId, p);
    }
    return map;
  }

  /**
   * Append one NDJSON line and fsync.
   * Node limits: fsync flushes OS buffers for this fd but does not guarantee
   * device cache flush on all platforms; not a substitute for battery-backed
   * storage or crash-recovery bench tests.
   */
  private appendRecord(record: JournalRecord): void {
    const line = `${JSON.stringify(record)}\n`;
    const buf = Buffer.from(line, 'utf8');
    mkdirSync(dirname(this.journalPath), { recursive: true });
    const fd = openSync(this.journalPath, 'a');
    try {
      writeSync(fd, buf);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    this.usedBytes += buf.length;
  }
}

/** Convenience: append without open when tests only need raw bytes (unused export keep API small) */
export function journalRelativePath(): string {
  return JOURNAL_NAME;
}

/** Ensure data dir exists (also used by config bootstrap) */
export function ensureEdgeDataDir(dataDir: string): void {
  mkdirSync(join(dataDir, 'events'), { recursive: true });
  // touch journal if missing so operators see the path
  const journal = join(dataDir, JOURNAL_NAME);
  if (!existsSync(journal)) {
    appendFileSync(journal, '', 'utf8');
  }
}
